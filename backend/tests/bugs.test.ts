import { afterEach, describe, expect, it } from 'vitest';
import { io as ioc } from 'socket.io-client';
import { CLIENT_EVENTS, PARTICIPANT_KEY_HEADER, participantTopic } from '@cockpit/protocol';
import type { IncidentMessage } from '@cockpit/protocol';
import { createApp } from '../src/app.js';
import { IncidentStore } from '../src/incidents/store.js';

const joinTwice = () => {
  const store = new IncidentStore();
  const { id } = store.create({ title: 'Fire', createdByName: 'Asha' });
  const body = { name: 'Bo', clientId: 'tab-1', idempotencyKey: 'try-1' };
  store.join(id, body);
  store.join(id, body);
  return store.snapshot(id).participants.length;
};

describe('switchable bugs (backend)', () => {
  afterEach(() => delete process.env.BUGS);

  it('double_join off: the repeated request adds nobody', () => {
    expect(joinTwice()).toBe(1);
  });

  it('double_join on: the repeated request adds the same person again', () => {
    process.env.BUGS = 'early_success, double_join';
    expect(joinTwice()).toBe(2);
  });
});

const pinBy = (participantId: string, id: string) => ({ id, participantId, lat: 1, lon: 2, note: 'gate' });

function endedIncident() {
  const store = new IncidentStore();
  const { id } = store.create({ title: 'Fire', createdByName: 'Asha' });
  const { participant, key } = store.join(id, { name: 'Asha', clientId: 'tab-1', idempotencyKey: 'try-1' });
  store.addPin(id, pinBy(participant.id, 'pin-1'), key);
  store.end(id, participant.id, key);
  const record = () => store.eventsAfter(id, 0, null).events;
  const lateAction = () => store.addPin(id, pinBy(participant.id, 'pin-2'), key);
  return { record, lateAction };
}

describe('switchable bugs (record of an ended incident)', () => {
  afterEach(() => delete process.env.BUGS);

  it('off: late pins are refused and the record holds the pin', () => {
    const { record, lateAction } = endedIncident();
    expect(lateAction).toThrow('this incident has ended');
    expect(record().map((e) => e.type)).toContain('pin_added');
  });

  it('ended_mutation on: a pin is accepted after the end', () => {
    process.env.BUGS = 'ended_mutation';
    const { record, lateAction } = endedIncident();
    lateAction();
    expect(record().at(-1)?.type).toBe('pin_added');
  });

  it('history_missing on: the pin is gone from the record, with no gap in seq', () => {
    process.env.BUGS = 'history_missing';
    const { record } = endedIncident();
    expect(record().map((e) => e.type)).not.toContain('pin_added');
    expect(record().map((e) => e.seq)).toEqual([1, 2, 3, 4]);
  });
});

describe('switchable bugs (private messages)', () => {
  afterEach(() => delete process.env.BUGS);

  /** What a third person receives live when Asha writes only to Bo. */
  async function thirdPersonReceives(): Promise<string> {
    const nowhere = 'http://127.0.0.1:1';
    const app = createApp({
      simSharedSecret: 's',
      simUrl: nowhere,
      corsOrigin: ['*'],
      orgId: 'flytbase',
      videoApiUrl: nowhere,
      videoRtspInternal: 'rtsp://localhost:8554',
      videoWhepPublicUrl: nowhere,
      videoSampleFiles: [],
    });
    await new Promise<void>((r) => app.httpServer.listen(0, r));
    const url = `http://127.0.0.1:${(app.httpServer.address() as { port: number }).port}`;
    const post = async (path: string, body: object, key = '') => {
      const headers = { 'content-type': 'application/json', [PARTICIPANT_KEY_HEADER]: key };
      return (await fetch(`${url}/api/incidents${path}`, { method: 'POST', headers, body: JSON.stringify(body) })).json();
    };
    const { incident } = await post('', { title: 'Fire', createdByName: 'Asha' });
    const join = (name: string) => post(`/${incident.id}/join`, { name, clientId: name, idempotencyKey: name });
    const [asha, bo, cy] = [await join('Asha'), await join('Bo'), await join('Cy')];

    const socket = ioc(url, { transports: ['websocket'] });
    const topic = participantTopic('flytbase', incident.id, cy.participant.id);
    const got: IncidentMessage[] = [];
    await new Promise<void>((ready) => {
      socket.on(topic, (m: IncidentMessage) => {
        got.push(m);
        ready();
      });
      socket.emit(CLIENT_EVENTS.SUBSCRIBE, { topic, key: cy.key });
    });
    await post(`/${incident.id}/messages`, { id: 'm1', from: asha.participant.id, to: [bo.participant.id], text: 'SECRET' }, asha.key);
    await new Promise((r) => setTimeout(r, 150));
    socket.close();
    app.io.close();
    app.httpServer.close();
    return JSON.stringify(got);
  }

  it('dm_leak off: nothing of it reaches the third person', async () => {
    expect(await thirdPersonReceives()).not.toContain('SECRET');
  });

  it('dm_leak on: the third person receives it', async () => {
    process.env.BUGS = 'dm_leak';
    expect(await thirdPersonReceives()).toContain('SECRET');
  });
});
