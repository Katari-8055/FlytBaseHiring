import { create } from 'zustand';
import { OWNER_KEY_HEADER, PARTICIPANT_KEY_HEADER, metresBetween } from '@cockpit/protocol';
import type {
  Area,
  AreaShape,
  AreaStatus,
  ChatMessage,
  CreateIncidentResponse,
  DroneRequest,
  GeoPoint,
  Incident,
  IncidentEvent,
  IncidentEventsResponse,
  IncidentMessage,
  JoinIncidentResponse,
  Participant,
  ParticipantLocation,
  Pin,
  PinCategory,
  RequestStatus,
  Role,
} from '@cockpit/protocol';
import { ApiError, apiFetch } from '../api/client';
import { bug } from '../bugs';
import { incidentUiConfig } from './config';
import { getClientId, loadSession, newId, ownedIncidents, rememberOwned, saveSession } from './session';
import type { IncidentSession } from './session';

export type PendingAction = 'start' | 'join' | 'leave' | 'end';

export interface MessageFields {
  text: string;
  to: 'everyone' | string[];
  droneId: string | null;
  urgent?: boolean;
}

export interface RequestFields {
  text: string;
  droneId: string | null;
  place: GeoPoint | null;
}

/** A message on its way. It leaves the outbox once the server's copy arrives. */
export interface OutgoingMessage extends MessageFields {
  id: string;
  status: 'sending' | 'sent' | 'failed';
  error?: string;
  /** false = the server said no, so reconnecting does not resend it. */
  retryable?: boolean;
}

/** What the next map click does. */
export type DrawMode =
  | { kind: 'pin' }
  | { kind: 'area'; shape: 'circle' | 'polygon'; points: GeoPoint[]; replacesId: string | null }
  | { kind: 'incident' };

export interface ShareFields {
  note: string;
  category: PinCategory | null;
  droneId: string | null;
  photo?: string | null;
}

/** A pin or area being described, not yet confirmed by the server. */
export type Draft = ShareFields & {
  id: string;
  status: 'editing' | 'sending' | 'failed';
  error?: string;
  retryable?: boolean;
} & ({ type: 'pin'; lat: number; lon: number } | { type: 'area'; area: AreaShape; replacesId: string | null });

export const ENDED_NOTICE = 'This incident has ended. Your live access is closed.';

export interface IncidentState {
  session: IncidentSession | null;
  /** loading = waiting for the first snapshot. catching_up = fetching events that were missed. */
  sync: 'idle' | 'loading' | 'catching_up' | 'live';
  incident: Incident | null;
  participants: Participant[];
  events: IncidentEvent[];
  /** Confirmed by the server only. */
  pins: Pin[];
  areas: Area[];
  messages: ChatMessage[];
  requests: DroneRequest[];
  outbox: OutgoingMessage[];
  mode: DrawMode | null;
  draft: Draft | null;
  lastSeq: number;
  seenIds: Set<string>;
  pending: PendingAction | null;
  error: string | null;
  start: (title: string, name: string) => Promise<void>;
  join: (inviteToken: string, name: string, role: Role) => Promise<void>;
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
  setMode: (mode: DrawMode | null) => void;
  mapClick: (lat: number, lon: number) => void;
  finishPolygon: () => void;
  /** Saves the draft; after a failure it resends exactly the same thing. */
  saveDraft: (fields: ShareFields) => Promise<void>;
  cancelDraft: () => void;
  /** "Got it" on an urgent message. Resolves false if the server did not take it. */
  acknowledge: (messageId: string) => Promise<boolean>;
  /** Resolves with what went wrong, or null once the server has it. `id` makes a retry harmless. */
  askDroneTeam: (id: string, fields: RequestFields) => Promise<string | null>;
  answerRequest: (requestId: string, status: RequestStatus) => Promise<string | null>;
}

