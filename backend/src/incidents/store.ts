import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { INCIDENT_LIMITS, PHOTO_PATTERN, PIN_CATEGORIES, ROLES, metresBetween } from '@cockpit/protocol';
import type {
  Area,
  AreaShape,
  ChatMessage,
  CreateAreaRequest,
  CreateDroneRequest,
  CreateIncidentRequest,
  CreateIncidentResponse,
  CreatePinRequest,
  DroneRequest,
  GeoPoint,
  Incident,
  IncidentEvent,
  IncidentEventBody,
  IncidentEventsResponse,
  IncidentMessage,
  IncidentRefusal,
  IncidentSnapshot,
  InviteInfo,
  JoinIncidentRequest,
  JoinIncidentResponse,
  LocationRequest,
  Participant,
  Pin,
  PinCategory,
  ReceiptRequest,
  Role,
  SendMessageRequest,
  SharedContext,
  UpdateDroneRequest,
} from '@cockpit/protocol';
import { bug } from '../bugs.js';
import type { DroneReading } from './watcher.js';
import { incidentConfig } from './config.js';
import { RECORD, canReadMessage, eventFor, hide, type Viewer } from './visibility.js';

export class IncidentError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** One answer for "does not exist" and "not yours", so a stranger learns nothing. */
const notFound = () => new IncidentError(404, 'not found');
const badInvite = () => new IncidentError(404, 'this invite link is not valid');

const secret = () => randomBytes(24).toString('base64url');

function same(a: string | undefined, b: unknown): boolean {
  if (!a || typeof b !== 'string' || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

interface IncidentRecord {
  incident: Incident;
  ownerKey: string;
  inviteToken: string;
  reviewTokens: string[];
  participants: Participant[];
  events: IncidentEvent[];
  pins: Map<string, Pin>;
  areas: Map<string, Area>;
  messages: Map<string, ChatMessage>;
  requests: Map<string, DroneRequest>;
  nextSeq: number;
  /** Server-only secrets, by participant id. */
  secrets: Map<string, { key: string; clientId: string }>;
  /** idempotencyKey -> participant id. */
  joinRequests: Map<string, string>;
  /** Last freshness recorded per drone; a drone not listed counts as live. */
  drones: Map<string, DroneReading['freshness']>;
  /** Last position written to the record, per participant. */
  recordedAt: Map<string, GeoPoint & { time: number }>;
}

export interface IncidentStoreOptions {
  /** Called once per new event, after it is stored. */
  onEvent?: (incidentId: string, event: IncidentEvent, presentIds: string[]) => void;
  /** A message to members that is not part of the record. */
  onLive?: (incidentId: string, message: IncidentMessage, presentIds: string[]) => void;
  dronePosition?: (droneId: string) => GeoPoint | null;
  /** How fresh each drone is right now, for one last look before a record closes. */
  droneReadings?: () => DroneReading[];
  now?: () => Date;
}

function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || !value.trim()) throw new IncidentError(400, `${field} is required`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new IncidentError(400, `${field} must be at most ${max} characters`);
  return trimmed;
}

const token = (value: unknown, field: string) => text(value, field, incidentConfig.maxTokenLength);

const optionalDrone = (value: unknown): string | null =>
  value === undefined || value === null || value === '' ? null : token(value, 'droneId');

function coordinate(value: unknown, field: string, limit: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > limit) {
    throw new IncidentError(400, `${field} must be a number between -${limit} and ${limit}`);
  }
  return value;
}

const point = (value: unknown, field: string): GeoPoint => {
  const p = (value ?? {}) as Partial<GeoPoint>;
  return { lat: coordinate(p.lat, `${field}.lat`, 90), lon: coordinate(p.lon, `${field}.lon`, 180) };
};

function photo(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > INCIDENT_LIMITS.photoChars || !PHOTO_PATTERN.test(value)) {
    throw new IncidentError(400, 'photo must be a small JPEG or PNG');
  }
  return value;
}

