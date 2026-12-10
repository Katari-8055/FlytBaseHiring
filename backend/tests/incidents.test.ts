import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { io as ioc, type Socket } from 'socket.io-client';
import { PARTICIPANT_KEY_HEADER, participantTopic } from '@cockpit/protocol';
import type { IncidentEvent, IncidentMessage, IncidentSnapshot, JoinIncidentResponse } from '@cockpit/protocol';
import { createApp } from '../src/app';

let app: ReturnType<typeof createApp>;
let baseUrl = '';
const sockets: Socket[] = [];

beforeAll(async () => {
  app = createApp({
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
  baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});

afterEach(() => {
  for (const s of sockets.splice(0)) s.close();
});

afterAll(() => {
  app.io.close();
  app.httpServer.close();
});

const api = () => request(app.app);
let counter = 0;
const unique = () => `id-${++counter}`;

async function start(title = 'Factory fire') {
  const res = await api().post('/api/incidents').send({ title, createdByName: 'Asha' });
  return res.body.incident.id as string;
}

async function join(id: string, name = 'Asha', clientId = unique(), idempotencyKey = unique()) {
  const res = await api().post(`/api/incidents/${id}/join`).send({ name, clientId, idempotencyKey });
  return { status: res.status, ...(res.body as JoinIncidentResponse & { error?: string }) };
}

const act = (id: string, action: 'leave' | 'end', participantId: string, key?: string) => {
  const req = api().post(`/api/incidents/${id}/${action}`);
  if (key) req.set(PARTICIPANT_KEY_HEADER, key);
  return req.send({ participantId });
};

const snapshot = async (id: string) => (await api().get(`/api/incidents/${id}`)).body as IncidentSnapshot;

/** Opens a socket, subscribes to a participant topic and collects what arrives. */
async function listen(incidentId: string, participantId: string, key?: string) {
  const socket = ioc(baseUrl, { transports: ['websocket'], reconnection: false });
  sockets.push(socket);
  await new Promise<void>((r) => socket.on('connect', () => r()));
  const topic = participantTopic('flytbase', incidentId, participantId);
  const received: IncidentMessage[] = [];
  socket.on(topic, (m: IncidentMessage) => received.push(m));
  socket.emit('Subscribe', { topic, key });
  await expect.poll(() => received.length).toBeGreaterThan(0);
  return received;
}

const events = (received: IncidentMessage[]): IncidentEvent[] =>
  received.flatMap((m) => (m.kind === 'event' ? [m.event] : []));

describe('join rules', () => {
  it('returns the same participant and key when the same idempotencyKey is retried', async () => {
    const id = await start();
    const first = await join(id, 'Asha', 'tab-a', 'req-1');
    const retry = await join(id, 'Asha', 'tab-a', 'req-1');
    expect(retry.participant.id).toBe(first.participant.id);
    expect(retry.key).toBe(first.key);
    expect((await snapshot(id)).participants).toHaveLength(1);
  });

  it('returns the existing participant when the same clientId is already inside', async () => {
    const id = await start();
    const first = await join(id, 'Asha', 'tab-a');
    const again = await join(id, 'Asha', 'tab-a');
    expect(again.participant.id).toBe(first.participant.id);
    expect((await snapshot(id)).participants).toHaveLength(1);
  });

  it('keeps different people with the same name apart', async () => {
    const id = await start();
    const a = await join(id, 'Sam');
    const b = await join(id, 'Sam');
    expect(a.participant.id).not.toBe(b.participant.id);
    expect(a.key).not.toBe(b.key);
  });

  it('creates one incident when the start request is retried', async () => {
    const body = { title: 'Retry', createdByName: 'Asha', idempotencyKey: 'start-1' };
    const a = await api().post('/api/incidents').send(body);
    const b = await api().post('/api/incidents').send(body);
    expect(b.body.incident.id).toBe(a.body.incident.id);
  });

  it('never exposes keys or clientIds in anything other people can read', async () => {
    const id = await start();
    const a = await join(id, 'Asha', 'secret-client-id');
    const visible = JSON.stringify([await snapshot(id), (await api().get('/api/incidents')).body]);
    expect(visible).not.toContain(a.key);
    expect(visible).not.toContain('secret-client-id');
  });
});

describe('leave and end', () => {
  it('marks the leaver and refuses a second leave', async () => {
    const id = await start();
    const a = await join(id);
    expect((await act(id, 'leave', a.participant.id, a.key)).status).toBe(200);
    expect((await snapshot(id)).participants[0].leftAt).not.toBeNull();
    expect((await act(id, 'leave', a.participant.id, a.key)).status).toBe(401);
  });

  it('does not let a participant id alone remove someone or end the incident', async () => {
    const id = await start();
    const a = await join(id);
    const b = await join(id, 'Bo');
    expect((await act(id, 'leave', a.participant.id)).status).toBe(401);
    expect((await act(id, 'end', a.participant.id, b.key)).status).toBe(401);
    expect((await snapshot(id)).incident.status).toBe('active');
  });

  it('rejects every action on an ended incident, including join', async () => {
    const id = await start();
    const a = await join(id, 'Asha', 'tab-a', 'req-a');
    expect((await act(id, 'end', a.participant.id, a.key)).status).toBe(200);
    const late = await join(id, 'Bo');
    expect(late.status).toBe(409);
    expect(late.error).toBe('this incident has ended');
    expect((await join(id, 'Asha', 'tab-a', 'req-a')).status).toBe(409);
    expect((await act(id, 'leave', a.participant.id, a.key)).status).toBe(409);
    expect((await act(id, 'end', a.participant.id, a.key)).status).toBe(409);
    expect((await snapshot(id)).incident.status).toBe('ended');
  });

  it('answers unknown incidents and broken bodies with plain JSON', async () => {
    const unknown = await api().get('/api/incidents/nope');
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toBe('this incident no longer exists');
    const broken = await api().post('/api/incidents').set('content-type', 'application/json').send('{oops');
    expect(broken.status).toBe(400);
    expect(broken.body.error).toBe('invalid request');
    expect((await api().post('/api/incidents').send({ title: '  ', createdByName: 'A' })).status).toBe(400);
  });
});

describe('events', () => {
  it('numbers events 1, 2, 3… with no gaps and unique ids', async () => {
    const id = await start();
    const a = await join(id);
    const b = await join(id, 'Bo');
    await act(id, 'leave', b.participant.id, b.key);
    await act(id, 'end', a.participant.id, a.key);
    const snap = await snapshot(id);
    expect(snap.events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(snap.lastSeq).toBe(5);
    expect(new Set(snap.events.map((e) => e.id)).size).toBe(5);
    expect(snap.events.map((e) => e.type)).toEqual([
      'incident_started',
      'participant_joined',
      'participant_joined',
      'participant_left',
      'incident_ended',
    ]);
    for (const e of snap.events) expect(new Date(e.at).toISOString()).toBe(e.at);
  });
});

describe('private participant topics', () => {
  it('sends a snapshot and then live events to a holder of the right key', async () => {
    const id = await start();
    const a = await join(id);
    const received = await listen(id, a.participant.id, a.key);
    expect(received[0]).toMatchObject({ kind: 'snapshot', snapshot: { lastSeq: 2 } });
    await join(id, 'Bo');
    await expect.poll(() => events(received).map((e) => e.seq)).toEqual([3]);
  });

  it('refuses a missing, wrong or someone else’s key and delivers nothing afterwards', async () => {
    const id = await start();
    const a = await join(id);
    const b = await join(id, 'Bo');
    const spies = [
      await listen(id, a.participant.id),
      await listen(id, a.participant.id, 'wrong'),
      await listen(id, a.participant.id, b.key),
    ];
    const owner = await listen(id, a.participant.id, a.key);
    await join(id, 'Cy');
    await expect.poll(() => events(owner).length).toBe(1);
    for (const spy of spies) expect(spy).toEqual([{ kind: 'refused', reason: 'bad_key' }]);
  });

  it('stops delivering to someone who left', async () => {
    const id = await start();
    const a = await join(id);
    const b = await join(id, 'Bo');
    const leaver = await listen(id, a.participant.id, a.key);
    const stayer = await listen(id, b.participant.id, b.key);
    await act(id, 'leave', a.participant.id, a.key);
    await join(id, 'Cy');
    await expect.poll(() => events(stayer).map((e) => e.type)).toEqual(['participant_left', 'participant_joined']);
    expect(events(leaver)).toEqual([]);
  });

  it('says the incident is unknown, as after a server restart', async () => {
    expect(await listen('gone', 'p', 'k')).toEqual([{ kind: 'refused', reason: 'unknown_incident' }]);
  });
});
