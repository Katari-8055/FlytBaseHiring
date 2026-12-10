import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { io as ioc, type Socket } from 'socket.io-client';
import { PARTICIPANT_KEY_HEADER, participantTopic } from '@cockpit/protocol';
import type { IncidentMessage, IncidentSnapshot, JoinIncidentResponse } from '@cockpit/protocol';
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

type Person = JoinIncidentResponse & { incidentId: string };

const api = () => request(app.app);
let counter = 0;
const unique = () => `id-${++counter}`;

async function incident(...names: string[]): Promise<Person[]> {
  const created = await api().post('/api/incidents').send({ title: 'Fire', createdByName: names[0] });
  const incidentId = created.body.incident.id as string;
  const people: Person[] = [];
  for (const name of names) people.push(await join(incidentId, name));
  return people;
}

async function join(incidentId: string, name: string, clientId = `tab-${name}`): Promise<Person> {
  const res = await api().post(`/api/incidents/${incidentId}/join`).send({ name, clientId, idempotencyKey: unique() });
  return { ...(res.body as JoinIncidentResponse), incidentId };
}

const post = (who: Person, path: string, body: object, key = who.key) =>
  api().post(`/api/incidents/${who.incidentId}/${path}`).set(PARTICIPANT_KEY_HEADER, key).send(body);

const say = (who: Person, body: Record<string, unknown> = {}) =>
  post(who, 'messages', { id: unique(), from: who.participant.id, to: 'everyone', text: 'hello', ...body });

const pin = (who: Person, body: Record<string, unknown> = {}) =>
  post(who, 'pins', { id: unique(), participantId: who.participant.id, lat: 18.5, lon: 73.7, note: 'gas leak', ...body });

const leave = (who: Person) => post(who, 'leave', { participantId: who.participant.id });

async function read(who: Person, key: string | null = who.key): Promise<IncidentSnapshot> {
  const req = api().get(`/api/incidents/${who.incidentId}`);
  if (key) req.set(PARTICIPANT_KEY_HEADER, key);
  return (await req).body;
}

async function listen(who: Person): Promise<IncidentMessage[]> {
  const socket = ioc(baseUrl, { transports: ['websocket'], reconnection: false });
  sockets.push(socket);
  await new Promise<void>((r) => socket.on('connect', () => r()));
  const topic = participantTopic('flytbase', who.incidentId, who.participant.id);
  const received: IncidentMessage[] = [];
  socket.on(topic, (m: IncidentMessage) => received.push(m));
  socket.emit('Subscribe', { topic, key: who.key });
  await expect.poll(() => received.length).toBeGreaterThan(0);
  return received;
}

const events = (received: IncidentMessage[]) => received.flatMap((m) => (m.kind === 'event' ? [m.event] : []));