const nothingShared = {
  participants: [] as Participant[],
  pins: [] as Pin[],
  areas: [] as Area[],
  messages: [] as ChatMessage[],
  requests: [] as DroneRequest[],
  /** Everything this person may know of what happened, in seq order. */
  events: [] as IncidentEvent[],
  outbox: [] as OutgoingMessage[],
  mode: null as DrawMode | null,
  draft: null as Draft | null,
};

const empty = { ...nothingShared, incident: null, lastSeq: 0, seenIds: new Set<string>() };

/** Whether an area still applies. */
export function areaStatus(area: Area): AreaStatus {
  // BUG old_area_current: a replaced area still looks like it applies.
  if (bug('old_area_current')) return 'current';
  return area.status;
}

const post = <T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<T> => {
  const request = apiFetch<T>(path, { method: 'POST', body, headers, timeoutMs: incidentUiConfig.requestTimeoutMs });
  // BUG early_success: a pin, area or message is shown as saved without waiting; a refusal is thrown away.
  if (bug('early_success') && /\/(pins|areas|messages)$/.test(path)) {
    request.catch(() => undefined);
    showAsSaved(path, body as Record<string, any>);
    return Promise.resolve({} as T);
  }
  return request;
};

const incidentPath = (id: string, rest: string) => `/api/incidents/${id}/${rest}`;
const asMember = (s: IncidentSession): Record<string, string> => ({ [PARTICIPANT_KEY_HEADER]: s.key });