function areaShape(body: Record<string, unknown>): AreaShape {
  if (body.shape === 'circle') {
    const radiusM = body.radiusM;
    if (typeof radiusM !== 'number' || !(radiusM > 0) || radiusM > INCIDENT_LIMITS.areaRadiusM) {
      throw new IncidentError(400, `radiusM must be between 0 and ${INCIDENT_LIMITS.areaRadiusM}`);
    }
    return { shape: 'circle', center: point(body.center, 'center'), radiusM };
  }
  if (body.shape === 'polygon') {
    const points = Array.isArray(body.points) ? body.points : [];
    if (points.length < 3 || points.length > INCIDENT_LIMITS.areaPoints) {
      throw new IncidentError(400, `a polygon needs 3 to ${INCIDENT_LIMITS.areaPoints} points`);
    }
    return { shape: 'polygon', points: points.map((p, i) => point(p, `points[${i}]`)) };
  }
  throw new IncidentError(400, "shape must be 'circle' or 'polygon'");
}

export class IncidentStore {
  private records = new Map<string, IncidentRecord>();
  /** idempotencyKey -> incident id. */
  private createRequests = new Map<string, string>();
  private readonly now: () => Date;

  constructor(private opts: IncidentStoreOptions = {}) {
    this.now = opts.now ?? (() => new Date());
  }

  // ---- start, invite, join, leave, end ----

  create(body: Partial<CreateIncidentRequest>): CreateIncidentResponse {
    const title = text(body.title, 'title', incidentConfig.maxTitleLength);
    const createdByName = text(body.createdByName, 'createdByName', incidentConfig.maxNameLength);
    const requestKey = token(body.idempotencyKey, 'idempotencyKey');

    let r = this.records.get(this.createRequests.get(requestKey) ?? '');
    if (!r) {
      const incident: Incident = {
        id: randomUUID(),
        title,
        status: 'active',
        createdAt: this.now().toISOString(),
        endedAt: null,
        createdByName,
        location: null,
      };
      r = {
        incident,
        ownerKey: secret(),
        inviteToken: secret(),
        reviewTokens: [],
        participants: [],
        events: [],
        pins: new Map(),
        areas: new Map(),
        messages: new Map(),
        requests: new Map(),
        nextSeq: 1,
        secrets: new Map(),
        joinRequests: new Map(),
        drones: new Map(),
        recordedAt: new Map(),
      };
      this.records.set(incident.id, r);
      this.createRequests.set(requestKey, incident.id);
      this.addEvent(r, null, createdByName, { type: 'incident_started', payload: { title } });
    }
    return { incident: { ...r.incident }, ownerKey: r.ownerKey, inviteToken: r.inviteToken };
  }

  invite(inviteToken: unknown): InviteInfo {
    const r = this.invited(inviteToken);
    return { incident: { id: r.incident.id, title: r.incident.title } };
  }

  join(inviteToken: unknown, body: Partial<JoinIncidentRequest>, ownerKey?: unknown): JoinIncidentResponse {
    const r = this.invited(inviteToken);
    const name = text(body.name, 'name', incidentConfig.maxNameLength);
    const role = body.role as Role;
    if (!ROLES.includes(role)) throw new IncidentError(400, `role must be one of ${ROLES.join(', ')}`);
    // The owner may end the incident, so that role needs proof. Every other role is self-declared.
    // BUG non_owner_end: anyone may declare themselves the owner, and then gets the owner's powers.
    if (role === 'owner' && !same(r.ownerKey, ownerKey) && !bug('non_owner_end')) {
      throw new IncidentError(403, 'only the person who started the incident can join as its owner');
    }
    let clientId = token(body.clientId, 'clientId');
    let requestKey = token(body.idempotencyKey, 'idempotencyKey');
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
    const at = this.now().toISOString();
    const fresh = { name, role, joinedAt: at, leftAt: null, presence: 'disconnected' as const, presenceAt: at, location: null };
    let participant = r.participants.find((p) => p.name === name && r.secrets.get(p.id)?.clientId === clientId);
    if (participant) {
      Object.assign(participant, fresh);
    } else {
      participant = { id: randomUUID(), ...fresh };
      r.participants.push(participant);
    }
    r.secrets.set(participant.id, { key: secret(), clientId });
    r.joinRequests.set(requestKey, participant.id);
    this.addEvent(r, participant.id, name, { type: 'participant_joined', payload: { participant: { ...participant } } });
    return this.joined(r, participant);
  }

