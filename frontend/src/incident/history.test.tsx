import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ChatMessage, IncidentEvent, IncidentSnapshot, Participant } from '@cockpit/protocol';
import { ReviewPanel } from '../components/ReviewPanel';
import { useIncidentStore } from './incident.store';
import { closeReview, openReview, timeline } from './review';

const at = '2026-12-10T10:00:00.000Z';
const me: Participant = { id: 'p1', name: 'Asha', joinedAt: at, leftAt: null, role: 'field' as const, presence: 'connected' as const, presenceAt: '2026-12-10T10:00:00.000Z', location: null };
const session = { incidentId: 'i1', participantId: 'p1', key: 'secret-key', inviteToken: 'tok' };

const snapshot: IncidentSnapshot = {
  incident: { id: 'i1', title: 'Fire', status: 'active', createdAt: at, endedAt: null, createdByName: 'Asha', location: null },
  participants: [me],
  events: [],
  pins: [],
  areas: [],
  messages: [],
  requests: [],
  lastSeq: 6,
};

const message = (seq: number): ChatMessage => ({
  id: `m${seq}`,
  urgent: false,
  deliveredTo: [],
  acknowledgedBy: [],
  from: 'p2',
  fromName: 'Bo',
  to: 'everyone',
  text: `text ${seq}`,
  droneId: null,
  at,
  context: { incidentLocation: null, authorLocation: null, dronePosition: null },
});

const sent = (seq: number): IncidentEvent => ({
  id: `e${seq}`,
  seq,
  actorId: 'p2',
  actorName: 'Bo',
  at,
  type: 'message_sent',
  payload: { message: message(seq) },
});

let requests: Array<{ url: string; key?: string; body?: { id: string } }>;
let answer: (url: string) => Promise<Response>;
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const eventsReply = (events: IncidentEvent[], status = 'active') =>
  json({ incident: { ...snapshot.incident, status }, events, lastSeq: events.at(-1)?.seq ?? 6 });

const store = () => useIncidentStore.getState();
const ids = () => store().messages.map((m) => m.id);
const live = (seq: number) => store().receive({ kind: 'event', event: sent(seq) });
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

beforeEach(() => {
  sessionStorage.clear();
  requests = [];
  answer = () => eventsReply([]);
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      requests.push({
        url,
        key: (init?.headers as Record<string, string> | undefined)?.['x-participant-key'],
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      return answer(url);
    }),
  );
  store().close();
  closeReview();
  useIncidentStore.setState({ session, sync: 'loading' });
});

afterEach(() => vi.unstubAllGlobals());

