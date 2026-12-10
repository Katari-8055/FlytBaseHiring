/** A running app plus short helpers for incident tests. */
import request from 'supertest';
import { io as ioc, type Socket } from 'socket.io-client';
import { expect } from 'vitest';
import { OWNER_KEY_HEADER, PARTICIPANT_KEY_HEADER, participantTopic } from '@cockpit/protocol';
import type { CreateIncidentResponse, IncidentEvent, IncidentMessage, JoinIncidentResponse, Role } from '@cockpit/protocol';
import { createApp } from '../src/app';

export async function harness() {
  const app = createApp({
    simSharedSecret: 'sim-secret',
    simUrl: 'http://127.0.0.1:1',
    corsOrigin: ['*'],
    orgId: 'flytbase',
    videoApiUrl: 'http://127.0.0.1:1',
    videoRtspInternal: 'rtsp://localhost:8554',
    videoWhepPublicUrl: 'http://localhost:8889',
    videoSampleFiles: ['/samples/sample-1.mp4'],
  });
  await new Promise<void>((r) => app.httpServer.listen(0, r));
  const addr = app.httpServer.address();
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  const sockets: Socket[] = [];
  const api = () => request(app.app);
  let counter = 0;
  const unique = () => `id-${++counter}-${Math.floor(performance.now())}`;

  const start = async (title = 'Factory fire', idempotencyKey = unique()) => {
    const res = await api().post('/api/incidents').send({ title, createdByName: 'Ravi', idempotencyKey });
    return res.body as CreateIncidentResponse;
  };

  const join = async (inc: CreateIncidentResponse, name: string, role: Role = 'field', extra: Record<string, string> = {}) => {
    const req = api().post(`/api/invites/${inc.inviteToken}/join`);
    if (role === 'owner') req.set(OWNER_KEY_HEADER, inc.ownerKey);
    const res = await req.send({ name, role, clientId: unique(), idempotencyKey: unique(), ...extra });
    return { status: res.status, ...(res.body as JoinIncidentResponse & { error?: string }) };
  };

  type Member = Awaited<ReturnType<typeof join>>;

  /** POST as a member. */
  const post = (m: Member, path: string, body: object = {}) =>
    api()
      .post(`/api/incidents/${m.incidentId}/${path}`)
      .set(PARTICIPANT_KEY_HEADER, m.key)
      .send({ participantId: m.participant.id, from: m.participant.id, ...body });

  const read = (m: Member, path = '') => api().get(`/api/incidents/${m.incidentId}${path}`).set(PARTICIPANT_KEY_HEADER, m.key);

  const end = (inc: CreateIncidentResponse) => api().post(`/api/incidents/${inc.incident.id}/end`).set(OWNER_KEY_HEADER, inc.ownerKey);

  const record = (inc: CreateIncidentResponse, path = '') =>
    api().get(`/api/incidents/${inc.incident.id}${path}`).set(OWNER_KEY_HEADER, inc.ownerKey);

  const history = async (inc: CreateIncidentResponse, m: Member) =>
    ((await read(m, '/events?afterSeq=0')).body.events ?? []) as IncidentEvent[];

  /** Opens a socket on a participant topic and collects what arrives. */
  const listen = async (m: Member, key: string | undefined = m.key) => {
    const socket = ioc(baseUrl, { transports: ['websocket'], reconnection: false });
    sockets.push(socket);
    await new Promise<void>((r) => socket.on('connect', () => r()));
    const topic = participantTopic('flytbase', m.incidentId, m.participant.id);
    const received: IncidentMessage[] = [];
    socket.on(topic, (msg: IncidentMessage) => received.push(msg));
    socket.emit('Subscribe', { topic, key });
    await expect.poll(() => received.length).toBeGreaterThan(0);
    return { socket, received, events: () => received.flatMap((r) => (r.kind === 'event' ? [r.event] : [])) };
  };

  const close = () => {
    for (const s of sockets.splice(0)) s.close();
    app.io.close();
    app.httpServer.close();
  };

  return { app, api, unique, start, join, post, read, end, record, history, listen, close, baseUrl };
}

export type Harness = Awaited<ReturnType<typeof harness>>;
