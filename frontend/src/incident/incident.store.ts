import { create } from 'zustand';
import { PARTICIPANT_KEY_HEADER } from '@cockpit/protocol';
import type {
  ChatMessage,
  Incident,
  IncidentEvent,
  IncidentEventsResponse,
  IncidentMessage,
  JoinIncidentResponse,
  Participant,
  Pin,
  PinCategory,
} from '@cockpit/protocol';
import { ApiError, apiFetch } from '../api/client';
import { bug } from '../bugs';
import { incidentUiConfig } from './config';
import { getClientId, loadSession, newId, saveSession, type IncidentSession } from './session';

export type PendingAction = 'start' | 'join' | 'leave' | 'end';

export interface MessageFields {
  text: string;
  to: 'everyone' | string[];
  droneId: string | null;
}

/** A message on its way. It leaves the outbox once the server's copy arrives. */
export interface OutgoingMessage extends MessageFields {
  id: string;
  status: 'sending' | 'sent' | 'failed';
  error?: string;
  /** false = the server said no, so reconnecting does not resend it. */
  retryable?: boolean;
}

export interface PinFields {
  note: string;
  category: PinCategory | null;
  droneId: string | null;
}

export interface PinDraft extends PinFields {
  id: string;
  lat: number;
  lon: number;
  status: 'editing' | 'sending' | 'failed';
  error?: string;
  retryable?: boolean;
}

export interface IncidentState {
  session: IncidentSession | null;
  /** loading = waiting for the first snapshot. catching_up = fetching events that were missed. */
  sync: 'idle' | 'loading' | 'catching_up' | 'live';
  incident: Incident | null;
  participants: Participant[];
  /** Confirmed by the server only. */
  pins: Pin[];
  messages: ChatMessage[];
  outbox: OutgoingMessage[];
  /** The next map click places a pin. */
  placingPin: boolean;
  pinDraft: PinDraft | null;
  lastSeq: number;
  seenIds: Set<string>;
  pending: PendingAction | null;
  error: string | null;
  start: (title: string, name: string) => Promise<void>;
  join: (incidentId: string, name: string) => Promise<void>;
  leave: () => Promise<void>;
  end: () => Promise<void>;
  /** Forget an incident locally (used once it has ended). */
  close: (notice?: string) => void;
  receive: (message: IncidentMessage) => void;
  /** The socket is back: fetch what was missed, then resend what never got through. */
  reconnected: () => Promise<void>;
  /** `id` belongs to the draft, so sending the same draft twice makes one message. */
  sendMessage: (id: string, fields: MessageFields) => Promise<void>;
  retryMessage: (id: string) => Promise<void>;
  setPlacingPin: (on: boolean) => void;
  placePin: (lat: number, lon: number) => void;
  /** Saves the draft; after a failure it resends exactly the same pin. */
  savePin: (fields: PinFields) => Promise<void>;
  cancelPin: () => void;
}

const empty = {
  incident: null,
  participants: [] as Participant[],
  pins: [] as Pin[],
  messages: [] as ChatMessage[],
  outbox: [] as OutgoingMessage[],
  placingPin: false,
  pinDraft: null as PinDraft | null,
  lastSeq: 0,
  seenIds: new Set<string>(),
};

const post = <T>(path: string, body: unknown, key?: string): Promise<T> => {
  const request = apiFetch<T>(`/api/incidents${path}`, {
    method: 'POST',
    body,
    headers: key ? { [PARTICIPANT_KEY_HEADER]: key } : undefined,
    timeoutMs: incidentUiConfig.requestTimeoutMs,
  });
  // BUG early_success: a pin or message is shown as saved without waiting; a refusal is thrown away.
  if (bug('early_success') && /\/(pins|messages)$/.test(path)) {
    request.catch(() => undefined);
    showAsSaved(body as Record<string, any>);
    return Promise.resolve({} as T);
  }
  return request;
};

