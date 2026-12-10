import { create } from 'zustand';
import { PARTICIPANT_KEY_HEADER } from '@cockpit/protocol';
import type {
  Incident,
  IncidentEvent,
  IncidentMessage,
  JoinIncidentResponse,
  Participant,
} from '@cockpit/protocol';
import { ApiError, apiFetch } from '../api/client';
import { incidentUiConfig } from './config';
import { getClientId, loadSession, newId, saveSession, type IncidentSession } from './session';

export type PendingAction = 'start' | 'join' | 'leave' | 'end';

export interface IncidentState {
  session: IncidentSession | null;
  /** loading = joined, waiting for the snapshot. Only 'live' shows the incident. */
  sync: 'idle' | 'loading' | 'live';
  incident: Incident | null;
  participants: Participant[];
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
}

const empty = { incident: null, participants: [] as Participant[], lastSeq: 0, seenIds: new Set<string>() };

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

function applyEvent(participants: Participant[], incident: Incident, event: IncidentEvent) {
  switch (event.type) {
    case 'participant_joined':
      return { incident, participants: [...participants, event.payload.participant] };
    case 'participant_left':
      return {
        incident,
        participants: participants.map((p) => (p.id === event.payload.participantId ? { ...p, leftAt: event.at } : p)),
      };
    case 'incident_ended':
      return { incident: { ...incident, status: 'ended' as const, endedAt: event.payload.endedAt }, participants };
    default:
      return { incident, participants };
  }
}

const message = (e: unknown) => (e instanceof ApiError ? e.message : 'could not reach the server, try again');

export const useIncidentStore = create<IncidentState>((set, get) => {
  const initial = loadSession();

  /** One action at a time: a double-click finds `pending` set and does nothing. */
  async function run(action: PendingAction, fn: () => Promise<void>): Promise<void> {
    if (get().pending) return;
    set({ pending: action, error: null });
    try {
      await fn();
    } catch (e) {
      set({ error: message(e) });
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
        state.close(msg.reason === 'unknown_incident' ? 'this incident no longer exists' : 'you are no longer in this incident');
        return;
      }
      if (msg.kind === 'snapshot') {
        const { incident, participants, events, lastSeq } = msg.snapshot;
        set({ incident, participants, lastSeq, seenIds: new Set(events.map((e) => e.id)), sync: 'live' });
        return;
      }
      const { event } = msg;
      if (!state.incident || event.seq <= state.lastSeq || state.seenIds.has(event.id)) return;
      set({
        ...applyEvent(state.participants, state.incident, event),
        lastSeq: event.seq,
        seenIds: new Set(state.seenIds).add(event.id),
      });
    },
  };
});