  leave(incidentId: string, participantId: unknown, key: unknown): void {
    const r = this.openFor(incidentId);
    const p = this.authenticate(r, participantId, key);
    p.leftAt = p.presenceAt = this.now().toISOString();
    p.presence = 'left';
    this.addEvent(r, p.id, p.name, { type: 'participant_left', payload: { participantId: p.id } });
  }

  /** Only the owner: either the owner key, or a participant who proved they are the owner when joining. */
  end(incidentId: string, auth: { ownerKey?: unknown; participantId?: unknown; key?: unknown }): Incident {
    const r = this.records.get(incidentId);
    if (!r) throw notFound();
    const member = this.memberBy(r, auth.participantId, auth.key);
    if (!same(r.ownerKey, auth.ownerKey)) {
      if (!member) throw notFound();
      if (member.role !== 'owner') throw new IncidentError(403, 'only the incident owner can end it');
    }
    // Ending twice is the same as ending once.
    if (r.incident.status === 'ended') return { ...r.incident };
    // A change since the last check, such as a drone coming back, still belongs in the record.
    this.noteDrones(this.opts.droneReadings?.() ?? []);
    const endedAt = this.now().toISOString();
    r.incident.status = 'ended';
    r.incident.endedAt = endedAt;
    this.addEvent(r, member?.id ?? null, member?.name ?? r.incident.createdByName, {
      type: 'incident_ended',
      payload: { endedAt },
    });
    return { ...r.incident };
  }

  // ---- reading ----

  /**
   * Who may read this? While it runs: current members (their own view). Once ended: the owner
   * (the whole record). Everyone else gets "not found". Review links go through `review()`.
   */
  viewer(incidentId: string, auth: { key?: unknown; ownerKey?: unknown }): Viewer {
    const r = this.records.get(incidentId);
    if (!r) throw notFound();
    if (r.incident.status === 'ended') {
      if (same(r.ownerKey, auth.ownerKey)) return RECORD;
      // BUG ended_still_open: members can still read after the end, as if it were still running.
      if (!bug('ended_still_open')) throw notFound();
    }
    const member = this.present(r).find((p) => same(r.secrets.get(p.id)?.key, auth.key));
    if (!member) throw notFound();
    return member.id;
  }

  snapshot(incidentId: string, viewer: Viewer): IncidentSnapshot {
    const r = this.records.get(incidentId);
    if (!r) throw notFound();
    const pinsLeftOut = bug('history_missing') && r.incident.status === 'ended';
    return {
      incident: { ...r.incident },
      participants: r.participants.map((p) => ({ ...p })),
      events: this.eventsFor(r, viewer),
      pins: pinsLeftOut ? [] : [...r.pins.values()],
      areas: [...r.areas.values()].map((a) => ({ ...a })),
      messages: [...r.messages.values()].filter((m) => canReadMessage(m, viewer)),
      requests: [...r.requests.values()].map((q) => ({ ...q })),
      lastSeq: r.nextSeq - 1,
    };
  }