describe('delivery', () => {
  it('holds events that arrive before the snapshot and skips the ones it already covers', () => {
    live(6);
    live(7);
    expect(ids()).toEqual([]);
    store().receive({ kind: 'snapshot', snapshot });
    expect(ids()).toEqual(['m7']);
    expect(store().lastSeq).toBe(7);
    expect(requests).toEqual([]);
  });

  it('applies a duplicate delivery once', () => {
    store().receive({ kind: 'snapshot', snapshot });
    live(7);
    live(7);
    expect(ids()).toEqual(['m7']);
    expect(requests).toEqual([]);
  });

  it('fetches the missing event on a gap and applies in seq order', async () => {
    store().receive({ kind: 'snapshot', snapshot });
    answer = () => eventsReply([sent(8), sent(9)]);
    live(7);
    live(9);
    expect(ids()).toEqual(['m7']);
    expect(store().sync).toBe('catching_up');
    await settle();
    expect(requests).toMatchObject([{ key: 'secret-key' }]);
    expect(requests[0].url).toMatch(/\/api\/incidents\/i1\/events\?afterSeq=7$/);
    expect(ids()).toEqual(['m7', 'm8', 'm9']);
    expect(store().sync).toBe('live');
  });

  it('catches up after each of three reconnects without repeating anything', async () => {
    store().receive({ kind: 'snapshot', snapshot });
    for (const seq of [7, 8, 9]) {
      answer = () => eventsReply([sent(seq)]);
      await act(() => store().reconnected());
    }
    expect(requests.map((r) => r.url.split('=')[1])).toEqual(['6', '7', '8']);
    expect(ids()).toEqual(['m7', 'm8', 'm9']);
  });

  it('ignores a snapshot older than what is already shown', () => {
    store().receive({ kind: 'snapshot', snapshot });
    live(7);
    store().receive({ kind: 'snapshot', snapshot });
    expect(ids()).toEqual(['m7']);
    expect(store().lastSeq).toBe(7);
  });

  it('learns on reconnect that the incident has ended, and resends nothing', async () => {
    store().receive({ kind: 'snapshot', snapshot });
    useIncidentStore.setState({ outbox: [{ id: 'x', text: 'late', to: 'everyone', droneId: null, status: 'failed', retryable: true }] });
    answer = () =>
      eventsReply(
        [{ id: 'e7', seq: 7, actorId: 'p2', actorName: 'Bo', at, type: 'incident_ended', payload: { endedAt: at } }],
        'ended',
      );
    await act(() => store().reconnected());
    expect(store().incident?.status).toBe('ended');
    expect(requests).toHaveLength(1);
  });

  it('says the incident no longer exists after a server restart', () => {
    store().receive({ kind: 'snapshot', snapshot });
    store().receive({ kind: 'refused', reason: 'unknown_incident' });
    expect(store().session).toBeNull();
    expect(store().error).toBe('this incident no longer exists');
  });

  it('keeps the history for a late joiner, each event once and in order', () => {
    store().receive({ kind: 'snapshot', snapshot });
    live(7);
    live(7);
    const seqs = store().events.map((e) => e.seq);
    expect(seqs.at(-1)).toBe(7);
    expect(new Set(seqs).size).toBe(seqs.length);
  });

  it('wipes everything shared when access ends', () => {
    store().receive({ kind: 'snapshot', snapshot });
    live(7);
    store().receive({ kind: 'refused', reason: 'ended' });
    expect(store().incident?.status).toBe('ended');
    expect(store().messages).toEqual([]);
    expect(store().participants).toEqual([]);
    live(8);
    expect(store().messages).toEqual([]);
  });

  it('after reconnecting, resends what the network lost with the same id, but not what the server refused', async () => {
    store().receive({ kind: 'snapshot', snapshot });
    answer = () => Promise.reject(new TypeError('offline'));
    await act(() => store().sendMessage('lost', { text: 'a', to: 'everyone', droneId: null }));
    answer = () => json({ error: 'text is required' }, 400);
    await act(() => store().sendMessage('refused', { text: 'b', to: 'everyone', droneId: null }));
    act(() => (store().setMode({ kind: 'pin' }), store().mapClick(1, 2)));
    answer = () => Promise.reject(new TypeError('offline'));
    await act(() => store().saveDraft({ note: 'gas', category: null, droneId: null }));
    const pinId = store().draft!.id;

    requests = [];
    answer = (url) => (url.includes('/events') ? eventsReply([]) : json({}));
    await act(() => store().reconnected());
    expect(requests.flatMap((r) => (r.body ? [r.body.id] : []))).toEqual(['lost', pinId]);
    expect(store().outbox.map((o) => `${o.id}:${o.status}`)).toEqual(['lost:sent', 'refused:failed']);
    expect(store().draft).toBeNull();
  });
});

describe('review', () => {
  const base = { actorId: null, at };
  const events: IncidentEvent[] = [
    { ...base, id: 'c', seq: 3, actorName: 'System', type: 'drone_freshness', payload: { droneId: 'drone-7', freshness: 'stale', lastDataAt: at } },
    { ...base, id: 'a', seq: 1, actorName: 'Asha', type: 'incident_started', payload: { title: 'Fire' } },
    { ...base, id: 'd', seq: 4, actorName: '', type: 'hidden', payload: {} },
    { ...base, id: 'b', seq: 2, actorName: 'Asha', type: 'participant_joined', payload: { participant: me } },
  ];

  it('lists events in seq order even with identical timestamps, leaving hidden ones out', () => {
    const entries = timeline(events, () => 'Drone 7');
    expect(entries.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(entries[2]).toMatchObject({ who: 'System', what: 'Drone 7 data is Stale', droneId: 'drone-7' });
  });

  it('reads the record with the owner key and never shows that key', async () => {
    answer = () => json({ ...snapshot, events, incident: { ...snapshot.incident, status: 'ended', endedAt: at } });
    const { container } = render(<ReviewPanel />);
    act(() => openReview({ incidentId: 'i1', ownerKey: 'owner-secret' }));
    await settle();
    expect(requests[0].url).toMatch(/\/api\/incidents\/i1$/);
    expect(screen.getAllByTestId('review-entry').map((li) => li.dataset.eventSeq)).toEqual(['1', '2', '3']);
    expect(container.innerHTML).not.toContain('owner-secret');
    fireEvent.click(screen.getByTestId('review-close'));
    expect(screen.queryByTestId('review-panel')).toBeNull();
  });

  it('says when there is no record to read', async () => {
    answer = () => json({ error: 'not found' }, 404);
    render(<ReviewPanel />);
    act(() => openReview({ token: 'nope' }));
    await settle();
    expect(screen.getByTestId('review-error')).toHaveTextContent('No record here');
  });
});