/** Only used by BUG early_success: put the unconfirmed item where confirmed ones live. */
function showAsSaved(sent: Record<string, any>): void {
  const { session, participants, pins, messages, outbox } = useIncidentStore.getState();
  const me = participants.find((p) => p.id === session?.participantId);
  const author = { id: me?.id ?? '', name: me?.name ?? '' };
  const at = new Date().toISOString();
  const droneId = sent.droneId ?? null;
  if ('text' in sent) {
    const message = { id: sent.id, from: author.id, fromName: author.name, to: sent.to, text: sent.text, droneId, at };
    useIncidentStore.setState({ messages: upsert(messages, message), outbox: outbox.filter((o) => o.id !== sent.id) });
  } else {
    const { id, lat, lon, note, category = null } = sent;
    const pin = { id, lat, lon, note, category, droneId, createdBy: author.id, createdByName: author.name, createdAt: at };
    useIncidentStore.setState({ pins: upsert(pins, pin) });
  }
}

/**
 * Idempotency keys of unfinished attempts. Pressing the button again after a failure
 * reuses the same key, so the server never creates a second incident or person.
 */
const attempts = new Map<string, string>();

function attemptKey(signature: string): string {
  const key = attempts.get(signature) ?? newId();
  attempts.set(signature, key);
  return key;
}

/** Add or replace by id, so nothing is ever listed twice. */
function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  return list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];
}

type Picture = Pick<IncidentState, 'incident' | 'participants' | 'pins' | 'messages'> & { incident: Incident };

function applyEvent(picture: Picture, event: IncidentEvent): Picture {
  const { incident, participants } = picture;
  switch (event.type) {
    case 'participant_joined':
      return { ...picture, participants: upsert(participants, event.payload.participant) };
    case 'participant_left':
      return {
        ...picture,
        participants: participants.map((p) => (p.id === event.payload.participantId ? { ...p, leftAt: event.at } : p)),
      };
    case 'incident_ended':
      return { ...picture, incident: { ...incident, status: 'ended', endedAt: event.payload.endedAt } };
    case 'pin_added': {
      const { pin } = event.payload;
      const pins = upsert(picture.pins, pin);
      // BUG pin_twice: everyone except the author lists an arriving pin a second time.
      if (bug('pin_twice') && pin.createdBy !== useIncidentStore.getState().session?.participantId) {
        return { ...picture, pins: upsert(pins, { ...pin, id: `${pin.id}-2` }) };
      }
      return { ...picture, pins };
    }
    case 'message_sent':
      return { ...picture, messages: upsert(picture.messages, event.payload.message) };
    default:
      return picture;
  }
}

/** Anything the server already has is no longer "on its way", whatever the request said. */
function settle(state: IncidentState, pins: Pin[], messages: ChatMessage[]) {
  const arrived = new Set(messages.map((m) => m.id));
  return {
    outbox: state.outbox.filter((o) => !arrived.has(o.id)),
    pinDraft: pins.some((p) => p.id === state.pinDraft?.id) ? null : state.pinDraft,
  };
}

/** Events that arrived too early: before the snapshot, or after a gap. By seq. */
const early = new Map<number, IncidentEvent>();
let catching: Promise<void> | null = null;
let catchAgain = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

/** Forget everything about the previous incident's delivery. */
function forgetDelivery(): void {
  early.clear();
  clearTimeout(retryTimer);
}

/** Only a lost connection or a server fault is worth sending again unchanged. */
const canResend = (e: unknown) => !(e instanceof ApiError) || e.status >= 500;

const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'could not reach the server, try again');