  /** Events with seq above `afterSeq`; what this viewer may not read arrives as `hidden`. */
  eventsAfter(incidentId: string, afterSeq: unknown, viewer: Viewer): IncidentEventsResponse {
    const r = this.records.get(incidentId);
    if (!r) throw notFound();
    const after = afterSeq === undefined ? 0 : Number(afterSeq);
    if (!Number.isInteger(after) || after < 0) throw new IncidentError(400, 'afterSeq must be a whole number, 0 or more');
    return {
      incident: { ...r.incident },
      events: this.eventsFor(r, viewer).filter((e) => e.seq > after),
      lastSeq: r.nextSeq - 1,
    };
  }

  createReviewToken(incidentId: string, ownerKey: unknown): { reviewToken: string } {
    const r = this.records.get(incidentId);
    if (!r || !same(r.ownerKey, ownerKey)) throw notFound();
    const reviewToken = secret();
    r.reviewTokens.push(reviewToken);
    return { reviewToken };
  }

  /** The closed record, for someone the owner gave a review link. */
  review(reviewToken: unknown): IncidentSnapshot {
    const r = [...this.records.values()].find((x) => x.reviewTokens.some((t) => same(t, reviewToken)));
    if (!r || r.incident.status !== 'ended') throw notFound();
    return this.snapshot(r.incident.id, RECORD);
  }

  private eventsFor(r: IncidentRecord, viewer: Viewer): IncidentEvent[] {
    return r.events.map((e) => {
      // BUG history_missing: the record of an ended incident leaves out its pins (seq stays, so no gap is chased).
      if (bug('history_missing') && r.incident.status === 'ended' && e.type === 'pin_added') return hide(e);
      return eventFor(e, viewer);
    });
  }

  /** Only used by BUG record_editable. */
  tamper(incidentId: string, eventId: string): void {
    const r = this.records.get(incidentId);
    if (!r) throw notFound();
    r.events = r.events.filter((e) => e.id !== eventId);
  }

  // ---- sharing ----

  addPin(incidentId: string, body: Partial<CreatePinRequest>, key: unknown): Pin {
    const r = this.openFor(incidentId);
    const author = this.authenticate(r, body.participantId, key);
    const id = token(body.id, 'id');
    const existing = this.repeated(r.pins, id, author.id);
    if (existing) return existing;

    const category = body.category ?? null;
    if (category !== null && !PIN_CATEGORIES.includes(category as PinCategory)) {
      throw new IncidentError(400, `category must be one of ${PIN_CATEGORIES.join(', ')}`);
    }
    const droneId = optionalDrone(body.droneId);
    const pin: Pin = {
      id,
      lat: coordinate(body.lat, 'lat', 90),
      lon: coordinate(body.lon, 'lon', 180),
      note: text(body.note, 'note', incidentConfig.maxNoteLength),
      category,
      droneId,
      createdBy: author.id,
      createdByName: author.name,
      createdAt: this.now().toISOString(),
      context: this.context(r, author, droneId),
      photo: photo(body.photo),
    };
    r.pins.set(id, pin);
    this.addEvent(r, author.id, author.name, { type: 'pin_added', payload: { pin } });
    return pin;
  }

  addArea(incidentId: string, body: Record<string, unknown>, key: unknown): Area {
    const r = this.openFor(incidentId);
    const author = this.authenticate(r, body.participantId, key);
    const id = token(body.id, 'id');
    const existing = this.repeated(r.areas, id, author.id);
    if (existing) return existing;

    const shape = areaShape(body);
    const label = text(body.label, 'label', incidentConfig.maxNoteLength);
    let old: Area | undefined;
    const replaces = (body as Partial<CreateAreaRequest>).replacesId;
    if (replaces) {
      old = r.areas.get(token(replaces, 'replacesId'));
      if (!old) throw new IncidentError(400, 'the area to replace does not exist');
      if (old.status === 'replaced') throw new IncidentError(409, 'that area was already replaced');
    }
    const droneId = optionalDrone(body.droneId);
    const area: Area = {
      ...shape,
      id,
      label,
      droneId,
      createdBy: author.id,
      createdByName: author.name,
      createdAt: this.now().toISOString(),
      context: this.context(r, author, droneId),
      version: old ? old.version + 1 : 1,
      replacesId: old?.id ?? null,
      replacedById: null,
      status: 'current',
    };
    if (old) r.areas.set(old.id, { ...old, status: 'replaced', replacedById: id });
    r.areas.set(id, area);
    this.addEvent(r, author.id, author.name, { type: 'area_added', payload: { area } });
    return area;
  }

