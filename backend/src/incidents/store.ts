import { randomBytes, randomUUID } from 'node:crypto';
import { PIN_CATEGORIES } from '@cockpit/protocol';
import type {
  ChatMessage,
  CreateIncidentRequest,
  CreatePinRequest,
  IncidentEventsResponse,
  Pin,
  PinCategory,
  SendMessageRequest,
  Incident,
  IncidentEvent,
  IncidentEventBody,
  IncidentRefusal,
  IncidentSnapshot,
  IncidentSummary,
  JoinIncidentRequest,
  JoinIncidentResponse,
  Participant,
} from '@cockpit/protocol';
import { bug } from '../bugs.js';
import type { DroneReading } from './watcher.js';
import { incidentConfig } from './config.js';
import { canReadMessage, eventFor } from './visibility.js';

export class IncidentError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

interface IncidentRecord {
  incident: Incident;
  participants: Participant[];
  events: IncidentEvent[];
  pins: Map<string, Pin>;
  messages: Map<string, ChatMessage>;
  nextSeq: number;
  /** Server-only secrets, by participant id. */
  secrets: Map<string, { key: string; clientId: string }>;
  /** idempotencyKey -> participant id. */
  joinRequests: Map<string, string>;
  /** Last freshness recorded per drone; a drone not listed counts as live. */
  drones: Map<string, DroneReading['freshness']>;
}

export interface IncidentStoreOptions {
  /** Called once per new event, after it is stored. */
  onEvent?: (incidentId: string, event: IncidentEvent, presentIds: string[]) => void;
  now?: () => Date;
}

function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || !value.trim()) throw new IncidentError(400, `${field} is required`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new IncidentError(400, `${field} must be at most ${max} characters`);
  return trimmed;
}

const optionalDrone = (value: unknown): string | null =>
  value === undefined || value === null || value === '' ? null : text(value, 'droneId', incidentConfig.maxTokenLength);

function coordinate(value: unknown, field: string, limit: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > limit) {
    throw new IncidentError(400, `${field} must be a number between -${limit} and ${limit}`);
  }
  return value;
}

export class IncidentStore {
  private records = new Map<string, IncidentRecord>();
  /** idempotencyKey -> incident id. */
  private createRequests = new Map<string, string>();
  private readonly now: () => Date;

  constructor(private opts: IncidentStoreOptions = {}) {
    this.now = opts.now ?? (() => new Date());
  }

  create(body: Partial<CreateIncidentRequest>): Incident {
    const title = text(body.title, 'title', incidentConfig.maxTitleLength);
    const createdByName = text(body.createdByName, 'createdByName', incidentConfig.maxNameLength);
    const requestKey =
      body.idempotencyKey === undefined ? null : text(body.idempotencyKey, 'idempotencyKey', incidentConfig.maxTokenLength);

    const repeated = requestKey ? this.records.get(this.createRequests.get(requestKey) ?? '') : undefined;
    if (repeated) return { ...repeated.incident };

    const incident: Incident = {
      id: randomUUID(),
      title,
      status: 'active',
      createdAt: this.now().toISOString(),
      endedAt: null,
      createdByName,
    };
    const record: IncidentRecord = {
      incident,
      participants: [],
      events: [],
      pins: new Map(),
      messages: new Map(),
      nextSeq: 1,
      secrets: new Map(),
      joinRequests: new Map(),
      drones: new Map(),
    };
    this.records.set(incident.id, record);
    if (requestKey) this.createRequests.set(requestKey, incident.id);
    this.addEvent(record, null, createdByName, { type: 'incident_started', payload: { title } });
    return { ...incident };
  }

  list(): IncidentSummary[] {
    return [...this.records.values()].map((r) => ({ ...r.incident, participantCount: this.present(r).length }));
  }

  /** `viewerId` null shows only what is public. */
  snapshot(incidentId: string, viewerId: string | null = null): IncidentSnapshot {
    const r = this.record(incidentId);
    return {
      incident: { ...r.incident },
      participants: r.participants.map((p) => ({ ...p })),
      events: r.events.map((e) => eventFor(e, viewerId)),
      pins: [...r.pins.values()],
      messages: [...r.messages.values()].filter((m) => canReadMessage(m, viewerId)),
      lastSeq: r.nextSeq - 1,
    };
  }

