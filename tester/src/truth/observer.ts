/**
 * The tester as one more participant: it joins through the same invite link, listens on its own
 * private topic and keeps everything the server sends it. This is the truth the screens are held to.
 */
import { randomUUID } from 'node:crypto';
import { io, type Socket } from 'socket.io-client';
import { config, protocol } from '../config';
import { until, waitFor } from '../harness/wait';
import { call } from './api';

export class Observer {
  /** Everything the server ever sent this participant, in arrival order. */
  received: any[] = [];
  /** Events by id, from live delivery and snapshots. */
  events = new Map<string, any>();
  private socket?: Socket;
  private posts = 0;

  private constructor(
    readonly incidentId: string,
    readonly participantId: string,
    readonly key: string,
    readonly inviteToken: string,
  ) {}

  static async join(inviteToken: string, name = 'Observer', role = 'remote'): Promise<Observer> {
    const id = randomUUID();
    const joined = await call('POST', `/api/invites/${inviteToken}/join`, { name, role, clientId: `qa-${id}`, idempotencyKey: `qa-${id}` });
    if (joined.status !== 200) throw new Error(`the observer could not join: ${joined.status} ${JSON.stringify(joined.body)}`);
    const observer = new Observer(joined.body.incidentId, joined.body.participant.id, joined.body.key, inviteToken);
    await observer.listen();
    return observer;
  }

  get headers(): Record<string, string> {
    return { [protocol.participantKey]: this.key };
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

  post(path: string, body: Record<string, unknown>) {
    return call('POST', `/api/incidents/${this.incidentId}/${path}`, body, this.headers);
  }

  pin(note: string, lat = 18.5612, lon = 73.6945) {
    return this.post('pins', { id: `qa-${randomUUID()}`, participantId: this.participantId, lat, lon, note });
  }

  say(text: string, to: 'everyone' | string[] = 'everyone') {
    return this.post('messages', { id: `qa-${randomUUID()}`, from: this.participantId, to, text });
  }

  locate(lat: number, lon: number) {
    return this.post('location', { participantId: this.participantId, lat, lon, accuracy: 5, source: 'device', seq: ++this.posts });
  }

  async snapshot(): Promise<any> {
    return (await call('GET', `/api/incidents/${this.incidentId}`, undefined, this.headers)).body;
  }

  /** True once something containing this text has reached the observer. */
  async heard(text: string, withinMs: number): Promise<boolean> {
    return (await until(() => JSON.stringify(this.received).includes(text), Boolean, withinMs)).ok;
  }

  close(): void {
    this.socket?.close();
  }
}