/** Only used by BUG early_success: put the unconfirmed item where confirmed ones live. */
function showAsSaved(path: string, sent: Record<string, any>): void {
  const { session, participants, pins, areas, messages, outbox } = useIncidentStore.getState();
  const me = participants.find((p) => p.id === session?.participantId);
  const at = new Date().toISOString();
  const context = { incidentLocation: null, authorLocation: null, dronePosition: null };
  const droneId = sent.droneId ?? null;
  const mine = { createdBy: me?.id ?? '', createdByName: me?.name ?? '', createdAt: at, droneId, context };
  if (path.endsWith('/messages')) {
    const from = { from: me?.id ?? '', fromName: me?.name ?? '' };
    const receipts = { urgent: !!sent.urgent, deliveredTo: [], acknowledgedBy: [] };
    const message: ChatMessage = { ...from, ...receipts, id: sent.id, to: sent.to, text: sent.text, droneId, at, context };
    useIncidentStore.setState({ messages: upsert(messages, message), outbox: outbox.filter((o) => o.id !== sent.id) });
  } else if (path.endsWith('/pins')) {
    const { id, lat, lon, note, category = null, photo = null } = sent;
    useIncidentStore.setState({ pins: upsert(pins, { ...mine, id, lat, lon, note, category, photo }) });
  } else {
    const area = { ...sent, ...mine, version: 1, replacesId: sent.replacesId ?? null, replacedById: null, status: 'current' };
    useIncidentStore.setState({ areas: upsert(areas, area as unknown as Area) });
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

type Picture = Pick<IncidentState, 'participants' | 'pins' | 'areas' | 'messages' | 'requests'> & { incident: Incident };

const including = (list: string[] = [], id: string) => (list.includes(id) ? list : [...list, id]);

/** Notes on one message who has it, or who has acknowledged it. */
const noteReceipt = (messages: ChatMessage[], messageId: string, participantId: string, acknowledged: boolean) =>
  messages.map((m) =>
    m.id !== messageId
      ? m
      : {
          ...m,
          deliveredTo: including(m.deliveredTo, participantId),
          acknowledgedBy: acknowledged ? including(m.acknowledgedBy, participantId) : (m.acknowledgedBy ?? []),
        },
  );

const patchPerson = (list: Participant[], id: string, patch: Partial<Participant>) =>
  list.map((p) => (p.id === id ? { ...p, ...patch } : p));

/** Positions arrive both as updates and inside events; only a newer one replaces what we hold. */
function newerLocation(list: Participant[], id: string, location: ParticipantLocation): Participant[] {
  return list.map((p) => (p.id === id && (!p.location || p.location.at <= location.at) ? { ...p, location } : p));
}

/** An arriving pin or area, listed once by its id. */
function addShared<T extends { id: string; createdBy: string }>(list: T[], item: T): T[] {
  const next = upsert(list, item);
  // BUG pin_twice: everyone except the author lists an arriving pin or area a second time.
  if (bug('pin_twice') && item.createdBy !== useIncidentStore.getState().session?.participantId) {
    return upsert(next, { ...item, id: `${item.id}-2` });
  }
  return next;
}

function applyEvent(picture: Picture, event: IncidentEvent): Picture {
  const { incident, participants } = picture;
  switch (event.type) {
    case 'participant_joined':
      return { ...picture, participants: upsert(participants, event.payload.participant) };
    case 'participant_left': {
      const patch = { leftAt: event.at, presence: 'left' as const, presenceAt: event.at };
      return { ...picture, participants: patchPerson(participants, event.payload.participantId, patch) };
    }
    case 'participant_presence': {
      const patch = { presence: event.payload.presence, presenceAt: event.at };
      return { ...picture, participants: patchPerson(participants, event.payload.participantId, patch) };
    }
    case 'participant_location': {
      const { participantId, location } = event.payload;
      return { ...picture, participants: newerLocation(participants, participantId, location) };
    }
    case 'incident_location':
      return { ...picture, incident: { ...incident, location: event.payload.location } };
    case 'incident_ended':
      return { ...picture, incident: { ...incident, status: 'ended', endedAt: event.payload.endedAt } };
    case 'pin_added': {
      let { pin } = event.payload;
      // BUG photo_dropped: only the author gets the picture; everyone else sees the pin without it.
      if (bug('photo_dropped') && pin.createdBy !== useIncidentStore.getState().session?.participantId) pin = { ...pin, photo: null };
      return { ...picture, pins: addShared(picture.pins, pin) };
    }
    case 'message_acknowledged': {
      const { messageId, participantId } = event.payload;
      return { ...picture, messages: noteReceipt(picture.messages, messageId, participantId, true) };
    }
    case 'request_added':
      return { ...picture, requests: upsert(picture.requests, event.payload.request) };
    case 'request_updated': {
      const { request } = event.payload;
      // BUG request_stuck: the person who asked never hears that the request was answered.
      if (bug('request_stuck') && request.createdBy === useIncidentStore.getState().session?.participantId) return picture;
      return { ...picture, requests: upsert(picture.requests, request) };
    }
    case 'area_added': {
      const { area } = event.payload;
      const marked = picture.areas.map((a) =>
        a.id === area.replacesId ? { ...a, status: 'replaced' as const, replacedById: area.id } : a,
      );
      return { ...picture, areas: addShared(marked, area) };
    }
    case 'message_sent':
      return { ...picture, messages: upsert(picture.messages, event.payload.message) };
    default:
      return picture;
  }
}

/** Anything the server already has is no longer "on its way", whatever the request said. */
function settle(state: IncidentState, picture: Pick<Picture, 'pins' | 'areas' | 'messages'>) {
  const arrived = new Set(picture.messages.map((m) => m.id));
  const saved = [...picture.pins, ...picture.areas].some((x) => x.id === state.draft?.id);
  return { outbox: state.outbox.filter((o) => !arrived.has(o.id)), draft: saved ? null : state.draft };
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

  async function enter(inviteToken: string, name: string, role: Role, ownerKey?: string): Promise<void> {
    const signature = `join:${inviteToken}:${name}`;
    try {
      const res = await post<JoinIncidentResponse>(
        `/api/invites/${encodeURIComponent(inviteToken)}/join`,
        { name, role, clientId: getClientId(), idempotencyKey: attemptKey(signature) },
        ownerKey ? { [OWNER_KEY_HEADER]: ownerKey } : {},
      );
      attempts.delete(signature);
      const { incidentId, participant, key } = res;
      const session = { incidentId, participantId: participant.id, key, ownerKey, inviteToken };
      saveSession(session);
      forgetDelivery();
      set({ ...empty, session, sync: 'loading', error: null });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) attempts.delete(signature);
      throw e;
    }
  }

  /** Live access is over: nothing shared stays on screen. */
  function ended(incident: Incident | null, endedAt: string | null): void {
    const known = incident ?? get().incident;
    const blank = { title: '', createdAt: new Date().toISOString(), createdByName: '' };
    forgetDelivery();
    set({
      ...nothingShared,
      sync: 'live',
      incident: {
        ...blank,
        ...known,
        id: get().session!.incidentId,
        location: null,
        status: 'ended',
        endedAt: endedAt ?? known?.endedAt ?? null,
      },
    });
  }

  const patchOutgoing = (id: string, patch: Partial<OutgoingMessage>) =>
    set({ outbox: get().outbox.map((o) => (o.id === id ? { ...o, ...patch } : o)) });

  async function deliver({ id, text, to, droneId, urgent }: OutgoingMessage): Promise<void> {
    const s = get().session;
    if (!s) return;
    try {
      await post(
        incidentPath(s.incidentId, 'messages'),
        { id, from: s.participantId, to, text, droneId: droneId ?? undefined, urgent: urgent || undefined },
        asMember(s),
      );
      patchOutgoing(id, { status: 'sent', error: undefined });
    } catch (e) {
      // A slow first attempt must not overwrite the success of a second one.
      if (get().outbox.find((o) => o.id === id)?.status !== 'sent') {
        patchOutgoing(id, { status: 'failed', error: errorText(e), retryable: canResend(e) });
      }
    }
  }

  async function sendDraft(pending: Draft): Promise<void> {
    const s = get().session;
    if (!s) return;
    const draft: Draft = { ...pending, status: 'sending', error: undefined };
    set({ draft });
    const stillOurs = () => get().draft?.id === draft.id;
    const common = { id: draft.id, participantId: s.participantId, droneId: draft.droneId ?? undefined };
    try {
      if (draft.type === 'pin') {
        const { lat, lon, note, category, photo } = draft;
        const body = { ...common, lat, lon, note, category: category ?? undefined, photo: photo ?? undefined };
        await post(incidentPath(s.incidentId, 'pins'), body, asMember(s));
      } else {
        const body = { ...common, ...draft.area, label: draft.note, replacesId: draft.replacesId ?? undefined };
        await post(incidentPath(s.incidentId, 'areas'), body, asMember(s));
      }
      if (stillOurs()) set({ draft: null });
    } catch (e) {
      if (stillOurs()) set({ draft: { ...draft, status: 'failed', error: errorText(e), retryable: canResend(e) } });
    }
  }

  const newDraft = () => ({ id: newId(), status: 'editing' as const, note: '', category: null, droneId: null });

  /** Adds the waiting events that are next in line, in seq order, each once. */
  function drain(): void {
    const state = get();
    if (!state.incident) return;
    let picture: Picture = { ...state, incident: state.incident };
    let { lastSeq } = state;
    const seenIds = new Set(state.seenIds);
    const added: IncidentEvent[] = [];
    for (let next = early.get(lastSeq + 1); next; next = early.get(lastSeq + 1)) {
      if (!seenIds.has(next.id)) {
        picture = applyEvent(picture, next);
        added.push(next);
      }
      seenIds.add(next.id);
      lastSeq = next.seq;
    }
    for (const seq of early.keys()) if (seq <= lastSeq) early.delete(seq);
    if (lastSeq === state.lastSeq) return;
    if (picture.incident.status === 'ended') {
      set({ lastSeq, seenIds });
      ended(picture.incident, picture.incident.endedAt);
      return;
    }
    const { incident, participants, pins, areas, messages, requests } = picture;
    const events = [...state.events, ...added];
    set({ incident, participants, pins, areas, messages, requests, events, lastSeq, seenIds, ...settle(state, picture) });
  }

  function ingest(events: IncidentEvent[]): void {
    const { lastSeq, seenIds } = get();
    for (const e of events) if (e.seq > lastSeq && !seenIds.has(e.id)) early.set(e.seq, e);
    drain();
  }

  async function fetchMissed(): Promise<void> {
    const { session: s, incident, lastSeq } = get();
    // Without a snapshot there is nothing to catch up from; it will bring everything.
    if (!s || !incident || incident.status === 'ended') return;
    clearTimeout(retryTimer);
    set({ sync: 'catching_up' });
    try {
      const res = await apiFetch<IncidentEventsResponse>(incidentPath(s.incidentId, `events?afterSeq=${lastSeq}`), {
        headers: asMember(s),
        timeoutMs: incidentUiConfig.requestTimeoutMs,
      });
      if (get().session !== s) return;
      ingest(res.events);
      if (early.size === 0) set({ sync: 'live' });
    } catch (e) {
      if (get().session !== s) return;
      // 404: no longer ours to read. The answer to the resubscription says why.
      if (e instanceof ApiError && e.status === 404) set({ sync: 'live' });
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
        const created = await post<CreateIncidentResponse>('/api/incidents', {
          title,
          createdByName: name,
          idempotencyKey: attemptKey(signature),
        });
        const { ownerKey, inviteToken } = created;
        rememberOwned({ incidentId: created.incident.id, title, ownerKey, inviteToken });
        await enter(created.inviteToken, name, 'owner', created.ownerKey);
        attempts.delete(signature);
      }),

    join: (inviteToken, name, role) => {
      // Someone who started this incident in this tab can come back as its owner.
      const ownerKey = role === 'owner' ? ownedIncidents().find((o) => o.inviteToken === inviteToken)?.ownerKey : undefined;
      // BUG double_join: a slow join that never marks itself pending, so Join stays clickable.
      if (bug('double_join')) {
        return new Promise((done) => setTimeout(done, 1000))
          .then(() => enter(inviteToken, name, role, ownerKey))
          .catch((e) => set({ error: errorText(e) }));
      }
      return run('join', () => enter(inviteToken, name, role, ownerKey));
    },

    leave: () =>
      run('leave', async () => {
        const s = get().session;
        if (!s) return;
        try {
          await post(incidentPath(s.incidentId, 'leave'), { participantId: s.participantId }, asMember(s));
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
        const headers = { ...asMember(s), ...(s.ownerKey ? { [OWNER_KEY_HEADER]: s.ownerKey } : {}) };
        const body = { participantId: s.participantId };
        const res = await post<{ incident: Incident }>(incidentPath(s.incidentId, 'end'), body, headers);
        // The server has confirmed it, even if the live event is still on its way.
        if (get().session === s) ended(null, res.incident.endedAt);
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
        if (msg.reason === 'ended') return ended(null, null);
        state.close(
          msg.reason === 'unknown_incident' ? 'this incident no longer exists' : 'you are no longer in this incident',
        );
        return;
      }
      if (msg.kind === 'location') {
        if (state.incident?.status === 'active') {
          set({ participants: newerLocation(state.participants, msg.participantId, msg.location) });
        }
        return;
      }
      if (msg.kind === 'delivered') {
        set({ messages: noteReceipt(state.messages, msg.messageId, msg.participantId, false) });
        return;
      }
      if (msg.kind === 'snapshot') {
        const { incident, participants, events, pins, areas, messages, requests = [], lastSeq } = msg.snapshot;
        // A snapshot older than what we already have would take things away.
        if (state.incident && lastSeq < state.lastSeq) return;
        if (incident.status === 'ended') return ended(incident, incident.endedAt);
        const seenIds = new Set(events.map((e) => e.id));
        const rest = { sync: 'live' as const, ...settle(state, { pins, areas, messages }) };
        set({ incident, participants, pins, areas, messages, requests, events, lastSeq, seenIds, ...rest });
        // BUG reconnect_dupes: the snapshot replayed after a reconnect is added to the old chat, not put in its place.
        if (bug('reconnect_dupes') && state.incident) set({ messages: [...state.messages, ...messages] });
        for (const seq of early.keys()) if (seq <= lastSeq) early.delete(seq);
        drain();
      } else {
        // Nothing more is accepted once the incident is over.
        if (state.incident?.status === 'ended') return;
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
      const draft = get().draft;
      const redraft = draft && (draft.status === 'sending' || (draft.status === 'failed' && draft.retryable));
      for (const o of unsent) patchOutgoing(o.id, { status: 'sending', error: undefined });
      await Promise.all([...unsent.map(deliver), redraft ? sendDraft(draft) : null]);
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

    setMode: (mode) => set({ mode }),

    mapClick: (lat, lon) => {
      const { mode, session } = get();
      if (!mode || !session) return;
      if (mode.kind === 'pin') {
        set({ mode: null, draft: { ...newDraft(), type: 'pin', lat, lon } });
        return;
      }
      if (mode.kind === 'incident') {
        set({ mode: null, error: null });
        const body = { participantId: session.participantId, lat, lon };
        post(incidentPath(session.incidentId, 'incident-location'), body, asMember(session)).catch((e) =>
          set({ error: errorText(e) }),
        );
        return;
      }
      const points = [...mode.points, { lat, lon }];
      if (mode.shape === 'circle' && points.length === 2) {
        const radiusM = Math.max(1, Math.round(metresBetween(points[0], points[1])));
        const area: AreaShape = { shape: 'circle', center: points[0], radiusM };
        set({ mode: null, draft: { ...newDraft(), type: 'area', area, replacesId: mode.replacesId } });
        return;
      }
      set({ mode: { ...mode, points } });
    },

    finishPolygon: () => {
      const { mode } = get();
      if (mode?.kind !== 'area' || mode.shape !== 'polygon' || mode.points.length < 3) return;
      const area: AreaShape = { shape: 'polygon', points: mode.points };
      set({ mode: null, draft: { ...newDraft(), type: 'area', area, replacesId: mode.replacesId } });
    },

    saveDraft: async (fields) => {
      const pending = get().draft;
      if (!pending || pending.status === 'sending') return;
      // A failed one is resent unchanged: the server may already have it under this id.
      const draft = pending.status === 'editing' ? { ...pending, ...fields, note: fields.note.trim() } : pending;
      if (draft.note) await sendDraft(draft);
    },

    cancelDraft: () => set({ draft: null, mode: null }),

    acknowledge: async (messageId) => {
      const s = get().session;
      if (!s) return false;
      try {
        const body = { participantId: s.participantId, kind: 'acknowledged' };
        await post(incidentPath(s.incidentId, `messages/${encodeURIComponent(messageId)}/receipt`), body, asMember(s));
        if (get().session === s) set({ messages: noteReceipt(get().messages, messageId, s.participantId, true) });
        return true;
      } catch {
        return false;
      }
    },

    askDroneTeam: async (id, { text, droneId, place }) => {
      const s = get().session;
      if (!s) return 'you are not in an incident';
      try {
        const body = { id, participantId: s.participantId, text, droneId: droneId ?? undefined, lat: place?.lat, lon: place?.lon };
        const res = await post<{ request: DroneRequest }>(incidentPath(s.incidentId, 'requests'), body, asMember(s));
        if (get().session === s && res.request && !get().requests.some((r) => r.id === id)) set({ requests: [...get().requests, res.request] });
        return null;
      } catch (e) {
        return errorText(e);
      }
    },

    answerRequest: async (requestId, status) => {
      const s = get().session;
      if (!s) return 'you are not in an incident';
      try {
        const body = { participantId: s.participantId, status };
        const res = await post<{ request: DroneRequest }>(incidentPath(s.incidentId, `requests/${encodeURIComponent(requestId)}`), body, asMember(s));
        if (get().session === s && res.request) set({ requests: upsert(get().requests, res.request) });
        return null;
      } catch (e) {
        return errorText(e);
      }
    },
  };
});
