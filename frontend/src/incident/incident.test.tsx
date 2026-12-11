import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { IncidentEvent, IncidentSnapshot, Participant } from '@cockpit/protocol';
import { IncidentBar } from '../components/IncidentBar';
import { ParticipantList } from '../components/ParticipantList';
import { JoinPage } from '../pages/JoinPage';
import { useIncidentStore } from './incident.store';
import { getClientId, loadSession } from './session';

vi.mock('../pages/CockpitPage', async () => {
  const { IncidentBar } = await import('../components/IncidentBar');
  const { ParticipantList } = await import('../components/ParticipantList');
  return {
    CockpitPage: () => (
      <>
        <IncidentBar />
        <ParticipantList />
      </>
    ),
  };
});

const at = '2026-12-10T10:00:00.000Z';
const me: Participant = { id: 'p1', name: 'Asha', role: 'field', joinedAt: at, leftAt: null, presence: 'connected', presenceAt: at, location: null };

const snapshot: IncidentSnapshot = {
  incident: { id: 'i1', title: 'Fire', status: 'active', createdAt: at, endedAt: null, createdByName: 'Ravi', location: null },
  participants: [me],
  events: [],
  pins: [],
  areas: [],
  messages: [],
  requests: [],
  lastSeq: 2,
};

const joined = (seq: number, id: string): IncidentEvent => ({
  id,
  seq,
  actorId: 'p2',
  actorName: 'Bo',
  at,
  type: 'participant_joined',
  payload: { participant: { ...me, id: 'p2', name: 'Bo' } },
});

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('joining by invite link', () => {
  let joinRequests: Array<{ idempotencyKey: string; clientId: string; role: string }>;
  let answerJoin: (res: Response) => void;
  let failJoin: (e: Error) => void;
  let valid: boolean;

  beforeEach(() => {
    sessionStorage.clear();
    useIncidentStore.getState().close();
    joinRequests = [];
    valid = true;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (url.endsWith('/api/invites/tok')) {
          return Promise.resolve(
            valid ? reply({ incident: { id: 'i1', title: 'Fire' } }) : reply({ error: 'this invite link is not valid' }, 404),
          );
        }
        if (!url.endsWith('/join')) return Promise.resolve(reply({}));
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
      <MemoryRouter initialEntries={['/join/tok']}>
        <Routes>
          <Route path="/join/:token" element={<JoinPage />} />
        </Routes>
      </MemoryRouter>,
    );

  const fill = async () => {
    fireEvent.change(await screen.findByTestId('incident-name-input'), { target: { value: 'Asha' } });
    return screen.getByTestId('incident-join');
  };

  const accepted = () => reply({ incidentId: 'i1', participant: me, key: 'top-secret-key' });

  it('says only that a bad link is not valid', async () => {
    valid = false;
    view();
    expect(await screen.findByTestId('join-invalid')).toHaveTextContent('This invite link is not valid.');
    expect(screen.queryByTestId('incident-join')).toBeNull();
  });

  it('sends one join for a double-click and shows nobody until the server confirms', async () => {
    const { container } = view();
    const button = await fill();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(joinRequests).toHaveLength(1);
    expect(joinRequests[0].role).toBe('field');
    expect(button).toBeDisabled();
    expect(screen.queryByTestId('participant-row')).toBeNull();

    await act(async () => answerJoin(accepted()));
    // Joined over HTTP, but nothing is shown until the snapshot arrives on the private topic.
    expect(screen.queryByTestId('participant-row')).toBeNull();
    act(() => useIncidentStore.getState().receive({ kind: 'snapshot', snapshot }));
    expect(screen.getByTestId('participant-row')).toHaveTextContent('Ashayou');
    expect(loadSession()).toMatchObject({ incidentId: 'i1', participantId: 'p1', inviteToken: 'tok' });
    expect(container.innerHTML).not.toContain('top-secret-key');
  });

  it('retries with the same idempotency key after a failure', async () => {
    view();
    const button = await fill();
    fireEvent.click(button);
    await act(async () => failJoin(new TypeError('offline')));
    expect(screen.getByTestId('incident-error')).toHaveTextContent('could not reach the server');
    fireEvent.click(button);
    await act(async () => answerJoin(accepted()));
    expect(joinRequests[1].idempotencyKey).toBe(joinRequests[0].idempotencyKey);
    expect(joinRequests[1].clientId).toBe(getClientId());
  });

  it('applies each event once and shows an End button only to the owner', () => {
    useIncidentStore.setState({ session: { incidentId: 'i1', participantId: 'p1', key: 'k', inviteToken: 'tok' }, sync: 'loading' });
    render(
      <>
        <IncidentBar />
        <ParticipantList />
      </>,
    );
    act(() => {
      const store = useIncidentStore.getState();
      store.receive({ kind: 'snapshot', snapshot });
      store.receive({ kind: 'event', event: joined(3, 'e3') });
      store.receive({ kind: 'event', event: joined(3, 'e3') });
    });
    expect(screen.getAllByTestId('participant-row')).toHaveLength(2);
    expect(screen.queryByTestId('incident-end')).toBeNull();
    expect(screen.queryByTestId('invite-link')).toBeNull();
    act(() => useIncidentStore.setState({ participants: [{ ...me, role: 'owner' }] }));
    expect(screen.getByTestId('incident-end')).toBeInTheDocument();
  });
});
