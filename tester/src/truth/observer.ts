/** The tester as one more participant, joined by API, listening on its own private topic. */
import { io, type Socket } from 'socket.io-client';
import { config, protocol } from '../config';
import { until, waitFor } from '../harness/wait';
import { call, get } from './api';

export class Observer {
  /** Everything the server ever sent this participant, in arrival order. */
  received: any[] = [];
  /** Events by id, from live delivery and snapshots. */
  events = new Map<string, any>();
  private socket?: Socket;

  private constructor(
    readonly incidentId: string,
    readonly participantId: string,
    readonly key: string,
    readonly title: string,
  ) {}

  static async create(title: string): Promise<Observer> {
    const { body } = await call('POST', '/api/incidents', { title, createdByName: 'Observer' });
    const id = body.incident.id as string;
    const joined = await call('POST', `/api/incidents/${id}/join`, { name: 'Observer', clientId: `qa-${title}`, idempotencyKey: `qa-${title}` });
    const observer = new Observer(id, joined.body.participant.id, joined.body.key, title);
    await observer.listen();
    return observer;
  }

  private async listen(): Promise<void> {
    const topic = protocol.participantTopic(config.orgId, this.incidentId, this.participantId);
    const socket = io(config.api, { auth: { 'org-id': config.orgId }, transports: ['websocket'] });
    this.socket = socket;
    socket.on('connect', () => socket.emit(protocol.subscribe, { topic, key: this.key }));
    socket.on('disconnect', (reason) => reason === 'io server disconnect' && setTimeout(() => socket.connect(), 500));
    socket.on('connect_error', () => !socket.active && setTimeout(() => socket.connected || socket.connect(), 1000));
    socket.on(topic, (message: any) => {
      this.received.push(message);
      for (const e of message.kind === 'snapshot' ? message.snapshot.events : [message.event]) if (e) this.events.set(e.id, e);
    });
    await waitFor('observer snapshot', () => this.received.length, (n) => n > 0, 10_000);
  }

  async snapshot(): Promise<any> {
    return get(`/api/incidents/${this.incidentId}`, this.key);
  }

  async history(key?: string): Promise<any[]> {
    return (await get(`/api/incidents/${this.incidentId}/events?afterSeq=0`, key)).events;
  }

  async present(): Promise<{ id: string; name: string }[]> {
    return (await this.snapshot()).participants.filter((p: any) => !p.leftAt);
  }

  /** True once something containing this text has reached the observer. */
  async heard(text: string, withinMs: number): Promise<boolean> {
    return (await until(() => JSON.stringify(this.received).includes(text), Boolean, withinMs)).ok;
  }

  async close(): Promise<void> {
    await call('POST', `/api/incidents/${this.incidentId}/end`, { participantId: this.participantId }, this.key).catch(() => undefined);
    this.socket?.close();
  }
}
