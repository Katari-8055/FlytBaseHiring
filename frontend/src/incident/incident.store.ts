import { create } from 'zustand';
import { PARTICIPANT_KEY_HEADER } from '@cockpit/protocol';
import type {
  ChatMessage,
  Incident,
  IncidentEvent,
  IncidentMessage,
  JoinIncidentResponse,
  Participant,
  Pin,
  PinCategory,
} from '@cockpit/protocol';
import { ApiError, apiFetch } from '../api/client';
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
}

export interface IncidentState {
  session: IncidentSession | null;
  /** loading = joined, waiting for the snapshot. Only 'live' shows the incident. */
  sync: 'idle' | 'loading' | 'live';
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

const post = <T>(path: string, body: unknown, key?: string) =>
  apiFetch<T>(`/api/incidents${path}`, {
    method: 'POST',
    body,
    headers: key ? { [PARTICIPANT_KEY_HEADER]: key } : undefined,
    timeoutMs: incidentUiConfig.requestTimeoutMs,
  });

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
    case 'pin_added':
      return { ...picture, pins: upsert(picture.pins, event.payload.pin) };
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
      patchOutgoing(id, { status: 'failed', error: errorText(e) });
    }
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

    join: (incidentId, name) => run('join', () => enter(incidentId, name)),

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
        return;
      }
      const { event } = msg;
      if (!state.incident || event.seq <= state.lastSeq || state.seenIds.has(event.id)) return;
      const picture = applyEvent({ ...state, incident: state.incident }, event);
      set({
        incident: picture.incident,
        participants: picture.participants,
        pins: picture.pins,
        messages: picture.messages,
        lastSeq: event.seq,
        seenIds: new Set(state.seenIds).add(event.id),
        ...settle(state, picture.pins, picture.messages),
      });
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
      const { session: s, pinDraft } = get();
      if (!s || !pinDraft || pinDraft.status === 'sending') return;
      // A failed pin is resent unchanged: the server may already have it under this id.
      const draft: PinDraft = {
        ...(pinDraft.status === 'editing' ? { ...pinDraft, ...fields, note: fields.note.trim() } : pinDraft),
        status: 'sending',
        error: undefined,
      };
      if (!draft.note) return;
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
        if (stillOurs()) set({ pinDraft: { ...draft, status: 'failed', error: errorText(e) } });
      }
    },

    cancelPin: () => set({ pinDraft: null, placingPin: false }),
  };
});
