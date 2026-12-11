/** Level 2: does the screen match the data? */
import { freshness, limits } from '../config';
import { countText } from '../checks/level1';
import { allowedStates, droneAges, droneLabels, freshnessBreaks, metres, sameDrone, type State } from '../checks/level2';
import { faults } from '../faults/control';
import { gesturePause, observe, until, waitFor } from '../harness/wait';
import { judge } from '../judge';
import { difference, readFrame } from '../screen/video';
import { Publisher } from '../truth/publisher';
import type { User } from '../users/user';
import type { Context } from './context';
import type { Scenario } from './types';

const videoLive = (u: User) => waitFor(`${u.name}'s video`, u.screen, (s) => s.video.status === 'live', 40_000);

/** The stream a drone says it publishes. */
const streamOf = (t: Context, droneId: string): string => String(t.feed.latest(droneId, 'video')?.url ?? `/${droneId}/whep`);

export const level2: Scenario[] = [
  {
    id: 'L2-01',
    level: 2,
    layer: 1,
    requirement: 'FR-3.1, FR-3.2',
    intent: 'Label, telemetry, position and video all belong to the selected drone',
    preconditions: 'A running incident, all drones sending',
    actions: 'Select every drone in turn',
    expected: 'Everything shown changes together and matches that drone’s own data',
    validation: 'Panel and video tile compared with the tester’s own telemetry feed',
    evidence: 'list of mismatches',
    run: async (t) => {
      const { ravi } = await t.room();
      for (const drone of [...t.feed.drones, t.feed.drones[0]]) {
        t.step(`Select ${drone.name}`);
        await ravi.select(drone.id);
        const read = async () => sameDrone(await ravi.screen(), t.feed, drone.id);
        await t.eventually(`everything shown for ${drone.name} is its own`, read, (w) => w.length === 0, 'no mismatch', 6000);
        await t.always(`it stays that way for ${drone.name}`, read, (w) => w.length === 0, 'no mismatch', 1000);
      }
    },
  },
  {
    id: 'L2-02',
    level: 2,
    layer: 1,
    requirement: 'FR-3.2',
    intent: 'Switching drones quickly never mixes them up',
    preconditions: 'A running incident',
    actions: 'Click through the drones quickly, several times, stopping on one',
    expected: 'The last one clicked is shown, completely',
    validation: 'Same-drone rule after settling',
    evidence: 'mismatches',
    run: async (t) => {
      const { ravi } = await t.room();
      const drones = t.feed.drones;
      t.step('Click through the drones quickly');
      for (let i = 0; i < 12; i++) {
        await ravi.select(drones[i % drones.length].id);
        await gesturePause(120);
      }
      const last = drones[1] ?? drones[0];
      await ravi.select(last.id);
      await t.eventually('the last selection is shown completely', async () => sameDrone(await ravi.screen(), t.feed, last.id), (w) => w.length === 0, 'no mismatch', 6000);
    },
  },
  {
    id: 'L2-03',
    level: 2,
    layer: 3,
    requirement: 'FR-3.2 (what the drone sees)',
    intent: 'The picture is really playing, and really changes with the drone',
    preconditions: 'Video running for all drones',
    actions: 'Watch one drone’s video, then select another',
    expected: 'Frames advance; the player connects to the newly selected drone’s stream and shows its picture',
    validation: 'Frame counter, picture comparison and the stream the player asked for',
    evidence: 'pictures before and after',
    run: async (t) => {
      const { ravi } = await t.room();
      const [first, second] = t.feed.drones;
      await ravi.select(first.id);
      await ravi.tab('map');
      await videoLive(ravi);
      const a = await readFrame(ravi.page);
      t.step(`Watch ${first.name}`);
      await t.eventually('the picture is moving', async () => (await readFrame(ravi.page)).count - a.count, (n) => n > 10, 'new frames', 8000);
      const b = await readFrame(ravi.page);
      if (a.grey && b.grey) t.observed.push(`picture changed by ${difference(a.grey, b.grey).toFixed(1)} of 255 over ${b.count - a.count} frames${judge.changed(a.grey, b.grey) ? '' : ' (a very still scene)'}`);
      const before = ravi.videoRequests.length;
      t.step(`Select ${second.name}`);
      await ravi.select(second.id);
      await ravi.tab('map');
      const wanted = new URL(streamOf(t, second.id), 'http://x').pathname;
      await t.eventually(
        'the player connects to the selected drone’s stream',
        () => ravi.videoRequests.slice(before).map((url) => new URL(url).pathname),
        (paths) => paths.includes(wanted),
        wanted,
        10_000,
      );
      await videoLive(ravi);
      const c = await readFrame(ravi.page);
      if (b.grey && c.grey) {
        const change = difference(b.grey, c.grey);
        t.observed.push(`after switching drones the picture differs by ${change.toFixed(1)}`);
        t.attach('frames.json', Buffer.from(JSON.stringify({ before: b.grey, after: c.grey })));
      }
    },
  },
  {
    id: 'L2-04',
    level: 2,
    layer: 1,
    requirement: 'FR-2.3',
    intent: 'Each drone is drawn on the map where its data says it is',
    preconditions: 'One drone taking off so positions change',
    actions: 'Compare map markers with the telemetry feed for a while',
    expected: `Every marker within ${limits.mapToleranceM} m of a position that drone reported`,
    validation: 'Map entity coordinates against the feed',
    evidence: 'distances',
    run: async (t) => {
      const { ravi } = await t.room();
      await ravi.mapReady();
      const moving = t.feed.drones[0];
      t.step(`Command ${moving.name} to take off`);
      await faults.command(moving.id, 'takeoff');
      const wrong = async () => {
        const map = (await ravi.screen()).map.filter((m) => m.kind === 'drone');
        return t.feed.drones.flatMap((d) => {
          const marker = map.find((m) => m.id === d.id);
          if (!marker) return [`${d.id} is not on the map`];
          const recent = t.feed.recentPositions(d.id, 4000);
          const off = Math.min(...recent.map((p) => metres({ latitude: marker.lat, longitude: marker.lon }, p)));
          return off <= limits.mapToleranceM ? [] : [`${d.id} drawn ${Math.round(off)} m from any position it reported`];
        });
      };
      await t.eventually('markers match the telemetry', wrong, (w) => w.length === 0, 'all within tolerance');
      await t.always('markers keep matching while a drone moves', wrong, (w) => w.length === 0, 'all within tolerance', 6000);
    },
  },
  {
    id: 'L2-05',
    level: 2,
    layer: 2,
    requirement: 'FR-3.3',
    intent: 'New telemetry fields appear, and missing ones break nothing',
    preconditions: 'A running incident',
    actions: 'Publish a field and a whole group the product has never seen, then readings with parts missing',
    expected: 'The new values appear in the drone detail; the page does not crash',
    validation: 'Field list on screen; page errors',
    evidence: 'fields shown',
    run: async (t) => {
      const { ravi } = await t.room();
      const drone = t.feed.drones[0];
      await ravi.select(drone.id);
      const publisher = await Publisher.connect();
      try {
        const marker = t.token('v');
        t.step('Publish an unknown field and an unknown group of readings');
        const send = () => {
          publisher.send(drone.id, 'battery', { percent: 77, cell_health_note: marker });
          publisher.send(drone.id, 'qa_gas_sensor', { methane_ppm: 4242, note: marker });
        };
        send();
        await t.eventually(
          'a new field and a new group are shown',
          async () => {
            send();
            const values = Object.entries((await ravi.screen()).panel.fields);
            return { field: values.some(([k, v]) => k.includes('cell_health_note') && v.includes(marker)), group: values.some(([k, v]) => k.includes('methane_ppm') && v.includes('4242')) };
          },
          (v) => v.field && v.group,
          'both visible in the drone detail',
        );
        t.step('Publish readings with parts missing');
        publisher.send(drone.id, 'battery', {});
        publisher.send(drone.id, 'attitude', { yaw: null });
        publisher.send(drone.id, 'global_position', { timestamp: Date.now() });
        await t.always('the panel survives missing readings', async () => (await ravi.screen()).panel.droneId, (id) => id === drone.id, drone.id, 2500);
        t.check('no page error from missing readings', ravi.pageErrors.length === 0, 'none', ravi.pageErrors);
      } finally {
        publisher.close();
      }
    },
  },
  {
    id: 'L2-06',
    level: 2,
    layer: 2,
    requirement: 'FR-2.3, 8.3',
    intent: 'A late, older reading never replaces a newer one',
    preconditions: 'A running incident',
    actions: 'Deliver a position stamped one minute ago, from somewhere else',
    expected: 'The screen keeps showing where the drone really is',
    validation: 'Panel and map position after the old reading',
    evidence: 'positions',
    run: async (t) => {
      const { ravi } = await t.room();
      const drone = t.feed.drones[0];
      await ravi.select(drone.id);
      const real = t.feed.latest(drone.id, 'global_position');
      const publisher = await Publisher.connect();
      try {
        t.step('An old reading arrives late, 500 m away');
        const old = { ...real, timestamp: t.feed.now() - 60_000, position: { ...real.position, latitude: real.position.latitude + 0.005 } };
        publisher.send(drone.id, 'global_position', old);
        const shownOld = async () => {
          const s = await ravi.screen();
          const spots = [{ latitude: s.panel.lat ?? 0, longitude: s.panel.lon ?? 0 }, ...s.map.filter((m) => m.id === drone.id).map((m) => ({ latitude: m.lat, longitude: m.lon }))];
          return spots.filter((p) => metres(p, old.position) < 50).length;
        };
        await t.always('the old position is never shown', shownOld, (n) => n === 0, 'newer position kept', 3000);
      } finally {
        publisher.close();
      }
    },
  },
  {
    id: 'L2-07',
    level: 2,
    layer: 2,
    requirement: '8.1 (drone telemetry and position)',
    intent: 'When a drone goes quiet its data ages: Delayed, then Stale, then Disconnected',
    preconditions: 'All drones sending',
    actions: 'Drop one drone’s telemetry and watch past the last limit, then restore it',
    expected: 'Every label matches the age of the data at every moment; the marker is not drawn as live; recovery returns to Live',
    validation: 'Each label compared with the tester’s own measure of the data’s age',
    evidence: 'labels seen over time',
    run: async (t) => {
      const { ravi } = await t.room();
      await ravi.mapReady();
      const drone = t.feed.drones[1] ?? t.feed.drones[0];
      await ravi.select(drone.id);
      await ravi.tab('map');
      t.step(`Stop ${drone.name}’s telemetry`);
      await faults.inject('socket-drop', { deviceId: drone.id, value: 100 });
      const seen = new Set<string>();
      const rule = async () => {
        const before = droneAges(t.feed);
        const s = await ravi.screen();
        droneLabels(s).filter((l) => l.id === drone.id).forEach((l) => seen.add(l.label));
        return freshnessBreaks(s, t.feed, freshness.drone, before);
      };
      await t.always('no label contradicts the age of the data', rule, (w) => w.length === 0, 'labels match data age', freshness.drone.staleMaxMs + 3000);
      t.check('the drone was seen as Delayed, Stale and Disconnected in turn', ['delayed', 'stale', 'disconnected'].every((s) => seen.has(s)), 'all three', [...seen]);
      const position = (await ravi.screen()).panel.positionFreshness;
      t.check('the old position is marked as old', position !== 'live', 'not live', position);
      t.step('Restore the telemetry');
      await faults.clear();
      await t.eventually('it reads Live again', async () => droneLabels(await ravi.screen()).filter((l) => l.id === drone.id).map((l) => l.label), (l) => l.length > 0 && l.every((x) => x === 'live'), 'live everywhere', 10_000);
    },
  },
  {
    id: 'L2-08',
    level: 2,
    layer: 3,
    requirement: '8.1 (drone video)',
    intent: 'A frozen picture is never presented as live',
    preconditions: 'Video playing',
    actions: 'Freeze the selected drone’s video, then let it resume',
    expected: 'Soon after the frames stop the tile says it is not live; it says Live again only when frames move',
    validation: 'The tile’s label compared with whether new frames are really arriving',
    evidence: 'labels with the age of the last frame',
    run: async (t) => {
      const { ravi } = await t.room();
      const drone = t.feed.drones[0];
      await ravi.select(drone.id);
      await ravi.tab('map');
      await videoLive(ravi);
      t.step(`Freeze ${drone.name}’s video`);
      await faults.inject('video-freeze', { deviceId: drone.id, seconds: 25 });
      let last = (await readFrame(ravi.page)).count;
      let lastAt = Date.now();
      let longest = 0;
      const wrong: string[] = [];
      await observe(
        async () => {
          const frame = await readFrame(ravi.page);
          if (frame.count !== last) [last, lastAt] = [frame.count, Date.now()];
          // The age when the label was asked for, so a slow screen read is not counted against the app.
          const age = Date.now() - lastAt;
          const label = (await ravi.screen()).video.freshness;
          longest = Math.max(longest, age);
          if (label === 'live' && age > freshness.video.liveMaxMs + limits.videoMarginMs) wrong.push(`labelled live ${(age / 1000).toFixed(1)} s after the last new frame`);
          return wrong.length;
        },
        (n) => n === 0,
        18_000,
      );
      if (longest < freshness.video.liveMaxMs + limits.videoMarginMs) t.unsure.push(`the freeze did not stop the frames (longest gap ${longest} ms), so the rule could not be tried`);
      t.check('the picture is never called live while it is stuck', wrong.length === 0, 'not live', wrong.slice(0, 3));
      t.step('Let the video resume');
      await faults.clear();
      await t.eventually('it plays and reads Live again', async () => (await ravi.screen()).video.freshness, (f) => f === 'live', 'live', 45_000);
    },
  },
  {
    id: 'L2-09',
    level: 2,
    layer: 2,
    requirement: '8.1, 6.6 (a participant goes silent)',
    intent: 'A person whose location stops updating is shown as getting old',
    preconditions: 'The observer in the incident, connected',
    actions: 'Send the observer’s location for a while, then stop sending it',
    expected: 'Live while updating; then Delayed, Stale, Disconnected at the published limits',
    validation: 'The row’s label compared with the time since the last location sent',
    evidence: 'labels with ages',
    run: async (t) => {
      const { ravi, observer } = await t.room();
      const row = async () => (await ravi.screen()).participants.find((p) => p.id === observer.participantId);
      t.step('The observer sends its location');
      let sent = Date.now();
      for (let i = 0; i < 4; i++) {
        await observer.locate(18.562 + i * 0.0002, 73.696);
        sent = Date.now();
        await gesturePause(1000);
      }
      await t.eventually('the location is on Ravi’s screen and Live', row, (p) => p?.freshness === 'live' && p.lat !== null, 'live, with a position');
      t.step('The observer stops sending (it stays connected)');
      const seen = new Set<string>();
      const wrong: string[] = [];
      await observe(
        async () => {
          const before = Date.now() - sent;
          const p = await row();
          const age = Date.now() - sent;
          if (p) seen.add(p.freshness);
          const allowed = allowedStates(age, freshness.participant, before);
          if (p && !allowed.includes(p.freshness as State)) wrong.push(`says ${p.freshness} after ${(age / 1000).toFixed(1)} s of silence (allowed ${allowed.join('/')})`);
          return wrong.length;
        },
        (n) => n === 0,
        freshness.participant.staleMaxMs + 3000,
      );
      t.check('the label always matches how long the person has been silent', wrong.length === 0, 'matches the limits', wrong.slice(0, 3));
      t.check('Delayed, Stale and Disconnected were all shown', ['delayed', 'stale', 'disconnected'].every((s) => seen.has(s)), 'all three', [...seen]);
      const marker = (await ravi.screen()).map.find((m) => m.kind === 'participant' && m.id.includes(observer.participantId));
      t.check('the map marker is not drawn as live', !!marker && marker.freshness !== 'live', 'an old-looking marker', marker?.freshness ?? 'no marker');
    },
  },
  {
    id: 'L2-10',
    level: 2,
    layer: 2,
    requirement: '8.1, 8.3 (the viewer loses connection)',
    intent: 'When your own connection drops, nothing on your screen claims to be live',
    preconditions: 'Priya in her own browser, everything live',
    actions: 'Cut Priya’s network, then restore it',
    expected: 'Drones, video and people stop reading Live; everything recovers',
    validation: 'All freshness labels on Priya’s screen',
    evidence: 'labels while offline',
    run: async (t) => {
      const { users, observer } = await t.room(['Priya'], { Priya: { ownBrowser: true } });
      const priya = users[1];
      await observer.locate(18.562, 73.696);
      await priya.select(t.feed.drones[0].id);
      const live = async () => {
        const s = await priya.screen();
        return [
          ...droneLabels(s).filter((l) => l.label === 'live').map((l) => `${l.id} on the ${l.where}`),
          ...s.participants.filter((p) => p.freshness === 'live').map((p) => `${p.name}'s location`),
          ...(s.video.freshness === 'live' ? ['the video'] : []),
        ];
      };
      await t.eventually('things are live to begin with', live, (l) => l.length > 3, 'several live labels', 30_000);
      t.step('Priya’s network drops');
      await priya.offline(true);
      await t.eventually('nothing claims to be live', live, (l) => l.length === 0, 'no live label', 30_000);
      await t.always('and it stays that way while offline', live, (l) => l.length === 0, 'no live label', 4000);
      t.step('The network returns');
      await priya.offline(false);
      await t.eventually('drones read live again', async () => droneLabels(await priya.screen()).filter((l) => l.label !== 'live').length, (n) => n === 0, 'all live', 30_000);
    },
  },
  {
    id: 'L2-11',
    level: 2,
    layer: 2,
    requirement: '8.1 (Unavailable), FR-3.2',
    intent: 'A removed drone is Unavailable, not silently replaced by another',
    preconditions: 'One extra drone added for this test',
    actions: 'Select the extra drone, then remove it',
    expected: 'The detail still names it, marked Unavailable; no other drone’s data appears under it',
    validation: 'Panel after removal',
    evidence: 'panel state',
    run: async (t) => {
      const { ravi } = await t.room();
      const added = (await faults.addDrone()).body.drone;
      try {
        t.step(`Add ${added.name} and select it`);
        await ravi.id(`device-row-${added.id}`).waitFor();
        await ravi.select(added.id);
        await t.eventually('the new drone is shown', async () => (await ravi.screen()).panel.droneId, (id) => id === added.id, added.id);
        t.step('Remove it');
        await faults.removeDrone(added.id);
        await t.eventually(
          'it reads Unavailable',
          async () => (await ravi.screen()).panel,
          (p) => p.droneId === added.id && p.freshness === 'unavailable',
          'same drone, unavailable',
        );
        const mine = countText([{ text: (await ravi.screen()).video.label }], added.name);
        t.check('the video tile does not show another drone under its name', mine === 1 && (await ravi.screen()).video.freshness === 'unavailable', 'unavailable', (await ravi.screen()).video);
      } finally {
        await faults.removeDrone(added.id).catch(() => undefined);
      }
      await until(() => t.feed.drones.length, Boolean, 1000);
    },
  },
];
