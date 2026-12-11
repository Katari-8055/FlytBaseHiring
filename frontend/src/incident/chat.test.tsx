import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ChatMessage, IncidentEvent, IncidentSnapshot, Participant, Pin } from '@cockpit/protocol';
import { ChatPanel } from '../components/ChatPanel';
import { PinList } from '../components/PinList';
import { PinTools } from '../components/PinTools';
import { TelemetryPanel } from '../components/TelemetryPanel';
import { useTelemetryStore } from '../store/telemetry.store';
import { useIncidentStore } from './incident.store';

const ctx = { incidentLocation: null, authorLocation: null, dronePosition: null };
const at = '2026-12-10T10:00:00.000Z';
const me: Participant = { id: 'p1', name: 'Asha', joinedAt: at, leftAt: null, role: 'field' as const, presence: 'connected' as const, presenceAt: '2026-12-10T10:00:00.000Z', location: null };
const bo: Participant = { id: 'p2', name: 'Bo', joinedAt: at, leftAt: null, role: 'field' as const, presence: 'connected' as const, presenceAt: '2026-12-10T10:00:00.000Z', location: null };

const snapshot: IncidentSnapshot = {
  incident: { id: 'i1', title: 'Fire', status: 'active', createdAt: at, endedAt: null, createdByName: 'Asha', location: null },
  participants: [me, bo],
  events: [],
  pins: [],
  areas: [],
  messages: [],
  requests: [],
  lastSeq: 3,
};

const message = (id: string, droneId: string | null, text: string): ChatMessage => ({
  id,
  from: bo.id,
  fromName: 'Bo',
  to: 'everyone',
  text,
  droneId,
  urgent: false,
  deliveredTo: [],
  acknowledgedBy: [],
  at,
  context: ctx,
});

const event = (seq: number, body: Pick<IncidentEvent, 'type' | 'payload'>) =>
  ({ id: `e${seq}`, seq, actorId: bo.id, actorName: 'Bo', at, ...body }) as IncidentEvent;

const receive = (e: IncidentEvent) => act(() => useIncidentStore.getState().receive({ kind: 'event', event: e }));

interface Sent {
  url: string;
  body: { id: string; to?: unknown; note?: string };
  resolve: (r: Response) => void;
  reject: (e: Error) => void;
}
let sent: Sent[];
const ok = () => new Response('{}', { status: 200 });

beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (url: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => sent.push({ url, body: JSON.parse(String(init?.body)), resolve, reject })),
    ),
  );
  useTelemetryStore.getState().reset();
  useTelemetryStore.getState().setDevices([
    { id: 'drone-1', type: 'drone', name: 'Drone 1' },
    { id: 'drone-2', type: 'drone', name: 'Drone 2' },
  ]);
  useIncidentStore.getState().close();
  useIncidentStore.setState({ session: { incidentId: 'i1', participantId: 'p1', key: 'k', inviteToken: 't' } });
  useIncidentStore.getState().receive({ kind: 'snapshot', snapshot });
});

afterEach(() => vi.unstubAllGlobals());

const type = (testId: string, value: string) => fireEvent.change(screen.getByTestId(testId), { target: { value } });

