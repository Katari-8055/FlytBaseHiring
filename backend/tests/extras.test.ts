import { describe, expect, it } from 'vitest';
import { IncidentError, IncidentStore } from '../src/incidents/store.js';
import { DroneWatcher } from '../src/incidents/watcher.js';

function room() {
  const store = new IncidentStore();
  const { incident, inviteToken } = store.create({ title: 't', createdByName: 'o', idempotencyKey: 'k' });
  const join = (name: string, role: 'field' | 'drone_operator' = 'field') => {
    const res = store.join(inviteToken, { name, role, clientId: name, idempotencyKey: name });
    return { id: res.participant.id, key: res.key };
  };
  return { store, id: incident.id, asha: join('asha'), bo: join('bo'), eve: join('eve'), pilot: join('pilot', 'drone_operator') };
}

const status = (fn: () => unknown) => {
  try {
    fn();
    return 200;
  } catch (e) {
    return (e as IncidentError).status;
  }
};

describe('did it land', () => {
  it('only a recipient can confirm, an acknowledgement is recorded once and hidden from others', () => {
    const { store, id, asha, bo, eve } = room();
    store.sendMessage(id, { id: 'm1', from: asha.id, to: [bo.id], text: 'out now', urgent: true }, asha.key);
    const ack = (who: { id: string; key: string }) => store.receipt(id, 'm1', { participantId: who.id, kind: 'acknowledged' }, who.key);
    expect(status(() => ack(eve))).toBe(404);
    expect(status(() => ack(asha))).toBe(404);
    ack(bo);
    expect(ack(bo)).toMatchObject({ deliveredTo: [bo.id], acknowledgedBy: [bo.id] });
    const types = (viewer: string) => store.snapshot(id, viewer).events.map((e) => e.type);
    expect(types(asha.id).filter((t) => t === 'message_acknowledged')).toHaveLength(1);
    expect(types(eve.id)).not.toContain('message_acknowledged');
    const sent = store.snapshot(id, asha.id).events.find((e) => e.type === 'message_sent');
    expect(sent?.type === 'message_sent' && sent.payload.message.deliveredTo).toEqual([]);
  });
});

describe('requests to the drone team', () => {
  it('need a place or a drone, and only the drone team or owner may answer', () => {
    const { store, id, asha, pilot } = room();
    const ask = (body: object) => store.addRequest(id, { id: 'r1', participantId: asha.id, text: 'look', ...body }, asha.key);
    expect(status(() => ask({}))).toBe(400);
    expect(ask({ droneId: 'drone-1' }).status).toBe('open');
    expect(ask({ droneId: 'drone-1' }).id).toBe('r1');
    const answer = (who: { id: string; key: string }, s: 'accepted' | 'done' | 'declined') =>
      store.updateRequest(id, 'r1', { participantId: who.id, status: s }, who.key);
    expect(status(() => answer(asha, 'done'))).toBe(403);
    expect(answer(pilot, 'accepted').handledByName).toBe('pilot');
    expect(answer(pilot, 'done').status).toBe('done');
    expect(status(() => answer(pilot, 'declined'))).toBe(409);
    expect(store.snapshot(id, asha.id).events.filter((e) => e.type.startsWith('request_'))).toHaveLength(3);
  });
});

describe('photos', () => {
  it('accepts a small picture and refuses anything else', () => {
    const { store, id, asha } = room();
    const pin = (n: string, photo: string) =>
      store.addPin(id, { id: n, participantId: asha.id, lat: 1, lon: 2, note: 'x', photo }, asha.key);
    expect(pin('a', 'data:image/png;base64,iVBORw0KGgo=').photo).toContain('data:image/png');
    expect(status(() => pin('b', 'https://example.com/x.png'))).toBe(400);
    expect(status(() => pin('c', 'data:image/svg+xml;base64,PHN2Zz4='))).toBe(400);
    expect(status(() => pin('d', `data:image/png;base64,${'A'.repeat(300_000)}`))).toBe(400);
  });
});

describe('configured warnings', () => {
  it('are recorded each time a limit is newly crossed', () => {
    const codes: string[] = [];
    const watcher = new DroneWatcher('flytbase', (a) => a.type === 'drone_alert' && codes.push(a.payload.code));
    for (const percent of [80, 25, 24, 80, 25]) watcher.observe('flytbase/drone-1/telemetry/battery', { percent });
    expect(codes).toEqual(['BATTERY_LOW', 'BATTERY_LOW']);
  });
});