describe('private messages', () => {
  it('reach only the sender and recipients, live and when read later', async () => {
    const [asha, bo, cy] = await incident('Asha', 'Bo', 'Cy');
    const [forAsha, forBo, forCy] = [await listen(asha), await listen(bo), await listen(cy)];
    await say(asha, { to: [bo.participant.id], text: 'code red, only you' });
    await say(asha, { text: 'to all' });

    for (const received of [forAsha, forBo, forCy]) await expect.poll(() => events(received).length).toBe(2);
    expect(JSON.stringify(forBo)).toContain('code red');
    expect(JSON.stringify(forCy)).not.toContain('code red');
    // Cy's placeholder says nothing about who or what.
    expect(events(forCy)[0]).toMatchObject({ type: 'hidden', actorId: null, actorName: '', payload: {} });

    expect(JSON.stringify(await read(bo))).toContain('code red');
    expect(JSON.stringify(await read(cy))).not.toContain('code red');
    expect(JSON.stringify(await read(cy, null))).not.toContain('code red');
    expect(JSON.stringify(await read(cy, 'wrong'))).not.toContain('code red');
    // A fresh subscription (reconnect) is filtered too.
    expect(JSON.stringify(await listen(cy))).not.toContain('code red');
  });

  it('keeps seq gap-free for everyone', async () => {
    const [asha, bo, cy] = await incident('Asha', 'Bo', 'Cy');
    const forCy = await listen(cy);
    await say(asha, { to: [bo.participant.id] });
    await pin(bo);
    await say(bo, { to: [asha.participant.id] });
    await say(cy);
    await expect.poll(() => events(forCy).map((e) => e.seq)).toEqual([5, 6, 7, 8]);
    for (const who of [asha, bo, cy]) {
      expect((await read(who)).events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    }
  });

  it('stay readable by a recipient who leaves and returns from the same tab', async () => {
    const [asha, bo] = await incident('Asha', 'Bo');
    await leave(bo);
    // Sent to someone who has just left.
    expect((await say(asha, { to: [bo.participant.id], text: 'where are you' })).status).toBe(200);

    const back = await join(asha.incidentId, 'Bo');
    expect(back.participant.id).toBe(bo.participant.id);
    expect(back.key).not.toBe(bo.key);
    expect((await read(back)).messages.map((m) => m.text)).toEqual(['where are you']);
    expect((await read(back)).participants).toHaveLength(2);
    expect((await read(bo, bo.key)).messages).toEqual([]);
  });

  it('are not handed to someone else who reuses the tab under another name', async () => {
    const [asha, bo] = await incident('Asha', 'Bo');
    await say(asha, { to: [bo.participant.id], text: 'for Bo only' });
    await leave(bo);
    const other = await join(asha.incidentId, 'Dee', 'tab-Bo');
    expect(other.participant.id).not.toBe(bo.participant.id);
    expect((await read(other)).messages).toEqual([]);
  });

  it('are delivered even if the sender leaves right after', async () => {
    const [asha, bo] = await incident('Asha', 'Bo');
    await say(asha, { to: [bo.participant.id], text: 'bye' });
    await leave(asha);
    expect((await read(bo)).messages).toMatchObject([{ text: 'bye', fromName: 'Asha' }]);
    expect((await say(asha)).status).toBe(401);
  });
});

describe('pins and messages', () => {
  it('counts a retried pin or message once', async () => {
    const [asha, bo] = await incident('Asha', 'Bo');
    const forBo = await listen(bo);
    const first = await pin(asha, { id: 'pin-1', category: 'hazard', droneId: 'drone-2' });
    const again = await pin(asha, { id: 'pin-1', note: 'edited' });
    expect(again.status).toBe(200);
    expect(again.body.pin).toEqual(first.body.pin);
    await say(asha, { id: 'msg-1' });
    await say(asha, { id: 'msg-1' });

    const snap = await read(bo);
    expect(snap.pins).toHaveLength(1);
    expect(snap.pins[0]).toMatchObject({ createdByName: 'Asha', category: 'hazard', droneId: 'drone-2' });
    expect(snap.messages).toHaveLength(1);
    await expect.poll(() => events(forBo).map((e) => e.type)).toEqual(['pin_added', 'message_sent']);
  });

  it('refuses another person reusing an id', async () => {
    const [asha, bo] = await incident('Asha', 'Bo');
    await pin(asha, { id: 'shared' });
    await say(asha, { id: 'shared-m', to: [asha.participant.id, bo.participant.id], text: 'secret' });
    expect((await pin(bo, { id: 'shared' })).status).toBe(409);
    expect((await say(bo, { id: 'shared-m' })).status).toBe(409);
  });

  it('keeps the drone tag', async () => {
    const [asha] = await incident('Asha');
    await say(asha, { droneId: 'drone-3' });
    await say(asha, { droneId: '' });
    expect((await read(asha)).messages.map((m) => m.droneId)).toEqual(['drone-3', null]);
  });

  it('rejects bad input and wrong keys without creating anything', async () => {
    const [asha, bo] = await incident('Asha', 'Bo');
    const bad = [
      await say(asha, { text: '   ' }),
      await say(asha, { text: 'x'.repeat(501) }),
      await say(asha, { to: [] }),
      await say(asha, { to: ['nobody'] }),
      await say(asha, { to: [asha.participant.id] }),
      await say(asha, { to: 'all' }),
      await pin(asha, { note: '' }),
      await pin(asha, { note: 'x'.repeat(81) }),
      await pin(asha, { lat: 91 }),
      await pin(asha, { lon: '73' }),
      await pin(asha, { category: 'party' }),
    ];
    expect(bad.map((r) => r.status)).toEqual(bad.map(() => 400));
    // Speaking as someone else needs their key.
    expect((await post(bo, 'messages', { id: unique(), from: asha.participant.id, to: 'everyone', text: 'x' })).status).toBe(401);
    expect((await say(asha, { text: 'x'.repeat(500) })).status).toBe(200);
    const snap = await read(asha);
    expect(snap.messages).toHaveLength(1);
    expect(snap.pins).toEqual([]);
  });

  it('rejects pins and messages once the incident has ended', async () => {
    const [asha] = await incident('Asha');
    await post(asha, 'end', { participantId: asha.participant.id });
    expect((await pin(asha)).status).toBe(409);
    expect((await say(asha)).status).toBe(409);
  });
});
