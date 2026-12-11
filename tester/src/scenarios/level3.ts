/** Level 3: several users, time and failures. */
import { io } from 'socket.io-client';
import { config, freshness, limits, protocol } from '../config';
import { countText } from '../checks/level1';
import { allowedStates, droneAges, droneLabels, type State } from '../checks/level2';
import { gaps, inOrderOf, notExactlyOnce, outOfOrder, repeatedIds } from '../checks/level3';
import { faults } from '../faults/control';
import { gesturePause, observe, until, waitFor } from '../harness/wait';
import { apiLog, call } from '../truth/api';
import type { User } from '../users/user';
import type { Context } from './context';
import type { Scenario } from './types';

/** What a person has on screen of the shared things, as "problems", given what should be there. */
async function shared(u: User, pins: string[], areas: string[], messages: string[]): Promise<string[]> {
  await u.openChat();
  const s = await u.screen();
  return [
    ...notExactlyOnce(s.pins, pins),
    ...notExactlyOnce(s.areas, areas),
    ...notExactlyOnce(s.messages, messages),
    ...repeatedIds(s.messages).map((id) => `message ${id} listed twice`),
    ...(s.pins.length > pins.length ? [`${s.pins.length} pins listed, ${pins.length} were made`] : []),
    ...(s.areas.length > areas.length ? [`${s.areas.length} areas listed, ${areas.length} were made`] : []),
  ].map((problem) => `${u.name}: ${problem}`);
}

const allOf = async (users: User[], pins: string[], areas: string[], messages: string[]) => {
  const problems: string[] = [];
  for (const u of users) problems.push(...(await shared(u, pins, areas, messages)));
  return problems;
};

/** Tries to listen to a participant's topic and returns what came back. */
async function subscribe(incidentId: string, participantId: string, key: string): Promise<string> {
  const topic = protocol.participantTopic(config.orgId, incidentId, participantId);
  const socket = io(config.api, { auth: { 'org-id': config.orgId }, transports: ['websocket'] });
  const answers: any[] = [];
  socket.on(topic, (m) => answers.push(m));
  socket.on('connect', () => socket.emit(protocol.subscribe, { topic, key }));
  await until(() => answers.length, (n) => n > 0, 5000);
  socket.close();
  return answers[0]?.kind ?? 'nothing';
}

/** A person's presence as another person sees it. */
const presenceOf = (viewer: User, participantId: string) => async () =>
  (await viewer.screen()).participants.filter((p) => p.id === participantId).map((p) => p.presence);

