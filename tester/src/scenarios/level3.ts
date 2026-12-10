import { io } from 'socket.io-client';
import { countNamed, countText, shownAsDone } from '../checks/level1';
import { freshnessBreaks } from '../checks/level2';
import { inOrderOf, notExactlyOnce, outOfOrder, repeatedIds } from '../checks/level3';
import { config, limits, protocol } from '../config';
import { faults } from '../faults/control';
import { observe, until, waitFor } from '../harness/wait';
import { readFrame } from '../screen/video';
import { call } from '../truth/api';
import type { User } from '../users/user';
import type { Context } from './context';
import type { Scenario } from './types';

const PEOPLE = ['Ravi', 'Priya', 'Chief'];

/** Every user lists every token exactly once, in time, and it stays that way. */
async function everyoneHas(t: Context, users: User[], tokens: { pins: string[]; messages: string[] }, when: string): Promise<void> {
  for (const user of users) {
    const wrong = async () => {
      const s = await user.screen();
      const mapPins = s.map.filter((m) => m.kind === 'pin').length;
      return [
        ...notExactlyOnce(s.pins, tokens.pins),
        ...notExactlyOnce(s.messages, tokens.messages),
        ...repeatedIds(s.messages).map((id) => `message id ${id} listed twice`),
        ...(s.pins.length === tokens.pins.length ? [] : [`${s.pins.length} pin rows for ${tokens.pins.length} pins`]),
        ...(mapPins === tokens.pins.length ? [] : [`${mapPins} pin markers for ${tokens.pins.length} pins`]),
      ];
    };
    const name = `${when}: ${user.name} has each pin and message exactly once`;
    if (await t.eventually(name, wrong, (w) => w.length === 0, 'each once', limits.latencyMs + 3000)) {
      await t.always(`${when}: ${user.name} gets no second copy`, wrong, (w) => w.length === 0, 'each once');
    }
  }
}

const connections = (users: User[]) => Promise.all(users.map(async (u) => (await u.screen()).connection));

const onPage = async (user: User, token: string) => (await user.page.content()).includes(token);

const ended = (t: Context, user: User) => t.must('the incident shows as ended', async () => (await user.screen()).status, (s) => s === 'ended', 'ended');

const refused = (status: number) => status >= 400 && status < 500;

