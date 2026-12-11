import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FRESHNESS_CONFIG, freshnessFromAge, participantTopic } from '@cockpit/protocol';
import { DroneWatcher } from '../src/incidents/watcher';
import { IncidentStore } from '../src/incidents/store';
import { harness, type Harness } from './helpers';

let h: Harness;
beforeAll(async () => (h = await harness()));
afterAll(() => h.close());
afterEach(() => void 0);

describe('socket access and per-person delivery', () => {
  it('needs the right key to open a participant topic', async () => {
    const inc = await h.start();
    const a = await h.join(inc, 'A');
    const b = await h.join(inc, 'B');
    expect((await h.listen(a, 'wrong')).received[0]).toEqual({ kind: 'refused', reason: 'bad_key' });
    expect((await h.listen(a, b.key)).received[0]).toEqual({ kind: 'refused', reason: 'bad_key' });
    expect((await h.listen(a)).received[0].kind).toBe('snapshot');
  });

  it('private and group messages reach only those addressed; others get a hidden placeholder', async () => {
    const inc = await h.start();
    const [a, b, c, d] = [await h.join(inc, 'A'), await h.join(inc, 'B'), await h.join(inc, 'C'), await h.join(inc, 'D')];
    const heard = { b: await h.listen(b), c: await h.listen(c), d: await h.listen(d) };
    await h.post(a, 'messages', { id: 'm1', to: [b.participant.id], text: 'secret-one' });
    await h.post(a, 'messages', { id: 'm2', to: [b.participant.id, c.participant.id], text: 'group-two' });
    await expect.poll(() => heard.d.events().filter((e) => e.type === 'hidden').length).toBe(2);
    expect(JSON.stringify(heard.d.received)).not.toMatch(/secret-one|group-two/);
    expect(JSON.stringify(heard.c.received)).not.toContain('secret-one');
    expect(JSON.stringify(heard.c.received)).toContain('group-two');
    expect(JSON.stringify(heard.b.received)).toContain('secret-one');
    for (const who of [c, d]) {
      expect(JSON.stringify((await h.read(who)).body)).not.toContain('secret-one');
    }
    expect(JSON.stringify((await h.read(d, '/events?afterSeq=0')).body)).not.toContain('group-two');
  });

  it('numbers events without gaps and repeats nothing for a retried id', async () => {
    const inc = await h.start();
    const a = await h.join(inc, 'A');
    await h.post(a, 'pins', { id: 'p1', lat: 1, lon: 1, note: 'one' });
    await h.post(a, 'pins', { id: 'p1', lat: 1, lon: 1, note: 'one' });
    await h.post(a, 'messages', { id: 'm1', to: 'everyone', text: 'hi' });
    await h.post(a, 'messages', { id: 'm1', to: 'everyone', text: 'hi' });
    const events = await h.history(inc, a);
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
    expect(events.filter((e) => e.type === 'pin_added')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'message_sent')).toHaveLength(1);
    for (const e of events) expect(e).toEqual(expect.objectContaining({ id: expect.any(String), actorName: expect.any(String), at: expect.any(String) }));
  });

  it('shows a dropped socket as disconnected, not left, and recovery adds no second person', async () => {
    const inc = await h.start();
    const a = await h.join(inc, 'A');
    const b = await h.join(inc, 'B');
    await h.listen(a);
    const gone = await h.listen(b);
    const presence = async () => (await h.read(a)).body.participants.map((p: { presence: string }) => p.presence);
    await expect.poll(presence).toEqual(['connected', 'connected']);
    gone.socket.close();
    await expect.poll(presence, { timeout: 6000 }).toEqual(['connected', 'disconnected']);
    expect((await h.read(a)).body.participants[1].leftAt).toBeNull();
    await h.listen(b);
    await expect.poll(presence).toEqual(['connected', 'connected']);
    const types = (await h.history(inc, a)).map((e) => e.type);
    expect(types.filter((t) => t === 'participant_joined')).toHaveLength(2);
    expect(types.filter((t) => t === 'participant_presence').length).toBeGreaterThanOrEqual(4);
  }, 15000);
});

