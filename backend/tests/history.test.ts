import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PARTICIPANT_KEY_HEADER, topic } from '@cockpit/protocol';
import type { IncidentEvent, IncidentEventsResponse, JoinIncidentResponse } from '@cockpit/protocol';
import { createApp } from '../src/app';
import { IncidentStore } from '../src/incidents/store';
import { DroneWatcher } from '../src/incidents/watcher';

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

afterAll(() => {
  app.io.close();
});

type Person = JoinIncidentResponse & { incidentId: string };
const api = () => request(app.app);
let counter = 0;
const unique = () => `h-${++counter}`;

async function incident(...names: string[]): Promise<Person[]> {
  const created = await api().post('/api/incidents').send({ title: 'Fire', createdByName: names[0] });
  const incidentId = created.body.incident.id as string;
  const people: Person[] = [];
  for (const name of names) {
    const res = await api().post(`/api/incidents/${incidentId}/join`).send({ name, clientId: `tab-${name}`, idempotencyKey: unique() });
    people.push({ ...(res.body as JoinIncidentResponse), incidentId });
  }
  return people;
}

const post = (who: Person, path: string, body: object) =>
  api().post(`/api/incidents/${who.incidentId}/${path}`).set(PARTICIPANT_KEY_HEADER, who.key).send(body);
const say = (who: Person, text: string, to: 'everyone' | string[] = 'everyone') =>
  post(who, 'messages', { id: unique(), from: who.participant.id, to, text });

async function history(who: Person, afterSeq?: number | string, key: string | null = who.key) {
  const req = api().get(`/api/incidents/${who.incidentId}/events${afterSeq === undefined ? '' : `?afterSeq=${afterSeq}`}`);
  if (key) req.set(PARTICIPANT_KEY_HEADER, key);
  return req;
}
const body = async (...args: Parameters<typeof history>) => (await history(...args)).body as IncidentEventsResponse;

describe('GET /:id/events', () => {
  it('returns exactly the events after the given seq, in order', async () => {
    const [asha] = await incident('Asha');
    await say(asha, 'one');
    await say(asha, 'two');
    expect((await body(asha)).events.map((e) => e.seq)).toEqual([1, 2, 3, 4]);
    expect((await body(asha, 2)).events.map((e) => e.seq)).toEqual([3, 4]);
    expect((await body(asha, 4)).events).toEqual([]);
    expect((await body(asha, 4)).lastSeq).toBe(4);
  });

  it('hides private messages from everyone but sender and recipients', async () => {
    const [asha, bo, cy] = await incident('Asha', 'Bo', 'Cy');
    await say(asha, 'PRIVATE', [bo.participant.id]);
    for (const [who, key, sees] of [
      [asha, asha.key, true],
      [bo, bo.key, true],
      [cy, cy.key, false],
      [cy, null, false],
      [cy, 'wrong', false],
    ] as const) {
      const res = await body(who, 0, key);
      expect(JSON.stringify(res).includes('PRIVATE')).toBe(sees);
      expect(res.events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
    }
  });

  it('after the end, lets someone who left still review their own private messages', async () => {
    const [asha, bo, cy] = await incident('Asha', 'Bo', 'Cy');
    await say(asha, 'PRIVATE', [bo.participant.id]);
    await post(bo, 'leave', { participantId: bo.participant.id });
    // While it runs, a key you left with reads only what is public.
    expect(JSON.stringify(await body(bo))).not.toContain('PRIVATE');

    await post(cy, 'end', { participantId: cy.participant.id });
    expect(JSON.stringify(await body(bo))).toContain('PRIVATE');
    expect(JSON.stringify(await body(cy))).not.toContain('PRIVATE');
    expect((await body(cy)).events.at(-1)?.type).toBe('incident_ended');
    expect((await body(cy)).incident.status).toBe('ended');
  });

  it('answers clearly for a bad afterSeq or an incident that is gone', async () => {
    const [asha] = await incident('Asha');
    expect((await history(asha, -1)).status).toBe(400);
    expect((await history(asha, 'abc')).status).toBe(400);
    const gone = await history({ ...asha, incidentId: 'nope' });
    expect(gone.status).toBe(404);
    expect(gone.body.error).toBe('this incident no longer exists');
  });
});

describe('drone freshness in the history', () => {
  const now = 1_000_000;

  it('records each change once, for active incidents only, with the same limits as the browser', () => {
    const seen: IncidentEvent[] = [];
    const store = new IncidentStore({ onEvent: (_id, e) => seen.push(e) });
    const watcher = new DroneWatcher('flytbase');
    const beat = (time: number) => {
      watcher.observe(topic('flytbase', 'drone-7', 'global_position'), { timestamp: time });
      watcher.observe(topic('flytbase', 'drone-7', 'heartbeat'), { device_heartbeat_timestamp: time });
    };
    watcher.observe(topic('flytbase', 'dock-1', 'heartbeat'), { device_heartbeat_timestamp: 0 });
    const incident = store.create({ title: 'Fire', createdByName: 'Asha' });
    const at = (age: number) => {
      store.noteDrones(watcher.readings(now + age));
      return seen.flatMap((e) => (e.type === 'drone_freshness' ? [`${e.payload.droneId}:${e.payload.freshness}`] : []));
    };

    beat(now);
    expect(at(3000)).toEqual([]);
    expect(at(3001)).toEqual(['drone-7:stale']);
    expect(at(5000)).toEqual(['drone-7:stale']);
    expect(at(10_001)).toEqual(['drone-7:stale', 'drone-7:lost']);
    beat(now + 20_000);
    expect(at(20_000)).toEqual(['drone-7:stale', 'drone-7:lost', 'drone-7:live']);
    expect(store.snapshot(incident.id).events.map((e) => e.seq)).toEqual([1, 2, 3, 4]);
  });

  it('records what was actually delivered by the backend', async () => {
    const [asha] = await incident('Asha');
    app.publish({ topic: topic('flytbase', 'drone-9', 'global_position'), payload: { timestamp: Date.now() - 60_000 } });
    await expect
      .poll(async () => (await body(asha)).events.at(-1), { timeout: 3000 })
      .toMatchObject({ type: 'drone_freshness', actorName: 'System', payload: { droneId: 'drone-9', freshness: 'lost' } });
  });
});