  sendMessage(incidentId: string, body: Partial<SendMessageRequest>, key: unknown): ChatMessage {
    const r = this.openFor(incidentId);
    const author = this.authenticate(r, body.from, key);
    const id = token(body.id, 'id');
    const existing = r.messages.get(id);
    if (existing) {
      if (existing.from !== author.id) throw new IncidentError(409, 'that id is already used');
      return existing;
    }

    const droneId = optionalDrone(body.droneId);
    const message: ChatMessage = {
      id,
      from: author.id,
      fromName: author.name,
      to: this.recipients(r, author.id, body.to),
      text: text(body.text, 'text', incidentConfig.maxMessageLength),
      droneId,
      at: this.now().toISOString(),
      context: this.context(r, author, droneId),
      urgent: body.urgent === true,
      deliveredTo: [],
      acknowledgedBy: [],
    };
    r.messages.set(id, message);
    this.addEvent(r, author.id, author.name, { type: 'message_sent', payload: { message } });
    return message;
  }

  /** A recipient says their device has the message, or that they have read an urgent one. */
  receipt(incidentId: string, messageId: string, body: Partial<ReceiptRequest>, key: unknown): ChatMessage {
    const r = this.openFor(incidentId);
    const reader = this.authenticate(r, body.participantId, key);
    const message = r.messages.get(messageId);
    if (!message || message.from === reader.id || !canReadMessage(message, reader.id)) throw notFound();
    if (body.kind !== 'delivered' && body.kind !== 'acknowledged') {
      throw new IncidentError(400, "kind must be 'delivered' or 'acknowledged'");
    }
    const add = (list: string[]) => (list.includes(reader.id) ? list : [...list, reader.id]);
    const acknowledges = body.kind === 'acknowledged' && message.urgent && !message.acknowledgedBy.includes(reader.id);
    const next: ChatMessage = {
      ...message,
      deliveredTo: add(message.deliveredTo),
      acknowledgedBy: acknowledges ? add(message.acknowledgedBy) : message.acknowledgedBy,
    };
    // A new object, so the recorded "message sent" entry stays exactly as it was.
    r.messages.set(messageId, next);
    if (next.deliveredTo.length !== message.deliveredTo.length) {
      const readers = this.presentIds(r).filter((id) => canReadMessage(message, id));
      this.opts.onLive?.(incidentId, { kind: 'delivered', messageId, participantId: reader.id }, readers);
    }
    if (acknowledges) {
      const payload = { messageId, participantId: reader.id, from: message.from, to: message.to };
      this.addEvent(r, reader.id, reader.name, { type: 'message_acknowledged', payload });
    }
    return next;
  }

  addRequest(incidentId: string, body: Partial<CreateDroneRequest>, key: unknown): DroneRequest {
    const r = this.openFor(incidentId);
    const author = this.authenticate(r, body.participantId, key);
    const id = token(body.id, 'id');
    const existing = this.repeated(r.requests, id, author.id);
    if (existing) return existing;

    const droneId = optionalDrone(body.droneId);
    const place = body.lat === undefined && body.lon === undefined ? null : point(body, 'place');
    if (!droneId && !place) throw new IncidentError(400, 'a request needs a place or a drone');
    const at = this.now().toISOString();
    const request: DroneRequest = {
      id,
      text: text(body.text, 'text', INCIDENT_LIMITS.requestText),
      droneId,
      place,
      status: 'open',
      createdBy: author.id,
      createdByName: author.name,
      createdAt: at,
      handledByName: null,
      updatedAt: at,
      context: this.context(r, author, droneId),
    };
    r.requests.set(id, request);
    this.addEvent(r, author.id, author.name, { type: 'request_added', payload: { request } });
    return request;
  }