describe('areas, locations and context', () => {
  it('replacing an area makes a new version and marks the old one replaced', async () => {
    const inc = await h.start();
    const a = await h.join(inc, 'A');
    const circle = { shape: 'circle', center: { lat: 1, lon: 1 }, radiusM: 50, label: 'No-go' };
    await h.post(a, 'areas', { id: 'z1', ...circle });
    await h.post(a, 'areas', { id: 'z2', ...circle, radiusM: 90, replacesId: 'z1' });
    const areas = (await h.read(a)).body.areas;
    expect(areas.map((z: { status: string; version: number }) => [z.status, z.version])).toEqual([
      ['replaced', 1],
      ['current', 2],
    ]);
    expect((await h.post(a, 'areas', { id: 'z3', ...circle, replacesId: 'z1' })).status).toBe(409);
    expect((await h.post(a, 'areas', { id: 'z4', shape: 'polygon', points: [{ lat: 1, lon: 1 }], label: 'x' })).status).toBe(400);
  });

  it('keeps who, when, where and which drone with what is shared, and records location changes', async () => {
    const inc = await h.start();
    const a = await h.join(inc, 'A');
    await h.post(a, 'incident-location', { lat: 10, lon: 20 });
    await h.post(a, 'location', { lat: 10.001, lon: 20 });
    await h.post(a, 'location', { lat: 10.001, lon: 20 });
    const pin = (await h.post(a, 'pins', { id: 'ctx', lat: 10, lon: 20, note: 'tank', droneId: 'drone-2' })).body.pin;
    expect(pin.context.incidentLocation).toEqual({ lat: 10, lon: 20 });
    expect(pin.context.authorLocation).toEqual({ lat: 10.001, lon: 20 });
    expect(pin.createdByName).toBe('A');
    expect(pin.droneId).toBe('drone-2');
    const types = (await h.history(inc, a)).map((e) => e.type);
    expect(types).toContain('incident_location');
    expect(types.filter((t) => t === 'participant_location')).toHaveLength(1); // standing still is not repeated
  });

  it('sends location updates to members without adding to the record', async () => {
    const inc = await h.start();
    const a = await h.join(inc, 'A');
    const b = await h.join(inc, 'B');
    const heard = await h.listen(b);
    await h.post(a, 'location', { lat: 1, lon: 1 });
    await h.post(a, 'location', { lat: 1, lon: 1 });
    await expect.poll(() => heard.received.some((m) => m.kind === 'location')).toBe(true);
  });

  it('records simulator events from the control API', async () => {
    const inc = await h.start();
    const a = await h.join(inc, 'A');
    await h.api().post('/api/control/fault').send({ kind: 'socket-drop', deviceId: 'drone-1', value: 100, seconds: 1 });
    const events = await h.history(inc, a);
    expect(events.some((e) => e.type === 'sim_event' && e.payload.what === 'fault socket-drop injected' && e.payload.droneId === 'drone-1')).toBe(true);
  });

  it('topic names use the participant', () => {
    expect(participantTopic('o', 'i', 'p')).toBe('o/incident/i/participant/p');
  });
});

describe('freshness', () => {
  const limits = FRESHNESS_CONFIG.drone;

  it('changes exactly at the configured limits', () => {
    expect(freshnessFromAge(null, limits)).toBe('unavailable');
    expect(freshnessFromAge(0, limits)).toBe('live');
    expect(freshnessFromAge(limits.liveMaxMs, limits)).toBe('live');
    expect(freshnessFromAge(limits.liveMaxMs + 1, limits)).toBe('delayed');
    expect(freshnessFromAge(limits.delayedMaxMs + 1, limits)).toBe('stale');
    expect(freshnessFromAge(limits.staleMaxMs, limits)).toBe('stale');
    expect(freshnessFromAge(limits.staleMaxMs + 1, limits)).toBe('disconnected');
    expect(freshnessFromAge(0, limits, false)).toBe('disconnected');
  });

  it('records each change of one drone, and flight changes and warnings, with a fake clock', () => {
    let now = 1_000_000;
    const events: string[] = [];
    const store = new IncidentStore({ now: () => new Date(now), onEvent: (_i, e) => events.push(e.type === 'drone_freshness' ? e.payload.freshness : e.type) });
    store.create({ title: 't', createdByName: 'n', idempotencyKey: 'k' });
    const watcher = new DroneWatcher('flytbase', (a) => store.noteSystem(a));
    watcher.observe('flytbase/drone-1/telemetry/global_position', { timestamp: now, position: { latitude: 1, longitude: 2 } });
    watcher.observe('flytbase/drone-1/telemetry/flight_status', { flight_status: 'standby' });
    watcher.observe('flytbase/drone-1/telemetry/flight_status', { flight_status: 'taking_off' });
    watcher.observe('flytbase/drone-1/telemetry/alerts', { level: 'warning', code: 'LOW_BATTERY', message: 'low' });
    for (const step of [1000, limits.liveMaxMs + 1, limits.delayedMaxMs + 1, limits.staleMaxMs + 1]) {
      now = 1_000_000 + step;
      store.noteDrones(watcher.readings(now));
    }
    watcher.remove('drone-1');
    store.noteDrones(watcher.readings(now));
    expect(events).toEqual(['incident_started', 'drone_flight', 'drone_alert', 'delayed', 'stale', 'disconnected', 'unavailable']);
    expect(watcher.positionOf('drone-1')).toEqual({ lat: 1, lon: 2 });
  });

  it('takes one last look at the drones when the incident ends', () => {
    let state: 'stale' | 'live' = 'stale';
    const events: string[] = [];
    const store = new IncidentStore({
      droneReadings: () => [{ droneId: 'drone-1', freshness: state, lastDataAt: '2026-01-01T00:00:00.000Z' }],
      onEvent: (_i, e) => events.push(e.type === 'drone_freshness' ? e.payload.freshness : e.type),
    });
    const { incident, ownerKey } = store.create({ title: 't', createdByName: 'n', idempotencyKey: 'k' });
    store.noteDrones([{ droneId: 'drone-1', freshness: state, lastDataAt: '2026-01-01T00:00:00.000Z' }]);
    state = 'live';
    store.end(incident.id, { ownerKey });
    expect(events).toEqual(['incident_started', 'stale', 'live', 'incident_ended']);
  });
});