  /** Events with seq above `afterSeq`; what this viewer may not read arrives as `hidden`. */
  eventsAfter(incidentId: string, afterSeq: unknown, viewerId: string | null): IncidentEventsResponse {
    const r = this.record(incidentId);
    const after = afterSeq === undefined ? 0 : Number(afterSeq);
    if (!Number.isInteger(after) || after < 0) throw new IncidentError(400, 'afterSeq must be a whole number, 0 or more');
    let events = r.events.filter((e) => e.seq > after).map((e) => eventFor(e, viewerId));
    // BUG history_missing: the record of an ended incident leaves out its pins (seq stays, so no gap is chased).
    if (bug('history_missing') && r.incident.status === 'ended') {
      events = events.map((e) =>
        e.type === 'pin_added' ? { ...e, actorId: null, actorName: '', type: 'hidden', payload: {} } : e,
      );
    }
    return { incident: { ...r.incident }, events, lastSeq: r.nextSeq - 1 };
  }

  /**
   * Whose key is this, for reading? While the incident runs you must still be inside.
   * Once it has ended, anyone who took part may review it with their last key.
   */
  viewerFor(incidentId: string, key: unknown): string | null {
    const r = this.records.get(incidentId);
    if (!r || typeof key !== 'string') return null;
    const ended = r.incident.status === 'ended';
    return r.participants.find((p) => (ended || !p.leftAt) && r.secrets.get(p.id)?.key === key)?.id ?? null;
  }

  /** Writes a history event for each active incident where a drone's freshness has changed. */
  noteDrones(readings: DroneReading[]): void {
    for (const r of this.records.values()) {
      if (r.incident.status !== 'active') continue;
      for (const { droneId, freshness, lastDataAt } of readings) {
        if ((r.drones.get(droneId) ?? 'live') === freshness) continue;
        r.drones.set(droneId, freshness);
        this.addEvent(r, null, 'System', { type: 'drone_freshness', payload: { droneId, freshness, lastDataAt } });
      }
    }
  }

  addPin(incidentId: string, body: Partial<CreatePinRequest>, key: unknown): Pin {
    const r = this.openForPosts(incidentId);
    const author = this.authenticate(r, body.participantId, key);
    const id = text(body.id, 'id', incidentConfig.maxTokenLength);

    const existing = r.pins.get(id);
    if (existing) {
      if (existing.createdBy !== author.id) throw new IncidentError(409, 'that id is already used');
      return existing;
    }

    const category = body.category ?? null;
    if (category !== null && !PIN_CATEGORIES.includes(category as PinCategory)) {
      throw new IncidentError(400, `category must be one of ${PIN_CATEGORIES.join(', ')}`);
    }
    const pin: Pin = {
      id,
      lat: coordinate(body.lat, 'lat', 90),
      lon: coordinate(body.lon, 'lon', 180),
      note: text(body.note, 'note', incidentConfig.maxNoteLength),
      category,
      droneId: optionalDrone(body.droneId),
      createdBy: author.id,
      createdByName: author.name,
      createdAt: this.now().toISOString(),
    };
    r.pins.set(id, pin);
    this.addEvent(r, author.id, author.name, { type: 'pin_added', payload: { pin } });
    return pin;
  }

  sendMessage(incidentId: string, body: Partial<SendMessageRequest>, key: unknown): ChatMessage {
    const r = this.openForPosts(incidentId);
    const author = this.authenticate(r, body.from, key);
    const id = text(body.id, 'id', incidentConfig.maxTokenLength);

    const existing = r.messages.get(id);
    if (existing) {
      if (existing.from !== author.id) throw new IncidentError(409, 'that id is already used');
      return existing;
    }

    const message: ChatMessage = {
      id,
      from: author.id,
      fromName: author.name,
      to: this.recipients(r, author.id, body.to),
      text: text(body.text, 'text', incidentConfig.maxMessageLength),
      droneId: optionalDrone(body.droneId),
      at: this.now().toISOString(),
    };
    r.messages.set(id, message);
    this.addEvent(r, author.id, author.name, { type: 'message_sent', payload: { message } });
    return message;
  }

  /** Someone who has just left may still be addressed; they read it if they return. */
  private recipients(r: IncidentRecord, senderId: string, to: unknown): 'everyone' | string[] {
    if (to === 'everyone') return 'everyone';
    const ids = Array.isArray(to) ? [...new Set(to)].filter((id) => id !== senderId) : [];
    if (ids.length === 0 || !ids.every((id) => r.participants.some((p) => p.id === id))) {
      throw new IncidentError(400, "to must be 'everyone' or a list of participants in this incident");
    }
    return ids as string[];
  }