  /** The drone team (or the owner) takes a request on, finishes it or turns it down. */
  updateRequest(incidentId: string, requestId: string, body: Partial<UpdateDroneRequest>, key: unknown): DroneRequest {
    const r = this.openFor(incidentId);
    const actor = this.authenticate(r, body.participantId, key);
    const request = r.requests.get(requestId);
    if (!request) throw notFound();
    if (actor.role !== 'drone_operator' && actor.role !== 'owner') {
      throw new IncidentError(403, 'only the drone team or the owner can answer a request');
    }
    const status = body.status;
    if (status !== 'accepted' && status !== 'done' && status !== 'declined') {
      throw new IncidentError(400, "status must be 'accepted', 'done' or 'declined'");
    }
    if (request.status === status) return request;
    if (request.status === 'done' || request.status === 'declined') {
      throw new IncidentError(409, 'that request is already closed');
    }
    const next: DroneRequest = { ...request, status, handledByName: actor.name, updatedAt: this.now().toISOString() };
    r.requests.set(requestId, next);
    this.addEvent(r, actor.id, actor.name, { type: 'request_updated', payload: { request: next } });
    return next;
  }

  setIncidentLocation(incidentId: string, body: Record<string, unknown>, key: unknown): Incident {
    const r = this.openFor(incidentId);
    const author = this.authenticate(r, body.participantId, key);
    const location = { ...point(body, 'location'), setByName: author.name, at: this.now().toISOString() };
    r.incident.location = location;
    this.addEvent(r, author.id, author.name, { type: 'incident_location', payload: { location } });
    return { ...r.incident };
  }

  /** Where a person is. Every update reaches members; only real movement goes into the record. */
  setLocation(incidentId: string, body: Partial<LocationRequest>, key: unknown): void {
    const r = this.openFor(incidentId);
    const p = this.authenticate(r, body.participantId, key);
    const spot = point(body, 'location');
    const now = this.now();
    const at = now.toISOString();
    const moved = !p.location || metresBetween(p.location, spot) > incidentConfig.stillMetres;
    p.location = {
      ...spot,
      accuracy: typeof body.accuracy === 'number' && Number.isFinite(body.accuracy) ? body.accuracy : null,
      source: body.source === 'simulated' ? 'simulated' : 'device',
      at,
      movedAt: moved ? at : p.location!.movedAt,
    };
    const last = r.recordedAt.get(p.id);
    const significant =
      !last ||
      (metresBetween(last, spot) >= incidentConfig.recordMoveMetres &&
        now.getTime() - last.time >= incidentConfig.recordMoveEveryMs);
    if (significant) {
      r.recordedAt.set(p.id, { ...spot, time: now.getTime() });
      this.addEvent(r, p.id, p.name, {
        type: 'participant_location',
        payload: { participantId: p.id, location: { ...p.location } },
      });
    } else {
      this.opts.onLive?.(incidentId, { kind: 'location', participantId: p.id, location: { ...p.location } }, this.presentIds(r));
    }
  }

  // ---- what the server itself notices ----

  setPresence(incidentId: string, participantId: string, connected: boolean): void {
    const r = this.records.get(incidentId);
    const p = r?.participants.find((x) => x.id === participantId);
    if (!r || !p || p.leftAt || r.incident.status !== 'active') return;
    // BUG ghost_presence: a dropped connection is never noticed.
    if (bug('ghost_presence') && !connected) return;
    const presence = connected ? 'connected' : 'disconnected';
    if (p.presence === presence) return;
    p.presence = presence;
    p.presenceAt = this.now().toISOString();
    this.addEvent(r, p.id, p.name, { type: 'participant_presence', payload: { participantId: p.id, presence } });
  }

