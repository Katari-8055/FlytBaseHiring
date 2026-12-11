/** The things beyond the core: delivery, requests, warnings, a poor connection, photos, the newcomer's summary. */
import { freshness, limits } from '../config';
import { droneAges, droneLabels, freshnessBreaks } from '../checks/level2';
import { faults } from '../faults/control';
import { gesturePause, observe, waitFor } from '../harness/wait';
import { readFrame } from '../screen/video';
import { get } from '../truth/api';
import { Publisher } from '../truth/publisher';
import type { Scenario } from './types';

export const extras: Scenario[] = [
  {
    id: 'L2-14',
    level: 2,
    layer: 2,
    requirement: '8.1, 8.3 (the other control-panel faults)',
    intent: 'Whatever is broken from the control panel, the screen says so truthfully and then recovers',
    preconditions: 'Ravi watching a drone with live video',
    actions: 'Simulator offline, telemetry delayed, video stuttering, video flickering; each cleared again',
    expected: 'No drone label contradicts the age of its data; a stuck picture is never called live; all returns to Live',
    validation: 'Labels against data age and frame age, for each fault',
    evidence: 'states seen per fault',
    run: async (t) => {
      const { ravi } = await t.room();
      const drone = t.feed.drones[0];
      await ravi.select(drone.id);
      await ravi.tab('map');
      const everythingLive = async () => {
        const s = await ravi.screen();
        return s.video.freshness === 'live' && droneLabels(s).every((l) => l.label === 'live');
      };
      await t.must('everything is live to begin with', everythingLive, Boolean, 'all live', 45_000);
      const faultList: [string, { value?: number; seconds?: number; deviceId?: string }, number][] = [
        ['sim-offline', { seconds: 12 }, 11_000],
        ['socket-delay', { value: 4000, seconds: 20 }, 10_000],
        ['video-stutter', { deviceId: drone.id, seconds: 20 }, 12_000],
        ['video-flicker', { deviceId: drone.id, seconds: 20 }, 12_000],
      ];
      for (const [kind, options, watchMs] of faultList) {
        t.step(`Inject ${kind}`);
        await faults.inject(kind, options);
        const seen = { drones: new Set<string>(), video: new Set<string>() };
        const wrong: string[] = [];
        let count = (await readFrame(ravi.page)).count;
        let frameAt = Date.now();
        await observe(
          async () => {
            const frame = await readFrame(ravi.page);
            if (frame.count !== count) [count, frameAt] = [frame.count, Date.now()];
            const stuck = Date.now() - frameAt;
            const before = droneAges(t.feed);
            const s = await ravi.screen();
            droneLabels(s).forEach((l) => seen.drones.add(l.label));
            seen.video.add(s.video.freshness ?? 'none');
            wrong.push(...freshnessBreaks(s, t.feed, freshness.drone, before));
            if (s.video.freshness === 'live' && stuck > freshness.video.liveMaxMs + limits.videoMarginMs) wrong.push(`video called live ${(stuck / 1000).toFixed(1)} s after its last new frame`);
            return wrong.length;
          },
          (n) => n === 0,
          watchMs,
        );
        t.observed.push(`${kind}: drones read ${[...seen.drones].join('/')}, video read ${[...seen.video].join('/')}`);
        t.check(`${kind}: nothing on screen contradicts the data`, wrong.length === 0, 'truthful labels', wrong.slice(0, 3));
        await faults.clear();
        await t.eventually(`${kind}: everything reads Live again afterwards`, everythingLive, Boolean, 'all live', 45_000);
      }
    },
  },
  {
    id: 'L3-12',
    level: 3,
    layer: 2,
    requirement: '6.4 (did it land), FR-4.2',
    intent: 'The sender can tell who really has an urgent message, and nobody can miss it',
    preconditions: 'Ravi, Priya, Chief on a phone in their own browser; the observer, which never confirms anything',
    actions: 'Cut Chief off; Ravi sends an urgent message; Priya acknowledges; Chief comes back',
    expected: 'Delivered counts only devices that have it; the alert fills the phone until acknowledged',
    validation: 'Counts on Ravi’s screen against what each recipient could have received',
    evidence: 'counts over time',
    run: async (t) => {
      const { users, ravi } = await t.room(['Priya', 'Chief'], { Chief: { ownBrowser: true } });
      const [, priya, chief] = users;
      await chief.offline(true);
      const text = t.token('evacuate');
      t.step('Chief is offline. Ravi sends an urgent message to everyone');
      await ravi.sayUrgent(text);
      const sent = await waitFor('the message on Ravi’s screen', ravi.screen, (s) => s.messages.some((m) => m.text === text), limits.settleMs);
      const id = sent.messages.find((m) => m.text === text)!.id;
      const receipt = async () => {
        await ravi.openChat();
        const r = (await ravi.screen()).receipts.find((x) => x.id === id);
        return r ? `${r.delivered} of ${r.recipients} delivered, ${r.acked} acknowledged` : 'no receipt shown';
      };
      // Three people besides Ravi: only Priya's device can have it.
      await t.eventually('only Priya’s device counts as delivered', receipt, (v) => v === '1 of 3 delivered, 0 acknowledged', '1 of 3 delivered');
      await t.always('nobody else is counted', receipt, (v) => v === '1 of 3 delivered, 0 acknowledged', '1 of 3 delivered', 3000);
      await t.eventually('Priya is shown the urgent message in front of everything', async () => (await priya.screen()).urgent, (u) => !!u && u.id === id && u.fits, 'an alert with its button reachable');
      t.step('Priya presses Got it');
      await priya.id('urgent-ack').click();
      await t.eventually('Ravi sees one acknowledgement', receipt, (v) => v === '1 of 3 delivered, 1 acknowledged', '1 acknowledged');
      await t.eventually('Priya’s alert goes away', async () => (await priya.screen()).urgent, (u) => u === null, 'no alert');
      t.step('Chief’s network returns');
      await chief.offline(false);
      await t.eventually('the alert reaches the phone and fits on it', async () => (await chief.screen()).urgent, (u) => !!u && u.text.includes(text) && u.fits, 'visible on the phone', 40_000);
      await t.eventually('Ravi now sees two deliveries', receipt, (v) => v === '2 of 3 delivered, 1 acknowledged', '2 of 3 delivered');
    },
  },
  {
    id: 'L3-13',
    level: 3,
    layer: 1,
    requirement: '6.5 (ask the drone team)',
    intent: 'A request reaches the drone team, and the person who asked learns what happened to it',
    preconditions: 'Ravi, Priya the drone operator, Chief on a phone',
    actions: 'Chief asks about one drone; Priya accepts and then finishes it',
    expected: 'Everyone sees the same request, drone and status at every step; only the drone team and owner get the buttons',
    validation: 'Request rows on each screen; the server refuses others',
    evidence: 'statuses per screen',
    run: async (t) => {
      const { users, observer, ravi } = await t.room(['Priya', 'Chief']);
      const [, priya, chief] = users;
      const drone = t.feed.drones.at(-1)!;
      const text = t.token('look-behind');
      t.step(`Chief asks the drone team about ${drone.name}`);
      await chief.ask(text, drone.id);
      const row = async (u: typeof ravi) => {
        await u.tab('incident');
        const found = (await u.screen()).requests.filter((r) => r.text.includes(text));
        return found.map((r) => `${r.status} ${r.droneId}${r.canAccept ? ' (can accept)' : ''}`).join(' + ') || 'missing';
      };
      await t.eventually('Priya has it in her queue, for that drone', () => row(priya), (v) => v === `open ${drone.id} (can accept)`, 'open, with buttons', limits.latencyMs + 5000);
      await t.eventually('Chief sees it waiting, with no buttons to answer it', () => row(chief), (v) => v === `open ${drone.id}`, 'open, no buttons');
      const id = (await priya.screen()).requests.find((r) => r.text.includes(text))!.id;
      const refused = await observer.post(`requests/${id}`, { participantId: observer.participantId, status: 'done' });
      t.check('someone outside the drone team cannot close it', refused.status === 403, '403', refused.status);
      for (const [action, status] of [['accept', 'accepted'], ['done', 'done']] as const) {
        t.step(`Priya: ${action}`);
        await priya.answer(id, action);
        for (const u of users) {
          await t.eventually(`${u.name} sees it ${status}`, () => row(u), (v) => v.startsWith(`${status} ${drone.id}`), status, limits.latencyMs + 5000);
        }
      }
      await ravi.openTimeline();
      const told = (await ravi.screen()).timeline.filter((e) => e.what.includes(text)).map((e) => e.type);
      t.check('the history tells the whole story', told.join(',') === 'request_added,request_updated,request_updated', 'asked, accepted, done', told);
    },
  },
  {
    id: 'L2-12',
    level: 2,
    layer: 2,
    requirement: 'FR-3.2, 6.6 (warnings before a drone is lost)',
    intent: 'A drone value past its published limit raises a visible warning, and only then',
    preconditions: 'Simulation stopped so the tester’s readings are the only ones',
    actions: 'Send readings above, below and far below each published limit',
    expected: 'The warning appears with its level in the list and the detail, and clears when the value recovers',
    validation: 'Warnings on screen against GET /api/config/warnings',
    evidence: 'warnings per reading',
    run: async (t) => {
      const { ravi } = await t.room();
      const drone = t.feed.drones[0];
      await ravi.select(drone.id);
      const rules: { code: string; path: string; below?: number; above?: number }[] = (await get<{ rules: any[] }>('/api/config/warnings')).rules;
      const numeric = rules.filter((r) => r.below !== undefined || r.above !== undefined);
      if (!numeric.length) return void t.unsure.push('the app publishes no warning limits to test');
      const publisher = await Publisher.connect();
      await faults.sim('stop');
      try {
        for (const rule of numeric) {
          const [attribute, ...path] = rule.path.split('.');
          const past = rule.below !== undefined ? rule.below - 1 : rule.above! + 1;
          const fine = rule.below !== undefined ? Math.max(...numeric.filter((r) => r.path === rule.path).map((r) => r.below ?? 0)) + 20 : Math.min(...numeric.filter((r) => r.path === rule.path).map((r) => r.above ?? 0)) - 20;
          const send = (value: number) => publisher.send(drone.id, attribute, path.reduceRight<unknown>((inner, key) => ({ [key]: inner }), value));
          const shown = async () => (await ravi.screen()).warnings.map((w) => w.code);
          t.step(`${rule.path} = ${fine}, then ${past}`);
          send(fine);
          await t.eventually(`no ${rule.code} at a good value`, shown, (c) => !c.includes(rule.code), 'no warning');
          send(past);
          await t.eventually(`${rule.code} is shown past the limit`, shown, (c) => c.includes(rule.code), rule.code, limits.latencyMs);
          await t.eventually('and the drone list flags the drone', async () => (await ravi.screen()).rowWarnings.map((w) => w.id), (ids) => ids.includes(drone.id), drone.id, limits.latencyMs);
          send(fine);
          await t.eventually(`${rule.code} clears again`, shown, (c) => !c.includes(rule.code), 'no warning');
        }
      } finally {
        publisher.close();
        await faults.sim('start');
      }
    },
  },
  {
    id: 'L2-13',
    level: 2,
    layer: 2,
    requirement: '8.3, 8.2 (a poor connection)',
    intent: 'On a very slow connection the video stops first and the essential picture keeps updating',
    preconditions: 'Chief on a phone watching a drone',
    actions: 'Make every web request from Chief’s phone take several seconds, then restore',
    expected: 'Video pauses and says why; drones and messages stay current; video returns afterwards',
    validation: 'Video tile, drone labels and messages on the phone',
    evidence: 'tile state',
    run: async (t) => {
      const { users, observer } = await t.room(['Chief']);
      const chief = users[1];
      await chief.select(t.feed.drones[0].id);
      await chief.tab('map');
      const tile = async () => {
        const s = await chief.screen();
        return s.videoPaused ? 'paused' : (s.video.freshness ?? 'none');
      };
      await t.eventually('video plays to begin with', tile, (v) => v === 'live', 'live', 45_000);
      t.step('Requests from the phone now take 4 s each');
      const restore = await chief.intercept(/\/api\//, async (route) => {
        await gesturePause(4000);
        await route.continue().catch(() => undefined);
      });
      await t.eventually('the video pauses and says so', tile, (v) => v === 'paused', 'paused', 45_000);
      const said = t.token('still-with-you');
      await observer.say(said);
      await chief.openChat();
      await t.eventually('messages still arrive', async () => (await chief.screen()).messages.some((m) => m.text === said), Boolean, 'the new message');
      await t.eventually('drones still read live', async () => (await chief.screen()).rows.filter((r) => r.freshness !== 'live').length, (n) => n === 0, 'all live');
      t.step('The connection is good again');
      await restore();
      await chief.tab('map');
      await t.eventually('the video comes back by itself', tile, (v) => v === 'live', 'live', 60_000);
    },
  },
  {
    id: 'L3-14',
    level: 3,
    layer: 1,
    requirement: 'FR-4.1, FR-4.4 (share what you see)',
    intent: 'A photo shared with a place reaches everyone, including people who join later',
    preconditions: 'Ravi and Priya',
    actions: 'Chief shares a pin with a photo; Priya is there already, Ravi joins the view, a late observer reads the record',
    expected: 'The picture loads on every screen, tied to the pin',
    validation: 'A loaded image on the pin row of each screen',
    evidence: 'pictures per screen',
    run: async (t) => {
      const { users, observer, link } = await t.room(['Priya']);
      const [ravi, priya] = users;
      // A picture the tester draws itself, so it is a real image of a known kind.
      const picture = await ravi.page.screenshot({ clip: { x: 0, y: 0, width: 320, height: 200 } });
      const note = t.token('smoke');
      t.step('Ravi shares a pin with a photo');
      await ravi.photoPin(note, picture);
      const seen = async (u: typeof ravi) => {
        await u.tab('incident');
        const s = await u.screen();
        const pin = s.pins.find((p) => p.text.includes(note));
        const photo = s.photos.find((p) => p.pinId === pin?.id);
        return !pin ? 'no pin' : !photo ? 'pin without picture' : photo.width > 0 ? 'picture shown' : 'picture broken';
      };
      for (const u of [ravi, priya]) await t.eventually(`${u.name} sees the picture`, () => seen(u), (v) => v === 'picture shown', 'picture shown', limits.latencyMs + 5000);
      const chief = await t.user('Chief');
      await chief.join(link);
      await t.eventually('a late joiner sees it too', () => seen(chief), (v) => v === 'picture shown', 'picture shown');
      const pin = (await observer.snapshot()).pins.find((p: any) => p.note === note);
      t.check('the server keeps the picture with the pin and where it was taken', !!pin?.photo && !!pin?.context, 'photo and context', pin ? { photo: !!pin.photo, context: !!pin.context } : 'no pin');
      const bad = await observer.post('pins', { id: t.token('bad'), participantId: observer.participantId, lat: 18.56, lon: 73.69, note: 'x', photo: 'data:text/html;base64,PGI+' });
      t.check('anything that is not a picture is refused', bad.status === 400, '400', bad.status);
    },
  },
  {
    id: 'L3-15',
    level: 3,
    layer: 1,
    requirement: '7.6, 6.7 (a newcomer catches up)',
    intent: 'The summary a newcomer sees matches the state of the incident',
    preconditions: 'An area that was replaced, a pin, an open and a finished request',
    actions: 'Chief joins and reads the summary',
    expected: 'Counts of people, boundaries in force, pins and open requests equal the truth',
    validation: 'Summary numbers against the server’s snapshot',
    evidence: 'both sets of numbers',
    run: async (t) => {
      const { users, observer, link } = await t.room(['Priya']);
      const [ravi, priya] = users;
      t.step('An area is drawn and replaced, a pin dropped, two requests made and one finished');
      const first = t.token('old-edge');
      await ravi.area(first);
      const s = await waitFor('the area', ravi.screen, (v) => v.areas.some((a) => a.text.includes(first)), limits.settleMs);
      await ravi.replaceArea(s.areas.find((a) => a.text.includes(first))!.id, t.token('new-edge'));
      await observer.pin(t.token('hydrant'));
      const done = t.token('done-job');
      await priya.ask(done, t.feed.drones[0].id);
      await priya.ask(t.token('open-job'), t.feed.drones[0].id);
      const listed = await waitFor('both requests', priya.screen, (v) => v.requests.length === 2, limits.settleMs);
      await priya.answer(listed.requests.find((r) => r.text.includes(done))!.id, 'done');
      const chief = await t.user('Chief');
      await chief.join(link);
      const truth = async () => {
        const snap = await observer.snapshot();
        return JSON.stringify({
          people: snap.participants.filter((p: any) => !p.leftAt).length,
          areas: snap.areas.filter((a: any) => a.status === 'current').length,
          pins: snap.pins.length,
          requests: snap.requests.filter((r: any) => r.status === 'open' || r.status === 'accepted').length,
        });
      };
      const expected = await truth();
      await t.eventually('the summary matches the incident', async () => JSON.stringify((await chief.screen()).summary), (v) => v === expected, expected);
    },
  },
];
