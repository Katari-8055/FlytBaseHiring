import { randomBytes, randomUUID } from 'node:crypto';
import type {
  CreateIncidentRequest,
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
import { incidentConfig } from './config.js';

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
  nextSeq: number;
  /** Server-only secrets, by participant id. */
  secrets: Map<string, { key: string; clientId: string }>;
  /** idempotencyKey -> participant id. */
  joinRequests: Map<string, string>;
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
      nextSeq: 1,
      secrets: new Map(),
      joinRequests: new Map(),
    };
    this.records.set(incident.id, record);
    if (requestKey) this.createRequests.set(requestKey, incident.id);
    this.addEvent(record, null, createdByName, { type: 'incident_started', payload: { title } });
    return { ...incident };
  }

  list(): IncidentSummary[] {
    return [...this.records.values()].map((r) => ({ ...r.incident, participantCount: this.present(r).length }));
  }

  snapshot(incidentId: string): IncidentSnapshot {
    const r = this.record(incidentId);
    return {
      incident: { ...r.incident },
      participants: r.participants.map((p) => ({ ...p })),
      events: [...r.events],
      lastSeq: r.nextSeq - 1,
    };
  }

  join(incidentId: string, body: Partial<JoinIncidentRequest>): JoinIncidentResponse {
    const r = this.activeRecord(incidentId);
    const name = text(body.name, 'name', incidentConfig.maxNameLength);
    const clientId = text(body.clientId, 'clientId', incidentConfig.maxTokenLength);
    const requestKey = text(body.idempotencyKey, 'idempotencyKey', incidentConfig.maxTokenLength);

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

    const participant: Participant = { id: randomUUID(), name, joinedAt: this.now().toISOString(), leftAt: null };
    r.participants.push(participant);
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