export const level3: Scenario[] = [
  {
    id: 'L3-01', level: 3, layer: 1,
    intent: 'Everyone sees the same pins and messages, each once, quickly',
    preconditions: 'Three people inside', actions: 'Each adds something',
    expected: `Identical counts, each exactly once, within ${limits.latencyMs / 1000} s`,
    validation: 'Three screens against what was done', evidence: 'Counts per screen',
    async run(t) {
      const { users } = await t.room(...PEOPLE);
      const [ravi, priya, chief] = users;
      await Promise.all(users.map((u) => u.mapReady()));
      const pins = [t.token('pin'), t.token('pin')];
      const messages = [t.token('msg'), t.token('msg')];
      t.step('Ravi pins, Priya writes, Chief pins, Ravi writes');
      await ravi.pin(pins[0]);
      await t.eventually('the first pin reaches Chief in time', async () => countText((await chief.screen()).pins, pins[0]), (n) => n >= 1, 'at least 1', limits.latencyMs);
      await priya.say(messages[0]);
      await chief.pin(pins[1]);
      await ravi.say(messages[1]);
      await everyoneHas(t, users, { pins, messages }, 'after four actions');
    },
  },
  {
    id: 'L3-02', level: 3, layer: 1,
    intent: 'A private message reaches only the people it was written to',
    preconditions: 'Three people inside', actions: 'Ravi writes privately to Priya, then to Chief',
    expected: 'Sender and chosen person have it once; nobody else has it anywhere, live or later',
    validation: 'Every other screen, socket and history', evidence: 'Where the text was found',
    async run(t) {
      const { observer, users, ids } = await t.room(...PEOPLE);
      const [ravi, priya, chief] = users;
      const secrets: string[] = [];
      for (const [to, toId, other] of [[priya, ids[1], chief], [chief, ids[2], priya]] as const) {
        const secret = t.token('secret');
        secrets.push(secret);
        t.step(`Ravi writes privately to ${to.name}`);
        await ravi.say(secret, [toId]);
        await t.eventually(`${to.name} receives the private message once`, async () => countText((await to.screen()).messages, secret), (n) => n === 1, '1', limits.latencyMs);
        await t.eventually('Ravi sees his own private message once', async () => countText((await ravi.screen()).messages, secret), (n) => n === 1, '1');
        await t.always(`${other.name}, not addressed, sees nothing of it`, () => onPage(other, secret), (found) => !found, 'absent');
        t.check('an unaddressed participant’s socket receives nothing of it', !JSON.stringify(observer.received).includes(secret), 'absent', 'observer socket');
        t.check('history without a key does not contain it', !JSON.stringify(await observer.history()).includes(secret), 'absent', 'GET events');
        t.check('an unaddressed participant’s history does not contain it', !JSON.stringify(await observer.history(observer.key)).includes(secret), 'absent', 'GET events with key');
      }
      t.step('Chief refreshes, then the incident ends and Priya reviews');
      await chief.page.reload();
      await chief.inside();
      t.check('after a refresh Chief still has nothing meant for Priya', !(await onPage(chief, secrets[0])), 'absent', 'page');
      await ravi.end();
      await ended(t, priya);
      await priya.openReview();
      t.check('Priya’s review has nothing meant for Chief', !(await onPage(priya, secrets[1])), 'absent', 'review');
    },
  },
  {
    id: 'L3-03', level: 3, layer: 1,
    intent: 'Someone who joins late sees the same history as everyone else',
    preconditions: 'Two people inside', actions: 'Activity, then a third joins during a pin',
    expected: 'Same people, pins and messages, no gaps, no repeats',
    validation: 'Late screen against an early screen', evidence: 'Both lists',
    async run(t) {
      const { observer, users: [ravi, priya] } = await t.room('Ravi', 'Priya');
      await ravi.mapReady();
      const pins = [t.token('pin'), t.token('pin')];
      const messages = [t.token('msg'), t.token('msg')];
      t.step('Ravi and Priya are active');
      await ravi.pin(pins[0]);
      await priya.say(messages[0]);
      await ravi.say(messages[1]);
      await ravi.startPin(pins[1]);
      const chief = await t.user('Chief');
      t.step('Chief joins while Ravi saves a pin');
      await Promise.all([ravi.id('pin-save').click(), chief.join(observer.incidentId)]);
      await chief.mapReady();
      await everyoneHas(t, [chief, priya], { pins, messages }, 'late join');
      const picture = async (u: User) => {
        const s = await u.screen();
        return { people: s.participants.map((p) => p.name).sort(), pins: s.pins.map((p) => p.id).sort(), messages: s.messages.map((m) => m.id) };
      };
      await t.eventually('the late joiner and an early one hold the same history', async () => [await picture(chief), await picture(priya)], ([a, b]) => JSON.stringify(a) === JSON.stringify(b), 'identical');
    },
  },
  {
    id: 'L3-04', level: 3, layer: 2,
    intent: 'A short loss of connection loses, doubles and reorders nothing',
    preconditions: 'Three people inside', actions: 'Sockets refused for 6 s while activity goes on, then two more kicks',
    expected: 'Reconnecting shown; afterwards each item once, in server order',
    validation: 'Three screens against what was done and the server’s order', evidence: 'Lists before and after',
    async run(t) {
      const { observer, users } = await t.room(...PEOPLE);
      const [ravi, priya] = users;
      await Promise.all(users.map((u) => u.mapReady()));
      const pins = [t.token('pin'), t.token('pin')];
      const messages = [t.token('msg')];
      t.step('Some activity while connected');
      await ravi.pin(pins[0]);
      await priya.say(messages[0]);
      await everyoneHas(t, users, { pins: [pins[0]], messages }, 'before the drop');
      const allUp = (c: (string | null)[]) => c.every((x) => x === 'connected');
      t.step('The live connection drops for 6 s; Ravi and Priya carry on');
      await faults.inject('socket-refuse', { seconds: 6 });
      await faults.inject('socket-kick');
      const cutAt = Date.now();
      await t.eventually('the screens say they are not connected', () => connections(users), (c) => c.every((x) => x !== 'connected'), 'not connected', 5000);
      const shownAfter = Date.now() - cutAt;
      messages.push(t.token('msg'));
      await ravi.say(messages[1]);
      await ravi.pin(pins[1]);
      messages.push(t.token('msg'));
      await priya.say(messages[2]);
      await t.must('everyone reconnects', () => connections(users), allUp, 'all connected', 30_000);
      t.observed.push(`socket disconnect: screens showed it within ${(shownAfter / 1000).toFixed(1)} s and were connected again after ${((Date.now() - cutAt) / 1000).toFixed(1)} s`);
      await everyoneHas(t, users, { pins, messages }, 'after reconnecting');
      for (let i = 1; i <= 2; i++) {
        t.step(`Another kick (${i})`);
        await faults.inject('socket-kick');
        await until(() => connections(users), (c) => !allUp(c), 3000, 50);
        await t.must('everyone reconnects again', () => connections(users), allUp, 'all connected', 30_000);
      }
      await everyoneHas(t, users, { pins, messages }, 'after two more kicks');
      const order = [...observer.events.values()]
        .sort((a, b) => a.seq - b.seq)
        .flatMap((e) => (e.type === 'message_sent' ? [e.payload.message.text as string] : []));
      for (const u of users) {
        const shown = (await u.screen()).messages.map((m) => m.text);
        t.check(`${u.name} lists messages in the server’s order`, inOrderOf(shown, order), order.join(' < '), shown);
      }
    },
  },
  {
    id: 'L3-05', level: 3, layer: 2,
    intent: 'If one drone goes silent only it turns STALE then LOST, and the record says so',
    preconditions: 'All drones live', actions: 'Drop drone 2’s telemetry, then restore it',
    expected: 'STALE within about 3 s, LOST within about 10 s, others untouched, LIVE again; all in the record',
    validation: 'Badges against data age; record events', evidence: 'Badges, record',
    async run(t) {
      const { observer, users: [ravi] } = await t.room('Ravi');
      await ravi.mapReady();
      await ravi.select('drone-2');
      const badges = async () => {
        const s = await ravi.screen();
        return {
          list: s.rows.find((r) => r.id === 'drone-2')?.freshness,
          map: s.map.find((m) => m.id === 'drone-2')?.freshness,
          panel: s.panel.freshness,
        };
      };
      const all = (value: string) => (b: Awaited<ReturnType<typeof badges>>) => b.list === value && b.map === value && b.panel === value;
      await t.must('drone 2 starts live', badges, all('live'), 'live everywhere');
      t.step('Drone 2 telemetry stops');
      const stoppedAt = Date.now();
      const since = () => ((Date.now() - stoppedAt) / 1000).toFixed(1);
      await faults.inject('socket-drop', { deviceId: 'drone-2', value: 100 });
      try {
        if (await t.eventually('drone 2 turns STALE in time', badges, all('stale'), 'stale everywhere', limits.liveMaxMs + 3000)) {
          t.observed.push(`dropped telemetry: drone 2 read STALE everywhere after ${since()} s`);
        }
        if (await t.eventually('drone 2 turns LOST in time', badges, all('lost'), 'lost everywhere', limits.staleMaxMs - limits.liveMaxMs + 3000)) {
          t.observed.push(`dropped telemetry: drone 2 read LOST everywhere after ${since()} s`);
        }
        const others = async () => {
          const s = await ravi.screen();
          const hurt = s.rows.filter((r) => r.id !== 'drone-2' && t.feed.age(r.id) < 2000 && r.freshness !== 'live').map((r) => `${r.id} ${r.freshness}`);
          return [...hurt, ...freshnessBreaks(s, t.feed)];
        };
        await t.always('the other drones are judged by their own data', others, (b) => b.length === 0, 'others stay live');
      } finally {
        await faults.clear();
      }
      t.step('Drone 2 returns');
      await t.eventually('drone 2 is LIVE again', badges, all('live'), 'live everywhere');
      const changes = async () =>
        (await observer.history()).filter((e) => e.type === 'drone_freshness' && e.payload.droneId === 'drone-2').map((e) => e.payload.freshness as string);
      await t.eventually('the record logs stale, lost and live', changes, (c) => inOrderOf(c, ['stale', 'lost', 'live']), 'stale, lost, live', 8000);
      await ravi.end();
      await ended(t, ravi);
      await ravi.openReview();
      const reviewed = (await ravi.screen()).review.filter((e) => e.type === 'drone_freshness').map((e) => e.what);
      t.check('the review shows the drone going stale, lost and live', inOrderOf(reviewed, ['STALE', 'LOST', 'LIVE']), 'STALE, LOST, LIVE', reviewed);
    },
  },
  {
    id: 'L3-06', level: 3, layer: 3,
    intent: 'A frozen video is never labelled live',
    preconditions: 'Drone 1 video live', actions: 'Freeze drone 1’s stream for 12 s',
    expected: 'While no new frames arrive the badge is not "live"; it recovers',
    validation: 'Frame counter against the badge', evidence: 'Samples, screenshot',
    async run(t) {
      const { users: [ravi] } = await t.room('Ravi');
      await ravi.select('drone-1');
      await t.must('drone 1 video reaches live', async () => (await ravi.screen()).video.status, (s) => s === 'live', 'live', 45_000);
      t.step('Drone 1’s stream freezes');
      await faults.inject('video-freeze', { deviceId: 'drone-1', seconds: 12 });
      let count = -1;
      let since = Date.now();
      let longestStillMs = 0;
      const lies: string[] = [];
      const badgesWhileStill = new Set<string>();
      await observe(
        async () => {
          const frame = await readFrame(ravi.page);
          const badge = (await ravi.screen()).video.badge;
          if (frame.count !== count) [count, since] = [frame.count, Date.now()];
          const still = Date.now() - since;
          longestStillMs = Math.max(longestStillMs, still);
          if (still > limits.videoFrozenMs + limits.marginMs) badgesWhileStill.add(badge);
          if (still > limits.videoFrozenMs + limits.marginMs && badge === 'live') lies.push(`badge "live" after ${still} ms without a new frame`);
        },
        () => true,
        11_000,
      );
      if (longestStillMs < limits.videoFrozenMs + limits.marginMs) t.unsure.push(`the picture never stopped (longest ${longestStillMs} ms), so the badge could not be judged`);
      else t.check('a stopped picture is not labelled live', lies.length === 0, 'frozen or reconnecting', lies.slice(0, 3));
      if (badgesWhileStill.size) t.observed.push(`frozen video: no new frame for ${(longestStillMs / 1000).toFixed(1)} s, badge read ${[...badgesWhileStill].join(', ')}`);
      t.attach('video-frozen.png', await ravi.page.screenshot());
      await faults.clear();
      t.step('The stream returns');
      const back = async () => [(await ravi.screen()).video.status, (await readFrame(ravi.page)).count] as const;
      await t.eventually('video is live and moving again', back, ([s, n]) => s === 'live' && n > 5, 'live', 45_000);
    },
  },
  {
    id: 'L3-07', level: 3, layer: 2,
    intent: 'Once an incident has ended nothing more is accepted',
    preconditions: 'Two people inside', actions: 'Priya loses her live connection; Ravi ends; Priya posts; an API post',
    expected: 'Refused, Priya told it failed, the record ends with the end',
    validation: 'Server answers, Priya’s screen, the record', evidence: 'Responses, record',
    async run(t) {
      const { observer, users: [ravi, priya] } = await t.room('Ravi', 'Priya');
      await priya.mapReady();
      t.step('The live connection drops, so Priya’s screen does not hear about the end');
      await faults.inject('socket-refuse', { seconds: 25 });
      await faults.inject('socket-kick');
      await t.eventually('Priya is cut off', async () => (await priya.screen()).connection, (c) => c !== 'connected', 'not connected', 5000);
      await ravi.end();
      await waitFor('the end on the server', async () => (await observer.history()).some((e) => e.type === 'incident_ended'), Boolean, 15_000);
      const message = t.token('late');
      const pin = t.token('latepin');
      t.step('Priya sends a message and a pin');
      await priya.say(message);
      await priya.pin(pin);
      const state = async () => (await priya.screen()).pending.find((p) => p.text.includes(message))?.state ?? null;
      await t.eventually('Priya is told the message failed', state, (s) => s === 'failed', 'failed', 15_000);
      await t.eventually('Priya is told the pin failed', async () => (await priya.screen()).pinForm, (s) => s === 'failed', 'failed', 15_000);
      const s = await priya.screen();
      t.check('neither is shown as done', shownAsDone(s, message) + shownAsDone(s, pin) === 0, '0', { messages: s.messages, pins: s.pins });
      t.step('A direct API post with a valid key');
      const base = `/api/incidents/${observer.incidentId}`;
      const direct = await call('POST', `${base}/messages`, { id: t.token('id'), from: observer.participantId, to: 'everyone', text: 'x' }, observer.key);
      t.check('the server refuses a message after the end', refused(direct.status), '4xx', direct.status);
      const place = await call('POST', `${base}/pins`, { id: t.token('id'), participantId: observer.participantId, lat: 1, lon: 1, note: 'x' }, observer.key);
      t.check('the server refuses a pin after the end', refused(place.status), '4xx', place.status);
      const record = await observer.history();
      const after = record.slice(record.findIndex((e) => e.type === 'incident_ended') + 1).map((e) => e.type);
      t.check('nothing follows the end in the record', after.length === 0, 'nothing', after);
      await faults.clear();
    },
  },
  {
    id: 'L3-08', level: 3, layer: 1,
    intent: 'The closed record is complete, in order and credited to the right person',
    preconditions: 'Two people inside', actions: 'Pins, messages, a private one, a leave, the end',
    expected: 'Everything done appears once, in server order with the right name, nothing after the end',
    validation: 'Review screen against what was done and what was delivered live', evidence: 'Review entries',
    async run(t) {
      const { observer, users: [ravi, priya], ids } = await t.room('Ravi', 'Priya');
      await ravi.mapReady();
      await priya.mapReady();
      const [pinR, msgP, secret, pinP, msgR] = ['pin', 'msg', 'secret', 'pin', 'msg'].map((w) => t.token(w));
      const seen = (user: User, token: string) =>
        waitFor(`${token} on ${user.name}'s screen`, async () => shownAsDone(await user.screen(), token), (n) => n > 0, limits.settleMs);
      t.step('Ravi and Priya act in a known order');
      await ravi.pin(pinR);
      await seen(priya, pinR);
      await priya.say(msgP);
      await seen(ravi, msgP);
      await ravi.say(secret, [ids[1]]);
      await seen(priya, secret);
      await priya.pin(pinP);
      await seen(ravi, pinP);
      await ravi.say(msgR);
      await seen(priya, msgR);
      await priya.leave();
      await ravi.end();
      await ended(t, ravi);
      await ravi.openReview();
      const review = (await ravi.screen()).review;

      const done: [string, string, string][] = [
        ['participant_joined', 'Ravi', ''], ['participant_joined', 'Priya', ''], ['pin_added', 'Ravi', pinR],
        ['message_sent', 'Priya', msgP], ['message_sent', 'Ravi', secret], ['pin_added', 'Priya', pinP],
        ['message_sent', 'Ravi', msgR], ['participant_left', 'Priya', ''], ['incident_ended', 'Ravi', ''],
      ];
      const at = done.map(([type, who, text]) => review.flatMap((e, i) => (e.type === type && e.who === who && e.what.includes(text) ? [i] : [])));
      const wrongCount = done.flatMap((d, i) => (at[i].length === 1 ? [] : [`${d.join(' ')}: ${at[i].length} times`]));
      t.check('every action is in the review once, with the right person', wrongCount.length === 0, 'nothing missing or repeated', wrongCount);
      const positions = at.flatMap((a) => a.slice(0, 1));
      t.check('the review lists the actions in the order they happened', outOfOrder(positions).length === 0, 'rising', positions);
      const seqs = review.map((e) => e.seq);
      t.check('the review is in seq order', outOfOrder(seqs).length === 0, 'rising seq', seqs);
      const times = review.map((e) => Date.parse(e.time));
      t.check('review times never go backwards', times.every((v, i) => i === 0 || v >= times[i - 1]), 'rising times', review.map((e) => e.time));
      t.check('the end is the last entry', review.at(-1)?.type === 'incident_ended', 'incident_ended', review.at(-1)?.type);
      const record = await observer.history();
      t.check('the server record has no gap in seq', record.every((e, i) => e.seq === i + 1), '1..n', record.map((e) => e.seq));
      const live = [...observer.events.values()].filter((e) => e.type !== 'hidden');
      const lost = live.filter((e) => !review.some((r) => r.seq === e.seq)).map((e) => `${e.seq} ${e.type}`);
      t.check('everything delivered live is also in the review', lost.length === 0, 'nothing missing', lost);
    },
  },
  {
    id: 'L3-09', level: 3, layer: 1,
    intent: 'Someone who is not a participant cannot post or listen',
    preconditions: 'One person inside', actions: 'Posts and subscriptions with no key, a wrong key, an old key',
    expected: 'All refused, nothing stored or delivered', validation: 'Status codes and socket replies', evidence: 'Responses',
    async run(t) {
      const { observer, users: [ravi], ids } = await t.room('Ravi');
      const base = `/api/incidents/${observer.incidentId}`;
      const message = (from: string) => ({ id: t.token('id'), from, to: 'everyone', text: t.token('intruder') });
      t.step('Posting without being a participant');
      for (const [who, key] of [['no key', undefined], ['a wrong key', 'wrong'], ['another person’s key', observer.key]] as const) {
        const m = await call('POST', `${base}/messages`, message(ids[0]), key);
        t.check(`a message with ${who} is refused`, refused(m.status), '4xx', m.status);
        const p = await call('POST', `${base}/pins`, { id: t.token('id'), participantId: ids[0], lat: 1, lon: 1, note: 'x' }, key);
        t.check(`a pin with ${who} is refused`, refused(p.status), '4xx', p.status);
      }
      const gone = await call('POST', `${base}/join`, { name: 'Gone', clientId: t.token('c'), idempotencyKey: t.token('k') });
      await call('POST', `${base}/leave`, { participantId: gone.body.participant.id }, gone.body.key);
      const old = await call('POST', `${base}/messages`, message(gone.body.participant.id), gone.body.key);
      t.check('someone who left cannot post', refused(old.status), '4xx', old.status);

      t.step('Listening on someone else’s private topic');
      const topic = protocol.participantTopic(config.orgId, observer.incidentId, ids[0]);
      for (const [who, key] of [['no key', undefined], ['a wrong key', 'wrong'], ['another person’s key', observer.key]] as const) {
        const socket = io(config.api, { auth: { 'org-id': config.orgId }, transports: ['websocket'] });
        const replies: any[] = [];
        socket.on(topic, (m) => replies.push(m));
        socket.on('connect', () => socket.emit(protocol.subscribe, { topic, key }));
        await until(() => replies.length, (n) => n > 0, 5000);
        await ravi.say(t.token('private-check'));
        await observe(() => replies.length, () => true, 1000);
        t.check(`subscribing with ${who} gets nothing`, replies.every((r) => r.kind === 'refused'), 'refused only', replies.map((r) => r.kind));
        socket.close();
      }
      t.check('someone who left is not listed', countNamed((await ravi.screen()).participants, 'Gone') === 0, '0', (await ravi.screen()).participants);
    },
  },
  {
    id: 'L3-10', level: 3, layer: 1, long: true,
    intent: 'A long session stays healthy',
    preconditions: 'Two people inside', actions: `${limits.soakMinutes} minutes with a message every 30 s`,
    expected: 'Page size, memory and message rate stay level; still live and correct at the end',
    validation: 'Samples every 30 s against the first full minute', evidence: 'Samples',
    async run(t) {
      const { users: [ravi, priya] } = await t.room('Ravi', 'Priya');
      await ravi.mapReady();
      const minutes = Number(process.env.QA_SOAK_MINUTES ?? limits.soakMinutes);
      const samples: { nodes: number; heapMb: number; framesPerSecond: number }[] = [];
      const messages: string[] = [];
      let frames = ravi.socketFrames;
      t.step(`Watch for ${minutes} minutes`);
      for (let i = 0; i < minutes * 2; i++) {
        const started = Date.now();
        messages.push(t.token('soak'));
        await priya.say(messages.at(-1)!);
        // The 30 s interval is the measurement itself.
        await observe(() => null, () => true, 30_000 - (Date.now() - started), 1000);
        const page = await ravi.page.evaluate(() => ({ nodes: document.getElementsByTagName('*').length, heap: (performance as any).memory?.usedJSHeapSize ?? 0 }));
        const perSecond = ((ravi.socketFrames - frames) / (Date.now() - started)) * 1000;
        samples.push({ nodes: page.nodes, heapMb: Math.round(page.heap / 1e6), framesPerSecond: Math.round(perSecond) });
        frames = ravi.socketFrames;
      }
      t.notes.push(`soak samples ${JSON.stringify(samples)}`);
      const base = samples[Math.min(1, samples.length - 1)];
      const last = samples.at(-1)!;
      t.check('page size stays level', last.nodes < base.nodes + messages.length * 20 + 500, `about ${base.nodes}`, last.nodes);
      t.check('memory stays level', last.heapMb < base.heapMb * 2 + 100, `about ${base.heapMb} MB`, `${last.heapMb} MB`);
      const steady = last.framesPerSecond > base.framesPerSecond * 0.5 && last.framesPerSecond < base.framesPerSecond * 1.5;
      t.check('message rate stays level', steady, `about ${base.framesPerSecond}/s`, `${last.framesPerSecond}/s`);
      const s = await ravi.screen();
      const wrong = notExactlyOnce(s.messages, messages);
      t.check('every message is there once', wrong.length === 0, 'each once', wrong);
      t.check('still live', s.rows.every((r) => r.freshness === 'live'), 'all live', s.rows);
    },
  },
];