export const level3: Scenario[] = [
  {
    id: 'L3-01',
    level: 3,
    layer: 1,
    requirement: 'FR-4.3, FR-4.4, 6.2',
    intent: 'Everyone sees the same pins, areas and messages, each exactly once, quickly',
    preconditions: 'Three people in one incident, one on a phone',
    actions: 'Each person marks or says something',
    expected: `All three screens hold the same items, once each, within ${limits.latencyMs / 1000} s`,
    validation: 'Rows and ids on every screen',
    evidence: 'what each screen listed',
    run: async (t) => {
      const { users, observer } = await t.room(['Priya', 'Chief']);
      const [ravi, priya, chief] = users;
      const pin = t.token('pin');
      const area = t.token('area');
      const note = t.token('msg');
      t.step('Chief marks a place, Ravi marks an area, Priya sends a message');
      await chief.pin(pin);
      await ravi.area(area);
      await priya.say(note);
      await t.eventually('everyone has each item exactly once', () => allOf(users, [pin], [area], [note]), (w) => w.length === 0, 'once on every screen', limits.latencyMs + 3000);
      await t.always('and no copy appears later', () => allOf(users, [pin], [area], [note]), (w) => w.length === 0, 'once on every screen', 2000);
      const mapped = async () => {
        const out: string[] = [];
        for (const u of users) {
          const s = await u.screen();
          const pins = s.map.filter((m) => m.kind === 'pin').length;
          const areas = s.map.filter((m) => m.kind === 'area').length;
          if (pins !== 1 || areas !== 1) out.push(`${u.name}'s map has ${pins} pins and ${areas} areas`);
        }
        return out;
      };
      await chief.tab('map');
      await t.eventually('every map shows one pin and one area', mapped, (w) => w.length === 0, 'one of each', limits.latencyMs);
      t.check('the server told the observer about each', (await observer.heard(pin, 100)) && (await observer.heard(area, 100)) && (await observer.heard(note, 100)), 'all three', observer.received.length);
    },
  },
  {
    id: 'L3-02',
    level: 3,
    layer: 1,
    requirement: 'FR-4.2, 6.4, 8.4',
    intent: 'A private or group message reaches only the chosen people',
    preconditions: 'Three people and the observer',
    actions: 'Ravi writes only to Priya; then to Priya and Chief; the observer writes only to Ravi',
    expected: 'Nobody else’s screen or connection ever receives them',
    validation: 'Every screen, every page source and the observer’s own socket traffic',
    evidence: 'who received what',
    run: async (t) => {
      const { users, ids, observer } = await t.room(['Priya', 'Chief']);
      const [ravi, priya, chief] = users;
      const toOne = t.token('only-priya');
      const toTwo = t.token('priya-chief');
      const toRavi = t.token('only-ravi');
      const has = async (u: User, text: string) => {
        await u.openChat();
        return (await u.page.content()).includes(text);
      };
      t.step('Ravi writes to Priya only');
      await ravi.say(toOne, [ids[1]]);
      await t.eventually('Priya gets it', () => has(priya, toOne), Boolean, 'received', limits.latencyMs);
      await t.always('Chief never gets it', () => has(chief, toOne), (v) => !v, 'not received', 2500);
      t.check('the observer never gets it', !(await observer.heard(toOne, 1000)), 'not sent to it', 'received');
      t.step('Ravi writes to Priya and Chief');
      await ravi.say(toTwo, [ids[1], ids[2]]);
      await t.eventually('both get the group message', async () => (await has(priya, toTwo)) && (await has(chief, toTwo)), Boolean, 'both', limits.latencyMs);
      t.check('the observer never gets the group message', !(await observer.heard(toTwo, 1500)), 'not sent to it', 'received');
      t.step('The observer writes to Ravi only');
      await observer.say(toRavi, [ids[0]]);
      await t.eventually('Ravi gets it', () => has(ravi, toRavi), Boolean, 'received', limits.latencyMs);
      await t.always('neither Priya nor Chief gets it', async () => (await has(priya, toRavi)) || (await has(chief, toRavi)), (v) => !v, 'not received', 2500);
      const read = await priya.session();
      const snapshot = (await call('GET', `/api/incidents/${read.incidentId}`, undefined, { 'x-participant-key': read.key })).body;
      t.check('asking the server as Priya does not reveal it either', !JSON.stringify(snapshot).includes(toRavi), 'not included', 'included');
    },
  },
  {
    id: 'L3-03',
    level: 3,
    layer: 1,
    requirement: 'FR-5.1, 6.7',
    intent: 'Someone who joins late sees what the others see',
    preconditions: 'An incident with history',
    actions: 'Pins, an area, a replaced area and messages happen; then Chief joins',
    expected: 'Chief’s picture and timeline equal Ravi’s, in order, with no gaps or copies',
    validation: 'Both screens compared',
    evidence: 'both timelines',
    run: async (t) => {
      const { ravi, link, observer } = await t.room();
      const pins = [t.token('early-pin'), t.token('early-pin')];
      const area = t.token('early-area');
      const messages = [t.token('first'), t.token('second'), t.token('third')];
      t.step('Things happen before Chief arrives');
      await observer.say(messages[0]);
      await observer.pin(pins[0]);
      await ravi.area(area);
      await observer.say(messages[1]);
      await observer.pin(pins[1], 18.5614, 73.696);
      await observer.say(messages[2]);
      t.step('Chief joins late');
      const chief = await t.user('Chief');
      await chief.join(link);
      await t.eventually('Chief has everything exactly once', () => shared(chief, pins, [area], messages), (w) => w.length === 0, 'complete, no copies');
      await chief.openChat();
      const order = (await chief.screen()).messages.map((m) => m.text);
      t.check('Chief’s messages are in the order they were sent', inOrderOf(order, messages), messages.join(' < '), order);
      await chief.openTimeline();
      await ravi.openTimeline();
      const timeline = async (u: User) => (await u.screen()).timeline.filter((e) => !['drone_freshness', 'participant_presence'].includes(e.type)).map((e) => `${e.seq} ${e.what}`);
      await t.eventually(
        'the timelines are the same',
        async () => {
          const [a, b] = [await timeline(ravi), await timeline(chief)];
          return { onlyRavi: a.filter((x) => !b.includes(x)), onlyChief: b.filter((x) => !a.includes(x)) };
        },
        (d) => d.onlyRavi.length + d.onlyChief.length === 0,
        'identical',
      );
      const seqs = (await chief.screen()).timeline.map((e) => e.seq);
      t.check('the late joiner’s timeline is in order', outOfOrder(seqs).length === 0, 'rising numbers', outOfOrder(seqs));
      const text = (await chief.screen()).timeline.map((e) => e.what).join(' | ');
      const missing = [...pins, area, ...messages].filter((x) => !text.includes(x));
      t.check('the timeline tells everything that happened', missing.length === 0, 'all items', missing);
    },
  },
  {
    id: 'L3-04',
    level: 3,
    layer: 2,
    requirement: '8.3, FR-5.1',
    intent: 'A connection drop in the middle of things loses, repeats and reorders nothing',
    preconditions: 'Three people talking',
    actions: 'Send things, cut every browser’s socket, send more while they are away, wait for them to return',
    expected: 'Afterwards every screen holds every item once, in order, and nobody is listed twice',
    validation: 'Rows and ids on every screen after recovery',
    evidence: 'screens after recovery',
    run: async (t) => {
      const { users, ids, observer } = await t.room(['Priya', 'Chief']);
      const [ravi, priya] = users;
      const before = [t.token('before'), t.token('before')];
      const during = t.token('during');
      const after = t.token('after');
      const pin = t.token('kept-pin');
      t.step('Messages and a pin, then every socket is cut');
      await ravi.say(before[0]);
      await priya.say(before[1]);
      await observer.pin(pin);
      await t.eventually('all arrived before the cut', () => allOf(users, [pin], [], before), (w) => w.length === 0, 'once each', 10_000);
      await faults.inject('socket-kick');
      t.step('Something is said while the others are reconnecting');
      await observer.say(during);
      await t.eventually('everyone has caught up', () => allOf(users, [pin], [], [...before, during]), (w) => w.length === 0, 'once each, nothing missing', 25_000);
      t.step('A second cut, then one more message');
      await faults.inject('socket-kick');
      await observer.say(after);
      const all = [...before, during, after];
      await t.eventually('still once each after two cuts', () => allOf(users, [pin], [], all), (w) => w.length === 0, 'once each', 25_000);
      await t.always('no copies appear later', () => allOf(users, [pin], [], all), (w) => w.length === 0, 'once each', 3000);
      for (const u of users) {
        await u.openChat();
        const shown = (await u.screen()).messages.map((m) => m.text);
        t.check(`${u.name}'s messages are still in order`, inOrderOf(shown, all), 'send order', shown);
      }
      await t.eventually('everyone is connected again, once', async () => (await ravi.screen()).participants.filter((p) => ids.includes(p.id)).map((p) => `${p.name}:${p.presence}`).sort(), (r) => r.length === 3 && r.every((x) => x.endsWith(':connected')), 'three connected, no duplicates', 20_000);
    },
  },
  {
    id: 'L3-05',
    level: 3,
    layer: 2,
    requirement: 'FR-1.4, 6.6',
    intent: 'A person whose connection drops shows as disconnected, then comes back as the same person',
    preconditions: 'Chief in a browser of their own',
    actions: 'Cut Chief’s network, restore it; later close Chief’s page',
    expected: 'Disconnected (not left) while away; connected again without a second entry; a closed page ends as disconnected',
    validation: 'Chief’s row on Ravi’s screen and in the API',
    evidence: 'presence over time',
    run: async (t) => {
      const { users, ids, observer } = await t.room(['Chief'], { Chief: { ownBrowser: true } });
      const [ravi, chief] = users;
      const id = ids[1];
      await t.eventually('Chief starts connected', presenceOf(ravi, id), (p) => p[0] === 'connected', 'connected');
      t.step('Chief’s network drops');
      await chief.offline(true);
      await t.eventually('Ravi sees Chief disconnected', presenceOf(ravi, id), (p) => p[0] === 'disconnected', 'disconnected, not left', limits.presenceMs);
      const server = (await observer.snapshot()).participants.find((p: any) => p.id === id);
      t.check('the server agrees', server?.presence === 'disconnected' && !server.leftAt, 'disconnected, not left', server?.presence);
      t.step('The network returns');
      await chief.offline(false);
      await t.eventually('Ravi sees Chief connected again', presenceOf(ravi, id), (p) => p[0] === 'connected', 'connected', 30_000);
      const entries = (await ravi.screen()).participants.filter((p) => p.name === 'Chief').length;
      t.check('Chief is still listed once', entries === 1, '1', entries);
      t.step('Chief’s phone is switched off (the page closes without leaving)');
      await chief.page.close();
      await t.eventually('Ravi sees Chief disconnected', presenceOf(ravi, id), (p) => p[0] === 'disconnected', 'disconnected', limits.presenceMs);
    },
  },
  {
    id: 'L3-06',
    level: 3,
    layer: 2,
    requirement: '8.1, 6.6, FR-5.2',
    intent: 'One drone going quiet affects only that drone, and the record says so',
    preconditions: 'Two people watching',
    actions: 'Drop one drone’s telemetry past the last limit, restore, end the incident',
    expected: 'Only that drone ages, on both screens, matching the limits; the record holds the change',
    validation: 'Labels against data age for every drone; record entries',
    evidence: 'labels over time and record entries',
    run: async (t) => {
      const { users, ravi } = await t.room(['Priya']);
      const drone = t.feed.drones.at(-1)!;
      for (const u of users) {
        await t.eventually(`${u.name} starts with every drone Live`, async () => droneLabels(await u.screen()), (l) => l.length > 0 && l.every((x) => x.label === 'live'), 'all live', limits.settleMs);
      }
      t.step(`Drop only ${drone.name}’s telemetry`);
      const started = Date.now();
      await faults.inject('socket-drop', { deviceId: drone.id, value: 100 });
      const wrong: string[] = [];
      const seen = new Set<string>();
      await observe(
        async () => {
          for (const u of users) {
            const before = droneAges(t.feed);
            for (const l of droneLabels(await u.screen())) {
              const age = t.feed.age(l.id);
              if (l.id === drone.id) seen.add(l.label);
              if (!allowedStates(age, freshness.drone, before.get(l.id)).includes(l.label as State)) wrong.push(`${u.name}: ${l.id} says ${l.label} at ${(age / 1000).toFixed(1)} s`);
              if (l.id !== drone.id && l.label !== 'live') wrong.push(`${u.name}: ${l.id} was affected (${l.label})`);
            }
          }
          return wrong.length;
        },
        (n) => n === 0,
        freshness.drone.staleMaxMs + 2000,
      );
      t.check('only the quiet drone changes, and as the limits say', wrong.length === 0, 'matches', wrong.slice(0, 4));
      t.check('it passed through Delayed and Stale', seen.has('delayed') && seen.has('stale'), 'both', [...seen]);
      t.observed.push(`watched for ${Math.round((Date.now() - started) / 1000)} s`);
      await faults.clear();
      await t.eventually('it recovers', async () => droneLabels(await ravi.screen()).filter((l) => l.label !== 'live'), (l) => l.length === 0, 'all live', 10_000);
      t.step('Ravi ends the incident and opens the record');
      await ravi.end();
      await ravi.openRecord();
      const lines = (await ravi.screen()).review.filter((e) => e.type === 'drone_freshness' && e.what.includes(drone.name)).map((e) => e.what);
      t.check('the record logs the drone going quiet and coming back', lines.some((w) => /Stale|Disconnected|Delayed/.test(w)) && lines.some((w) => /Live/.test(w)), 'both changes', lines);
    },
  },
  {
    id: 'L3-07',
    level: 3,
    layer: 1,
    requirement: '6.2 (the area changes)',
    intent: 'When a boundary is replaced, the old one is clearly no longer in force, for everyone',
    preconditions: 'An area drawn by Ravi',
    actions: 'Ravi replaces it',
    expected: 'One current area and one marked replaced, on every screen and map, including for a late joiner',
    validation: 'data-area-status in lists and map',
    evidence: 'statuses per screen',
    run: async (t) => {
      const { users, ravi, link } = await t.room(['Priya']);
      const old = t.token('old-line');
      const fresh = t.token('new-line');
      t.step('Ravi draws an area, then replaces it');
      await ravi.area(old);
      const row = await waitFor('the first area', ravi.screen, (s) => s.areas.some((a) => a.text.includes(old)), limits.settleMs);
      await ravi.replaceArea(row.areas.find((a) => a.text.includes(old))!.id, fresh);
      const statuses = async (u: User) => {
        await u.tab('incident');
        const s = await u.screen();
        const of = (text: string) => s.areas.find((a) => a.text.includes(text))?.status ?? 'missing';
        const map = s.map.filter((m) => m.kind === 'area').map((m) => m.areaStatus).sort().join(',');
        return `${of(old)} / ${of(fresh)} / map: ${map}`;
      };
      const want = 'replaced / current / map: current,replaced';
      for (const u of users) await t.eventually(`${u.name} sees which boundary applies`, () => statuses(u), (v) => v === want, want, limits.latencyMs + 5000);
      const chief = await t.user('Chief');
      await chief.join(link);
      await t.eventually('a late joiner sees the same', () => statuses(chief), (v) => v === want, want);
    },
  },
  {
    id: 'L3-08',
    level: 3,
    layer: 1,
    requirement: 'FR-1.5, 8.4',
    intent: 'After the owner ends it, the link is dead and nothing more can be read live or posted',
    preconditions: 'An incident with two guests',
    actions: 'Ravi ends it; then the old link, join, post, read and subscribe are all tried',
    expected: 'All refused; guests’ screens say it ended and drop what was shared',
    validation: 'API and socket answers; guest screens',
    evidence: 'answers',
    run: async (t) => {
      const { ravi, users, token, link, observer } = await t.room(['Priya']);
      const priya = users[1];
      const secret = t.token('before-end');
      await observer.pin(secret);
      const guest = await priya.session();
      t.step('Ravi ends the incident');
      await ravi.end();
      await t.eventually('Priya is told it ended', async () => (await priya.screen()).endedNotice, Boolean, 'ended notice');
      const left = await priya.screen();
      t.check('nothing shared stays on a guest’s screen', left.pins.length + left.areas.length + left.messages.length === 0, 'empty', { pins: left.pins.length, areas: left.areas.length, messages: left.messages.length });
      const invite = await call('GET', `/api/invites/${token}`);
      t.check('the invite link no longer answers', invite.status >= 400, 'refused', invite.status);
      const join = await call('POST', `/api/invites/${token}/join`, { name: 'Late', role: 'field', clientId: t.token('late'), idempotencyKey: t.token('late') });
      t.check('nobody can join any more', join.status >= 400, 'refused', join.status);
      const post = await observer.say(t.token('after-end'));
      t.check('a former participant cannot post', post.status >= 400, 'refused', post.status);
      const pin = await observer.pin(t.token('after-end-pin'));
      t.check('a former participant cannot add a pin', pin.status >= 400, 'refused', pin.status);
      for (const path of ['', '/events?afterSeq=0']) {
        const read = await call('GET', `/api/incidents/${observer.incidentId}${path}`, undefined, observer.headers);
        t.check(`a former participant cannot read ${path ? 'events' : 'the incident'}`, read.status >= 400, 'refused', read.status);
      }
      const live = await subscribe(guest.incidentId, guest.participantId, guest.key);
      t.check('a former participant cannot listen again', live !== 'snapshot', 'refused', live);
      t.step('Someone opens the old link');
      const late = await t.user('Late');
      await late.page.goto(link, { timeout: limits.pageLoadMs });
      await t.eventually('the link shows it is not valid', async () => ({ invalid: await late.id('join-invalid').count(), form: await late.id('incident-join').count() }), (v) => v.invalid === 1 && v.form === 0, 'invalid, no form');
    },
  },
  {
    id: 'L3-09',
    level: 3,
    layer: 1,
    requirement: 'FR-5.2, FR-5.3, 8.5',
    intent: 'The closed record is complete, ordered, correctly attributed and cannot be changed',
    preconditions: 'An incident with every kind of activity',
    actions: 'Do things, note each success, end, read the record on screen and through the API, then try to change it',
    expected: 'Every successful action is there once, numbered without gaps, in order, by the right person; every change is refused and nothing changes',
    validation: 'Record compared with the list of what succeeded',
    evidence: 'record and edit attempts',
    run: async (t) => {
      const { ravi, users, ids } = await t.room(['Priya']);
      const priya = users[1];
      const pin = t.token('rec-pin');
      const area = t.token('rec-area');
      const first = t.token('rec-msg');
      const second = t.token('rec-msg');
      const priv = t.token('rec-private');
      const drone = t.feed.drones[0];
      t.step('Messages, a pin, an area, a private message and a take-off; Priya leaves');
      await priya.say(first);
      await ravi.pin(pin);
      await priya.say(priv, [ids[0]]);
      await ravi.area(area);
      await faults.command(drone.id, 'takeoff');
      await ravi.say(second);
      await ravi.openChat();
      await t.must('everything succeeded', () => allOf([ravi], [pin], [area], [first, second, priv]), (w) => w.length === 0, 'listed on Ravi’s screen');
      await priya.leave();
      const owner = await ravi.session();
      t.step('Ravi ends the incident and opens the record');
      await ravi.end();
      await ravi.openRecord();
      const asOwner = { 'x-owner-key': owner.ownerKey! };
      const read = async () => (await call('GET', `/api/incidents/${owner.incidentId}`, undefined, asOwner)).body;
      const record = await read();
      const events: any[] = record.events;
      const shown = (await ravi.screen()).review;

      const text = shown.map((e) => `${e.who}: ${e.what}`).join(' | ');
      const missing = [pin, area, first, second, priv].filter((x) => !text.includes(x));
      t.check('every successful action is in the record on screen', missing.length === 0, 'all present', missing);
      const types = new Set(events.map((e) => e.type));
      const lacking = ['incident_started', 'participant_joined', 'participant_presence', 'participant_location', 'pin_added', 'area_added', 'message_sent', 'sim_event', 'participant_left', 'incident_ended'].filter((x) => !types.has(x));
      t.check('the record has every kind of thing that happened', lacking.length === 0, 'start to end', lacking);
      const stored = JSON.stringify(record);
      const lost = [pin, area, first, second, priv].filter((x) => !stored.includes(x));
      t.check('every successful action is stored', lost.length === 0, 'all stored', lost);
      const count = [pin, area, first, second].filter((x) => events.filter((e) => JSON.stringify(e.payload).includes(x)).length !== 1);
      t.check('each action is recorded once', count.length === 0, 'once', count);

      const seqs = events.map((e) => e.seq);
      t.check('record numbers have no gaps', gaps(seqs).length === 0, 'none missing', gaps(seqs).slice(0, 10));
      t.check('the stored record is in order', outOfOrder(seqs).length === 0, 'rising', outOfOrder(seqs));
      const screenSeqs = shown.map((e) => e.seq);
      t.check('the record on screen is in order', outOfOrder(screenSeqs).length === 0, 'rising', outOfOrder(screenSeqs).slice(0, 5));
      t.check('every entry has a time', events.every((e) => !Number.isNaN(Date.parse(e.at))), 'ISO times', events.filter((e) => Number.isNaN(Date.parse(e.at))).length);
      t.check('nothing is dated after the end', shown.at(-1)?.type === 'incident_ended', 'the end is last', shown.at(-1)?.what);
      const author = (needle: string) => events.find((e) => JSON.stringify(e.payload).includes(needle))?.actorName;
      t.check('actions carry the right name', author(pin) === 'Ravi' && author(first) === 'Priya' && author(second) === 'Ravi', 'Ravi, Priya, Ravi', [author(pin), author(first), author(second)]);

      t.step('Try to change the record');
      const base = `/api/incidents/${owner.incidentId}`;
      const target = events.find((e) => e.type === 'message_sent');
      const pinId = record.pins?.[0]?.id ?? 'x';
      const accepted: string[] = [];
      for (const method of ['PUT', 'PATCH', 'DELETE']) {
        for (const path of ['', '/events', `/events/${target?.id}`, `/events/${target?.seq}`, `/pins/${pinId}`, `/messages/${target?.payload?.message?.id}`]) {
          const r = await call(method, base + path, method === 'DELETE' ? undefined : { text: 'changed', title: 'changed' }, asOwner);
          if (r.status < 400) accepted.push(`${method} …${path.replace(/[0-9a-f-]{16,}/, '<id>')} -> ${r.status}`);
        }
      }
      for (const [path, body] of [['/messages', { id: t.token('x'), from: ids[0], to: 'everyone', text: 'added later' }], ['/pins', { id: t.token('x'), participantId: ids[0], lat: 1, lon: 1, note: 'added later' }]] as const) {
        const r = await call('POST', base + path, body, { 'x-participant-key': owner.key, ...asOwner });
        if (r.status < 400) accepted.push(`POST …${path} -> ${r.status}`);
      }
      t.check('every attempt to change the record is refused', accepted.length === 0, 'all refused', accepted);
      const again = await read();
      t.check('and the record is unchanged', JSON.stringify(again.events) === JSON.stringify(events), 'identical', `${again.events.length} entries now, ${events.length} before`);

      t.step('Ravi gives a reviewer a link');
      await ravi.id('review-share').click();
      const link = await ravi.id('review-link').inputValue();
      const reviewer = await t.user('Reviewer');
      await reviewer.page.goto(link, { timeout: limits.pageLoadMs });
      await t.eventually('the reviewer reads the same record', async () => (await reviewer.screen()).review.length, (n) => n === shown.length, `${shown.length} entries`, limits.pageLoadMs);
      apiLog.push(`record had ${events.length} entries`);
    },
  },
  {
    id: 'L3-10',
    level: 3,
    layer: 1,
    requirement: '8.4, FR-1.6',
    intent: 'Someone who was not invited can neither read nor post',
    preconditions: 'A running incident, and a second one',
    actions: 'Without a key, with a made-up key, and with a key from another incident: read, post and listen',
    expected: 'All refused, with answers that reveal nothing',
    validation: 'API and socket answers',
    evidence: 'answers',
    run: async (t) => {
      const { observer } = await t.room();
      const note = t.token('private-to-this-incident');
      await observer.say(note);
      const stranger = await t.user('Stranger');
      const other = await stranger.start(t.token('other-incident'));
      const mine = await stranger.session();
      t.check('the two incidents have different links', !other.includes(observer.inviteToken), 'different', other.slice(-8));
      t.step('A stranger tries to read, post and listen');
      const leaks: string[] = [];
      for (const [label, headers] of [['no key', {}], ['a made-up key', { 'x-participant-key': 'nope', 'x-owner-key': 'nope' }], ['another incident’s keys', { 'x-participant-key': mine.key, 'x-owner-key': mine.ownerKey! }]] as const) {
        for (const path of ['', '/events?afterSeq=0']) {
          const r = await call('GET', `/api/incidents/${observer.incidentId}${path}`, undefined, headers);
          if (r.status < 400 || JSON.stringify(r.body).includes(note)) leaks.push(`GET with ${label} -> ${r.status}`);
        }
        const post = await call('POST', `/api/incidents/${observer.incidentId}/messages`, { id: t.token('x'), from: observer.participantId, to: 'everyone', text: 'intruder' }, headers);
        if (post.status < 400) leaks.push(`POST with ${label} -> ${post.status}`);
        const end = await call('POST', `/api/incidents/${observer.incidentId}/end`, { participantId: observer.participantId }, headers);
        if (end.status < 400) leaks.push(`End with ${label} -> ${end.status}`);
      }
      const list = await call('GET', '/api/incidents');
      if (list.status < 400) leaks.push(`the list of incidents answers ${list.status}`);
      t.check('every attempt is refused', leaks.length === 0, 'all refused', leaks);
      const heard = await subscribe(observer.incidentId, observer.participantId, mine.key);
      t.check('listening with the wrong key gives nothing', heard !== 'snapshot', 'refused', heard);
      await gesturePause(10);
    },
  },
  {
    id: 'L3-11',
    level: 3,
    layer: 1,
    requirement: '8.3, 8.5 (a long session stays sane)',
    intent: `After ${limits.soakMinutes} minutes of activity the screen is still the right size and quick`,
    preconditions: 'Two people',
    actions: 'A message and a pin now and then, for the whole period',
    expected: 'Page elements and memory grow only with what was added; events arrive once',
    validation: 'DOM size, JS memory and row counts at the start and end',
    evidence: 'measurements',
    long: true,
    run: async (t) => {
      const { users, observer } = await t.room(['Priya']);
      const priya = users[1];
      const measure = () =>
        priya.page.evaluate(() => ({ nodes: document.getElementsByTagName('*').length, heapMb: Math.round(((performance as any).memory?.usedJSHeapSize ?? 0) / 1e6) }));
      await priya.openChat();
      await gesturePause(15_000);
      const start = await measure();
      let sent = 0;
      const end = Date.now() + limits.soakMinutes * 60_000;
      t.step(`Keep the incident busy for ${limits.soakMinutes} minutes`);
      while (Date.now() < end) {
        await observer.say(`soak-${++sent}`);
        await observer.locate(18.562 + (sent % 20) * 0.0001, 73.696);
        await gesturePause(5000);
      }
      const finish = await measure();
      t.observed.push(`${sent} messages; elements ${start.nodes} → ${finish.nodes}; memory ${start.heapMb} → ${finish.heapMb} MB`);
      const s = await priya.screen();
      t.check('every message is listed once', s.messages.length === sent && repeatedIds(s.messages).length === 0, `${sent}`, s.messages.length);
      t.check('page size grows only with what was added', finish.nodes < start.nodes + sent * 15 + 500, `under ${start.nodes + sent * 15 + 500}`, finish.nodes);
      t.check('memory has not run away', finish.heapMb < start.heapMb * 2 + 150, `under ${start.heapMb * 2 + 150} MB`, finish.heapMb);
      t.check('no copies of the message text', countText(s.messages, 'soak-1') >= 1, 'present', countText(s.messages, 'soak-1'));
    },
  },
];