  /** Writes a history event for each active incident where a drone's freshness has changed. */
  noteDrones(readings: DroneReading[]): void {
    for (const r of this.active()) {
      for (const { droneId, freshness, lastDataAt } of readings) {
        if ((r.drones.get(droneId) ?? 'live') === freshness) continue;
        r.drones.set(droneId, freshness);
        this.addEvent(r, null, 'System', { type: 'drone_freshness', payload: { droneId, freshness, lastDataAt } });
      }
    }
  }

  /** Flight changes, warnings and simulator events go into every running incident. */
  noteSystem(body: IncidentEventBody): void {
    for (const r of this.active()) this.addEvent(r, null, 'System', body);
  }

  /** May this key open this participant's private topic? null = yes. */
  checkSubscribe(incidentId: string, participantId: string, key: unknown): IncidentRefusal | null {
    const r = this.records.get(incidentId);
    if (!r) return 'unknown_incident';
    if (!this.memberBy(r, participantId, key)) return 'bad_key';
    // BUG ended_still_open: an ended incident can still be listened to.
    return r.incident.status === 'ended' && !bug('ended_still_open') ? 'ended' : null;
  }

  // ---- helpers ----

  private active(): IncidentRecord[] {
    return [...this.records.values()].filter((r) => r.incident.status === 'active');
  }

  private invited(inviteToken: unknown): IncidentRecord {
    const r = [...this.records.values()].find((x) => same(x.inviteToken, inviteToken));
    // BUG ended_still_open: the invite link keeps working after the end.
    if (!r || (r.incident.status === 'ended' && !bug('ended_still_open'))) throw badInvite();
    return r;
  }

  /** The incident, if things may still be changed in it. */
  private openFor(incidentId: string): IncidentRecord {
    const r = this.records.get(incidentId);
    if (!r) throw notFound();
    // BUG ended_still_open: posting still works after the end.
    if (r.incident.status === 'ended' && !bug('ended_still_open')) {
      throw new IncidentError(409, 'this incident has ended');
    }
    return r;
  }

  private repeated<T extends { createdBy: string }>(items: Map<string, T>, id: string, authorId: string): T | undefined {
    const existing = items.get(id);
    if (existing && existing.createdBy !== authorId) throw new IncidentError(409, 'that id is already used');
    return existing;
  }

  private context(r: IncidentRecord, author: Participant, droneId: string | null): SharedContext {
    const spot = (p: GeoPoint | null | undefined) => (p ? { lat: p.lat, lon: p.lon } : null);
    return {
      incidentLocation: spot(r.incident.location),
      authorLocation: spot(author.location),
      dronePosition: droneId ? spot(this.opts.dronePosition?.(droneId)) : null,
    };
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

  private memberBy(r: IncidentRecord, participantId: unknown, key: unknown): Participant | null {
    const p = r.participants.find((x) => x.id === participantId);
    return p && !p.leftAt && same(r.secrets.get(p.id)?.key, key) ? p : null;
  }

  private authenticate(r: IncidentRecord, participantId: unknown, key: unknown): Participant {
    const p = this.memberBy(r, participantId, key);
    if (!p) throw new IncidentError(401, 'you are not in this incident');
    return p;
  }

  private participant(r: IncidentRecord, id: string): Participant {
    const p = r.participants.find((x) => x.id === id);
    if (!p) throw notFound();
    return p;
  }

  private present(r: IncidentRecord): Participant[] {
    return r.participants.filter((p) => !p.leftAt);
  }

  private presentIds(r: IncidentRecord): string[] {
    return this.present(r).map((p) => p.id);
  }

  private joined(r: IncidentRecord, p: Participant): JoinIncidentResponse {
    return { incidentId: r.incident.id, participant: { ...p }, key: r.secrets.get(p.id)!.key };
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
    this.opts.onEvent?.(r.incident.id, event, this.presentIds(r));
  }
}