describe('chat', () => {
  it('sends once for a double-click, and shows a failed send that retries with the same id', async () => {
    render(<ChatPanel />);
    type('chat-input', 'smoke at gate 2');
    // Both clicks inside one act: the screen does not update in between, as with a very fast double-click.
    const button = screen.getByTestId('chat-send');
    act(() => {
      button.click();
      button.click();
    });
    expect(sent).toHaveLength(1);
    expect(screen.getByTestId('chat-pending')).toHaveAttribute('data-state', 'sending');
    expect(screen.queryByTestId('chat-message')).toBeNull();

    await act(async () => sent[0].reject(new TypeError('offline')));
    expect(screen.getByTestId('chat-pending')).toHaveAttribute('data-state', 'failed');

    fireEvent.click(screen.getByTestId('chat-retry'));
    expect(sent[1].body.id).toBe(sent[0].body.id);
    await act(async () => sent[1].resolve(ok()));
    expect(screen.getByTestId('chat-pending')).toHaveAttribute('data-state', 'sent');

    receive(event(4, { type: 'message_sent', payload: { message: message(sent[0].body.id, null, 'smoke at gate 2') } }));
    expect(screen.queryByTestId('chat-pending')).toBeNull();
    expect(screen.getAllByTestId('chat-message')).toHaveLength(1);
  });

  it('keeps a private message private when the recipient leaves', () => {
    render(<ChatPanel />);
    fireEvent.click(screen.getByTestId('chat-recipient'));
    receive(event(4, { type: 'participant_left', payload: { participantId: bo.id } }));
    expect(screen.getByTestId('chat-to')).toHaveTextContent('Bo (private)');
    type('chat-input', 'for you');
    fireEvent.click(screen.getByTestId('chat-send'));
    expect(sent[0].body.to).toEqual(['p2']);
  });

  it('shows everything in the chat but only tagged messages in that drone’s panel', () => {
    render(
      <>
        <ChatPanel />
        <TelemetryPanel />
      </>,
    );
    const items = [message('m1', 'drone-1', 'one'), message('m2', 'drone-2', 'two'), message('m3', null, 'none')];
    items.forEach((m, i) => receive(event(4 + i, { type: 'message_sent', payload: { message: m } })));

    const ids = (testId: string) =>
      Array.from(screen.getByTestId(testId).querySelectorAll('[data-message-id]'), (el) => el.getAttribute('data-message-id'));
    expect(ids('chat-list')).toEqual(['m1', 'm2', 'm3']);
    expect(ids('drone-messages')).toEqual(['m1']);
    act(() => useTelemetryStore.getState().select('drone-2'));
    expect(ids('drone-messages')).toEqual(['m2']);
  });

  it('counts a hidden event so the next one still applies', () => {
    receive(event(4, { type: 'hidden', payload: {} }));
    expect(useIncidentStore.getState().lastSeq).toBe(4);
    expect(useIncidentStore.getState().messages).toEqual([]);
  });
});

describe('pins', () => {
  const view = () =>
    render(
      <>
        <PinTools />
        <PinList />
      </>,
    );

  const confirmed = (id: string): Pin => ({
    id,
    lat: 18.5,
    lon: 73.7,
    photo: null,
    note: 'gas',
    category: null,
    droneId: null,
    createdBy: 'p1',
    createdByName: 'Asha',
    createdAt: at,
    context: { incidentLocation: null, authorLocation: null, dronePosition: null },
  });

  it('shows a pin only after the server has it, and saves once for a double-click', async () => {
    view();
    fireEvent.click(screen.getByTestId('pin-add'));
    act(() => (useIncidentStore.getState().setMode({ kind: 'pin' }), useIncidentStore.getState().mapClick(18.5, 73.7)));
    type('pin-note', 'gas');
    fireEvent.click(screen.getByTestId('pin-save'));
    fireEvent.click(screen.getByTestId('pin-save'));
    expect(sent).toHaveLength(1);
    expect(screen.queryByTestId('pin-row')).toBeNull();

    await act(async () => sent[0].resolve(ok()));
    receive(event(4, { type: 'pin_added', payload: { pin: confirmed(sent[0].body.id) } }));
    expect(screen.getAllByTestId('pin-row')).toHaveLength(1);
    expect(screen.queryByTestId('pin-form')).toBeNull();
  });

  it('retries a failed pin with the same id and content, and closes the form if it had arrived after all', async () => {
    view();
    act(() => (useIncidentStore.getState().setMode({ kind: 'pin' }), useIncidentStore.getState().mapClick(18.5, 73.7)));
    type('pin-note', 'gas');
    fireEvent.click(screen.getByTestId('pin-save'));
    await act(async () => sent[0].reject(new TypeError('offline')));
    expect(screen.getByTestId('pin-error')).toHaveTextContent('could not reach the server');
    expect(screen.getByTestId('pin-note')).toBeDisabled();

    fireEvent.click(screen.getByTestId('pin-save'));
    expect(sent[1].body).toEqual(sent[0].body);

    // The server's copy arrives although this request never answers.
    receive(event(4, { type: 'pin_added', payload: { pin: confirmed(sent[0].body.id) } }));
    expect(screen.queryByTestId('pin-form')).toBeNull();
    expect(screen.getAllByTestId('pin-row')).toHaveLength(1);
  });
});
