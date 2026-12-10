import { act, fireEvent, render, screen } from '@testing-library/react';
import type { IncidentEvent, IncidentSnapshot, Participant } from '@cockpit/protocol';
import { IncidentBar } from '../components/IncidentBar';
import { ParticipantList } from '../components/ParticipantList';
import { useIncidentStore } from './incident.store';
import { getClientId, loadSession } from './session';

const me: Participant = { id: 'p1', name: 'Asha', joinedAt: '2026-12-10T10:00:00.000Z', leftAt: null };

const snapshot: IncidentSnapshot = {
  incident: { id: 'i1', title: 'Fire', status: 'active', createdAt: me.joinedAt, endedAt: null, createdByName: 'Asha' },
  participants: [me],
  events: [],
  pins: [],
  messages: [],
  lastSeq: 2,
};

const joined = (seq: number, id: string): IncidentEvent => ({
  id,
  seq,
  actorId: 'p2',
  actorName: 'Bo',
  at: me.joinedAt,
  type: 'participant_joined',
  payload: { participant: { ...me, id: 'p2', name: 'Bo' } },
});

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('incident client', () => {
  let joinRequests: Array<{ idempotencyKey: string; clientId: string }>;
  let answerJoin: (res: Response) => void;
  let failJoin: (e: Error) => void;

  beforeEach(() => {
    sessionStorage.clear();
    useIncidentStore.getState().close();
    joinRequests = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (!url.endsWith('/join')) {
          return Promise.resolve(reply({ incidents: [{ ...snapshot.incident, participantCount: 0 }] }));
        }
        joinRequests.push(JSON.parse(String(init?.body)));
        return new Promise<Response>((resolve, reject) => {
          answerJoin = resolve;
          failJoin = reject;
        });
      }),
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  const view = () =>
    render(
      <>
        <IncidentBar />
        <ParticipantList />
      </>,
    );

  it('sends one join for a double-click and shows nobody until the server confirms', async () => {
    const { container } = view();
    fireEvent.change(screen.getByTestId('incident-name-input'), { target: { value: 'Asha' } });
    const button = await screen.findByTestId('incident-join');
    fireEvent.click(button);
    fireEvent.click(button);
    expect(joinRequests).toHaveLength(1);
    expect(button).toBeDisabled();
    expect(screen.queryByTestId('participant-row')).toBeNull();

    await act(async () => answerJoin(reply({ participant: me, key: 'top-secret-key' })));
    // Joined over HTTP, but nothing is shown until the snapshot arrives on the private topic.
    expect(screen.queryByTestId('participant-row')).toBeNull();

    act(() => useIncidentStore.getState().receive({ kind: 'snapshot', snapshot }));
    expect(screen.getByTestId('participant-row')).toHaveTextContent('Ashayou');
    expect(loadSession()?.key).toBe('top-secret-key');
    expect(container.innerHTML).not.toContain('top-secret-key');
    expect(container.innerHTML).not.toContain(getClientId());
  });

  it('says that a name is needed instead of leaving Join dead', async () => {
    view();
    fireEvent.click(await screen.findByTestId('incident-join'));
    expect(screen.getByTestId('incident-name-hint')).toHaveTextContent('Type your name first');
    expect(screen.getByTestId('incident-name-input')).toHaveFocus();
    expect(joinRequests).toHaveLength(0);
  });

  it('reuses the idempotency key when a failed join is tried again', async () => {
    const first = useIncidentStore.getState().join('i1', 'Asha');
    failJoin(new TypeError('network down'));
    await first;
    expect(useIncidentStore.getState().error).toBe('could not reach the server, try again');
    expect(useIncidentStore.getState().session).toBeNull();

    const second = useIncidentStore.getState().join('i1', 'Asha');
    answerJoin(reply({ participant: me, key: 'k' }));
    await second;
    expect(joinRequests[1].idempotencyKey).toBe(joinRequests[0].idempotencyKey);
    expect(joinRequests[1].clientId).toBe(joinRequests[0].clientId);
  });

  it('shows why a join was rejected', async () => {
    const attempt = useIncidentStore.getState().join('i1', 'Asha');
    answerJoin(reply({ error: 'this incident has ended' }, 409));
    await attempt;
    expect(useIncidentStore.getState().error).toBe('this incident has ended');
  });

  it('applies each event once and ignores anything already in the snapshot', () => {
    useIncidentStore.setState({ session: { incidentId: 'i1', participantId: 'p1', key: 'k' } });
    const { receive } = useIncidentStore.getState();
    receive({ kind: 'snapshot', snapshot });
    receive({ kind: 'event', event: joined(2, 'old') });
    receive({ kind: 'event', event: joined(3, 'e3') });
    receive({ kind: 'event', event: joined(3, 'e3') });
    expect(useIncidentStore.getState().participants.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(useIncidentStore.getState().lastSeq).toBe(3);
  });

  it('forgets the session when the server refuses it', () => {
    useIncidentStore.setState({ session: { incidentId: 'i1', participantId: 'p1', key: 'k' } });
    useIncidentStore.getState().receive({ kind: 'refused', reason: 'unknown_incident' });
    expect(useIncidentStore.getState().session).toBeNull();
    expect(useIncidentStore.getState().error).toBe('this incident no longer exists');
    expect(loadSession()).toBeNull();
  });
});