export const useIncidentStore = create<IncidentState>((set, get) => {
  const initial = loadSession();

  /** One action at a time: a double-click finds `pending` set and does nothing. */
  async function run(action: PendingAction, fn: () => Promise<void>): Promise<void> {
    if (get().pending) return;
    set({ pending: action, error: null });
    try {
      await fn();
    } catch (e) {
      set({ error: errorText(e) });
    } finally {
      set({ pending: null });
    }
  }

  async function enter(incidentId: string, name: string): Promise<void> {
    const signature = `join:${incidentId}:${name}`;
    try {
      const res = await post<JoinIncidentResponse>(`/${incidentId}/join`, {
        name,
        clientId: getClientId(),
        idempotencyKey: attemptKey(signature),
      });
      attempts.delete(signature);
      const session = { incidentId, participantId: res.participant.id, key: res.key };
      saveSession(session);
      forgetDelivery();
      set({ ...empty, session, sync: 'loading' });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) attempts.delete(signature);
      throw e;
    }
  }

  const patchOutgoing = (id: string, patch: Partial<OutgoingMessage>) =>
    set({ outbox: get().outbox.map((o) => (o.id === id ? { ...o, ...patch } : o)) });

  async function deliver({ id, text, to, droneId }: OutgoingMessage): Promise<void> {
    const s = get().session;
    if (!s) return;
    try {
      await post(
        `/${s.incidentId}/messages`,
        { id, from: s.participantId, to, text, droneId: droneId ?? undefined },
        s.key,
      );
      patchOutgoing(id, { status: 'sent', error: undefined });
    } catch (e) {
      // A slow first attempt must not overwrite the success of a second one.
      if (get().outbox.find((o) => o.id === id)?.status !== 'sent') {
        patchOutgoing(id, { status: 'failed', error: errorText(e), retryable: canResend(e) });
      }
    }
  }

  async function sendPin(pin: PinDraft): Promise<void> {
    const s = get().session;
    if (!s) return;
    const draft: PinDraft = { ...pin, status: 'sending', error: undefined };
    set({ pinDraft: draft });
    const stillOurs = () => get().pinDraft?.id === draft.id;
    try {
      await post(
        `/${s.incidentId}/pins`,
        {
          id: draft.id,
          lat: draft.lat,
          lon: draft.lon,
          note: draft.note,
          category: draft.category ?? undefined,
          droneId: draft.droneId ?? undefined,
          participantId: s.participantId,
        },
        s.key,
      );
      if (stillOurs()) set({ pinDraft: null });
    } catch (e) {
      if (stillOurs()) set({ pinDraft: { ...draft, status: 'failed', error: errorText(e), retryable: canResend(e) } });
    }
  }

  /** Adds the waiting events that are next in line, in seq order, each once. */
  function drain(): void {
    const state = get();
    if (!state.incident) return;
    let picture: Picture = { ...state, incident: state.incident };
    let { lastSeq } = state;
    const seenIds = new Set(state.seenIds);
    for (let next = early.get(lastSeq + 1); next; next = early.get(lastSeq + 1)) {
      if (!seenIds.has(next.id)) picture = applyEvent(picture, next);
      seenIds.add(next.id);
      lastSeq = next.seq;
    }
    for (const seq of early.keys()) if (seq <= lastSeq) early.delete(seq);
    if (lastSeq === state.lastSeq) return;
    set({
      incident: picture.incident,
      participants: picture.participants,
      pins: picture.pins,
      messages: picture.messages,
      lastSeq,
      seenIds,
      ...settle(state, picture.pins, picture.messages),
    });
  }

  function ingest(events: IncidentEvent[]): void {
    const { lastSeq, seenIds } = get();
    for (const e of events) if (e.seq > lastSeq && !seenIds.has(e.id)) early.set(e.seq, e);
    drain();
  }

  async function fetchMissed(): Promise<void> {
    const { session: s, incident, lastSeq } = get();
    // Without a snapshot there is nothing to catch up from; it will bring everything.
    if (!s || !incident) return;
    clearTimeout(retryTimer);
    set({ sync: 'catching_up' });
    try {
      const res = await apiFetch<IncidentEventsResponse>(`/api/incidents/${s.incidentId}/events?afterSeq=${lastSeq}`, {
        headers: { [PARTICIPANT_KEY_HEADER]: s.key },
        timeoutMs: incidentUiConfig.requestTimeoutMs,
      });
      if (get().session !== s) return;
      ingest(res.events);
      if (early.size === 0) set({ sync: 'live' });
    } catch (e) {
      if (get().session !== s) return;
      if (e instanceof ApiError && e.status === 404) get().close('this incident no longer exists');
      else retryTimer = setTimeout(() => void catchUp(), incidentUiConfig.catchUpRetryMs);
    }
  }

  /** One request at a time; asking again while one runs makes it run once more. */
  function catchUp(): Promise<void> {
    if (catching) {
      catchAgain = true;
      return catching;
    }
    catching = (async () => {
      do {
        catchAgain = false;
        await fetchMissed();
      } while (catchAgain);
    })().finally(() => {
      catching = null;
    });
    return catching;
  }

  return {
    ...empty,
    session: initial,
    sync: initial ? 'loading' : 'idle',
    pending: null,
    error: null,

    start: (title, name) =>
      run('start', async () => {
        const signature = `start:${title}:${name}`;
        const { incident } = await post<{ incident: Incident }>('', {
          title,
          createdByName: name,
          idempotencyKey: attemptKey(signature),
        });
        await enter(incident.id, name);
        attempts.delete(signature);
      }),

    join: (incidentId, name) => {
      // BUG double_join: a slow join that never marks itself pending, so Join stays clickable.
      if (bug('double_join')) {
        return new Promise((done) => setTimeout(done, 1000))
          .then(() => enter(incidentId, name))
          .catch((e) => set({ error: errorText(e) }));
      }
      return run('join', () => enter(incidentId, name));
    },

    leave: () =>
      run('leave', async () => {
        const s = get().session;
        if (!s) return;
        try {
          await post(`/${s.incidentId}/leave`, { participantId: s.participantId }, s.key);
        } catch (e) {
          // 401/404: the server no longer knows us, so there is nothing left to leave.
          if (!(e instanceof ApiError && (e.status === 401 || e.status === 404))) throw e;
        }
        get().close();
      }),

    end: () =>
      run('end', async () => {
        const s = get().session;
        if (!s) return;
        // The screen changes when the incident_ended event arrives, not here.
        await post(`/${s.incidentId}/end`, { participantId: s.participantId }, s.key);
      }),

    close: (notice) => {
      saveSession(null);
      forgetDelivery();
      set({ ...empty, session: null, sync: 'idle', error: notice ?? null });
    },

    receive: (msg) => {
      const state = get();
      if (!state.session) return;
      if (msg.kind === 'refused') {
        state.close(
          msg.reason === 'unknown_incident' ? 'this incident no longer exists' : 'you are no longer in this incident',
        );
        return;
      }
      if (msg.kind === 'snapshot') {
        const { incident, participants, events, pins, messages, lastSeq } = msg.snapshot;
        // A snapshot older than what we already have would take things away.
        if (state.incident && lastSeq < state.lastSeq) return;
        set({
          incident,
          participants,
          pins,
          messages,
          lastSeq,
          seenIds: new Set(events.map((e) => e.id)),
          sync: 'live',
          ...settle(state, pins, messages),
        });
        // BUG reconnect_dupes: the snapshot replayed after a reconnect is added to the old chat, not put in its place.
        if (bug('reconnect_dupes') && state.incident) set({ messages: [...state.messages, ...messages] });
        for (const seq of early.keys()) if (seq <= lastSeq) early.delete(seq);
        drain();
      } else {
        ingest([msg.event]);
      }
      // Something is still waiting although the snapshot is here: an event in between is missing.
      if (get().incident && early.size > 0) void catchUp();
    },

    reconnected: async () => {
      if (!get().session || !get().incident) return;
      await catchUp();
      if (get().incident?.status !== 'active') return;
      const unsent = get().outbox.filter((o) => o.status === 'sending' || (o.status === 'failed' && o.retryable));
      const pin = get().pinDraft;
      for (const o of unsent) patchOutgoing(o.id, { status: 'sending', error: undefined });
      await Promise.all([
        ...unsent.map(deliver),
        pin && (pin.status === 'sending' || (pin.status === 'failed' && pin.retryable)) ? sendPin(pin) : null,
      ]);
    },

    sendMessage: async (id, fields) => {
      const { session, outbox, messages } = get();
      if (!session || !fields.text.trim() || outbox.some((o) => o.id === id) || messages.some((m) => m.id === id)) return;
      const outgoing: OutgoingMessage = { ...fields, text: fields.text.trim(), id, status: 'sending' };
      set({ outbox: [...get().outbox, outgoing] });
      await deliver(outgoing);
    },

    retryMessage: async (id) => {
      const outgoing = get().outbox.find((o) => o.id === id);
      if (outgoing?.status !== 'failed') return;
      patchOutgoing(id, { status: 'sending', error: undefined });
      await deliver(outgoing);
    },

    setPlacingPin: (placingPin) => set({ placingPin }),

    placePin: (lat, lon) =>
      set({
        placingPin: false,
        pinDraft: { id: newId(), lat, lon, note: '', category: null, droneId: null, status: 'editing' },
      }),

    savePin: async (fields) => {
      const pinDraft = get().pinDraft;
      if (!pinDraft || pinDraft.status === 'sending') return;
      // A failed pin is resent unchanged: the server may already have it under this id.
      const draft =
        pinDraft.status === 'editing' ? { ...pinDraft, ...fields, note: fields.note.trim() } : pinDraft;
      if (draft.note) await sendPin(draft);
    },

    cancelPin: () => set({ pinDraft: null, placingPin: false }),
  };
});