  join(incidentId: string, body: Partial<JoinIncidentRequest>): JoinIncidentResponse {
    const r = this.activeRecord(incidentId);
    const name = text(body.name, 'name', incidentConfig.maxNameLength);
    let clientId = text(body.clientId, 'clientId', incidentConfig.maxTokenLength);
    let requestKey = text(body.idempotencyKey, 'idempotencyKey', incidentConfig.maxTokenLength);
    // BUG double_join: every request looks like a new person, so no duplicate check can match.
    if (bug('double_join')) clientId = requestKey = randomUUID();

    // A retried request: same participant, same key.
    const repeatedId = r.joinRequests.get(requestKey);
    if (repeatedId) {
      const p = this.participant(r, repeatedId);
      if (p.leftAt) throw new IncidentError(409, 'that join was already used, please join again');
      return this.joined(r, p);
    }

    // This tab is already inside.
    const inside = this.present(r).find((p) => r.secrets.get(p.id)?.clientId === clientId);
    if (inside) {
      r.joinRequests.set(requestKey, inside.id);
      return this.joined(r, inside);
    }

    // The same tab coming back under the same name is the same person, so their private messages are still theirs.
    let participant = r.participants.find((p) => p.name === name && r.secrets.get(p.id)?.clientId === clientId);
    if (participant) {
      participant.joinedAt = this.now().toISOString();
      participant.leftAt = null;
    } else {
      participant = { id: randomUUID(), name, joinedAt: this.now().toISOString(), leftAt: null };
      r.participants.push(participant);
    }
    r.secrets.set(participant.id, { key: randomBytes(24).toString('base64url'), clientId });
    r.joinRequests.set(requestKey, participant.id);
    this.addEvent(r, participant.id, name, { type: 'participant_joined', payload: { participant: { ...participant } } });
    return this.joined(r, participant);
  }

  leave(incidentId: string, participantId: unknown, key: unknown): void {
    const r = this.activeRecord(incidentId);
    const p = this.authenticate(r, participantId, key);
    p.leftAt = this.now().toISOString();
    this.addEvent(r, p.id, p.name, { type: 'participant_left', payload: { participantId: p.id } });
  }

  end(incidentId: string, participantId: unknown, key: unknown): Incident {
    const r = this.activeRecord(incidentId);
    const p = this.authenticate(r, participantId, key);
    const endedAt = this.now().toISOString();
    r.incident.status = 'ended';
    r.incident.endedAt = endedAt;
    this.addEvent(r, p.id, p.name, { type: 'incident_ended', payload: { endedAt } });
    return { ...r.incident };
  }

  /** May this key open this participant's private topic? null = yes. Allowed on ended incidents (read only). */
  checkSubscribe(incidentId: string, participantId: string, key: unknown): IncidentRefusal | null {
    const r = this.records.get(incidentId);
    if (!r) return 'unknown_incident';
    return this.keyMatches(r, participantId, key) ? null : 'bad_key';
  }

  private keyMatches(r: IncidentRecord, participantId: string, key: unknown): boolean {
    const p = r.participants.find((x) => x.id === participantId);
    return !!p && !p.leftAt && typeof key === 'string' && r.secrets.get(p.id)?.key === key;
  }

  private authenticate(r: IncidentRecord, participantId: unknown, key: unknown): Participant {
    if (typeof participantId !== 'string') throw new IncidentError(400, 'participantId is required');
    if (!this.keyMatches(r, participantId, key)) throw new IncidentError(401, 'you are not in this incident');
    return this.participant(r, participantId);
  }

  private record(incidentId: string): IncidentRecord {
    const r = this.records.get(incidentId);
    if (!r) throw new IncidentError(404, 'this incident no longer exists');
    return r;
  }

  private activeRecord(incidentId: string): IncidentRecord {
    const r = this.record(incidentId);
    if (r.incident.status === 'ended') throw new IncidentError(409, 'this incident has ended');
    return r;
  }

  /** May a pin or message still be added? */
  private openForPosts(incidentId: string): IncidentRecord {
    // BUG ended_mutation: pins and messages are still accepted after the end.
    return bug('ended_mutation') ? this.record(incidentId) : this.activeRecord(incidentId);
  }

  private participant(r: IncidentRecord, id: string): Participant {
    const p = r.participants.find((x) => x.id === id);
    if (!p) throw new IncidentError(404, 'unknown participant');
    return p;
  }

  private present(r: IncidentRecord): Participant[] {
    return r.participants.filter((p) => !p.leftAt);
  }

  private joined(r: IncidentRecord, p: Participant): JoinIncidentResponse {
    return { participant: { ...p }, key: r.secrets.get(p.id)!.key };
  }

  private addEvent(r: IncidentRecord, actorId: string | null, actorName: string, body: IncidentEventBody): void {
    const event: IncidentEvent = {
      id: randomUUID(),
      seq: r.nextSeq++,
      actorId,
      actorName,
      at: this.now().toISOString(),
      ...body,
    };
    r.events.push(event);
    this.opts.onEvent?.(
      r.incident.id,
      event,
      this.present(r).map((p) => p.id),
    );
  }
}
