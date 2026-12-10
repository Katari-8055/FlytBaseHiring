import { freshnessBreaks, nearAny, sameDrone } from '../checks/level2';
import { limits } from '../config';
import { faults } from '../faults/control';
import { observe, until, waitFor } from '../harness/wait';
import { judge } from '../judge';
import { difference, readFrame, type Frame } from '../screen/video';
import { Publisher } from '../truth/publisher';
import type { User } from '../users/user';
import type { Context } from './context';
import type { Scenario } from './types';

/** After selecting a drone, everything on screen must come to be about it, and stay so. */
async function showsDrone(t: Context, user: User, droneId: string, when: string): Promise<void> {
  const wrong = async () => sameDrone(await user.screen(), t.feed, droneId);
  const name = `${when}: name, dock, position, compass and video label are all ${droneId}'s`;
  if (await t.eventually(name, wrong, (w) => w.length === 0, 'nothing from another drone', 8000)) {
    await t.always(`${when}: ${droneId} stays consistent`, wrong, (w) => w.length === 0, 'nothing from another drone', 1500);
  }
  const url: string | undefined = t.feed.latest(droneId, 'video')?.url;
  if (url) {
    await t.eventually(`${when}: the video stream being played is ${droneId}'s`, () => user.videoRequests.at(-1) ?? '', (last) => last === url, url, 8000);
  }
}

const videoStatus = async (user: User) => (await user.screen()).video.status;

/** A few pictures over time. */
async function pictures(user: User, forMs: number): Promise<Frame[]> {
  const frames: Frame[] = [];
  await observe(async () => frames.push(await readFrame(user.page)), () => true, forMs, 600);
  return frames;
}

const moving = (frames: Frame[]) => {
  const first = frames.find((f) => f.grey);
  return !!first && frames.some((f) => f.grey && f.count !== first.count && difference(f.grey, first.grey!) > 0.2);
};

export const level2: Scenario[] = [
  {
    id: 'L2-01', level: 2, layer: 1,
    intent: 'The label, numbers, position and video on screen belong to the same drone',
    preconditions: 'One drone flying so the drones differ', actions: 'Select every drone in turn',
    expected: 'Everything shown is the selected drone’s, including the stream',
    validation: 'Screen against the tester’s own telemetry', evidence: 'Mismatch list, screenshots',
    async run(t) {
      const { users: [ravi] } = await t.room('Ravi');
      await ravi.mapReady();
      await faults.command('drone-2', 'takeoff');
      for (const id of ['drone-2', 'drone-3', 'drone-4', 'drone-1', 'drone-2']) {
        t.step(`Ravi selects ${id}`);
        await ravi.select(id);
        await showsDrone(t, ravi, id, `after selecting ${id}`);
      }
    },
  },
  {
    id: 'L2-02', level: 2, layer: 1,
    intent: 'Switching drones quickly leaves everything on the last one chosen',
    preconditions: 'Inside', actions: 'Ten switches with no pause',
    expected: 'Panel and video are the last drone’s',
    validation: 'Screen against telemetry', evidence: 'Mismatch list',
    async run(t) {
      const { users: [ravi] } = await t.room('Ravi');
      await ravi.mapReady();
      t.step('Ravi switches drones ten times quickly, ending on drone 3');
      for (const n of [2, 3, 4, 1, 3, 2, 4, 2, 1, 3]) await ravi.select(`drone-${n}`);
      await showsDrone(t, ravi, 'drone-3', 'after ten quick switches');
    },
  },
  {
    id: 'L2-03', level: 2, layer: 1,
    intent: 'The map marker is where the drone says it is',
    preconditions: 'Inside', actions: 'Compare parked, then while one drone flies',
    expected: `Within ${limits.mapToleranceM} m of a position the drone reported moments before`,
    validation: 'Map entity coordinates against telemetry', evidence: 'Distances, screenshot',
    async run(t) {
      const { users: [ravi] } = await t.room('Ravi');
      await ravi.mapReady();
      const astray = async () => {
        const s = await ravi.screen();
        return t.feed.drones.flatMap((d) => {
          const marker = s.map.find((m) => m.id === d.id);
          const near = marker && nearAny({ latitude: marker.lat, longitude: marker.lon }, t.feed.recentPositions(d.id));
          return near ? [] : [`${d.id} marker ${marker?.lat},${marker?.lon}`];
        });
      };
      t.step('Compare every marker with its drone');
      await t.eventually('parked drones are drawn where they report', astray, (a) => a.length === 0, 'all within tolerance');
      t.step('Drone 1 takes off and flies');
      await faults.command('drone-1', 'takeoff');
      await until(() => t.feed.latest('drone-1', 'global_position')?.speed?.horizontal ?? 0, (v) => v > 1, 40_000);
      await t.always('markers keep up while a drone flies', astray, (a) => a.length === 0, 'all within tolerance', 6000);
    },
  },
  {
    id: 'L2-04', level: 2, layer: 2,
    intent: 'A telemetry field the app has never seen still appears',
    preconditions: 'Simulator paused', actions: 'Publish a position with a new field',
    expected: 'The new field and its value are listed', validation: 'All-telemetry list', evidence: 'Field list',
    async run(t) {
      const { users: [ravi] } = await t.room('Ravi');
      await ravi.mapReady();
      const last = t.feed.latest('drone-1', 'global_position');
      await faults.sim('stop');
      const publisher = await Publisher.connect();
      try {
        const field = `qa_probe_${Date.now()}`;
        t.step('Drone 1 reports a field nobody planned for');
        publisher.send('drone-1', 'global_position', { ...last, [field]: 4321, timestamp: t.feed.now() });
        const shown = async () => (await ravi.screen()).panel.fields[`global_position.${field}`];
        await t.eventually('the new field appears with its value', shown, (v) => v === '4321', '4321', 8000);
      } finally {
        publisher.close();
        await faults.sim('start');
      }
    },
  },
  {
    id: 'L2-05', level: 2, layer: 2,
    intent: 'A missing telemetry field does not break the screen',
    preconditions: 'Simulator paused', actions: 'Publish battery and position with fields removed',
    expected: 'Unknown values show as unknown; the app keeps working', validation: 'Panel text, page errors', evidence: 'Panel, console',
    async run(t) {
      const { users: [ravi] } = await t.room('Ravi');
      await ravi.mapReady();
      await faults.sim('stop');
      const publisher = await Publisher.connect();
      try {
        t.step('Drone 1 reports battery without a percentage and no latitude');
        publisher.send('drone-1', 'battery', { voltage: 22 });
        publisher.send('drone-1', 'global_position', { position: { longitude: 73.7 }, timestamp: t.feed.now() });
        const battery = async () => (await ravi.screen()).panel.battery;
        await t.eventually('a missing battery reads as unknown', battery, (v) => !/\d|NaN|undefined/.test(v), 'no number', 8000);
        await ravi.select('drone-2');
        await t.eventually('the app still responds', async () => (await ravi.screen()).panel.droneId, (d) => d === 'drone-2', 'drone-2', 5000);
        await ravi.select('drone-1');
        await t.eventually('a missing position is not shown as a number', async () => (await ravi.screen()).panel.lat, (v) => v === null, 'no latitude', 5000);
      } finally {
        publisher.close();
        await faults.sim('start');
      }
    },
  },
  {
    id: 'L2-06', level: 2, layer: 3,
    intent: 'The video really plays, and really changes when I pick another drone',
    preconditions: 'Video running', actions: 'Watch drone 1, then drone 2',
    expected: 'Frames keep changing; the second picture differs from the first',
    validation: 'Sampled frames and the stream requested', evidence: 'Frame differences, screenshots',
    async run(t) {
      const { users: [ravi] } = await t.room('Ravi');
      await ravi.select('drone-1');
      await t.must('drone 1 video reaches live', () => videoStatus(ravi), (s) => s === 'live', 'live', 45_000);
      t.step('Ravi watches drone 1');
      const first = await pictures(ravi, 3000);
      t.check('drone 1 frames change over time', moving(first), 'a moving picture', first.map((f) => f.count));
      t.attach('video-drone-1.png', await ravi.page.screenshot());
      t.step('Ravi switches to drone 2');
      await ravi.select('drone-2');
      await showsDrone(t, ravi, 'drone-2', 'after switching video');
      await t.must('drone 2 video reaches live', () => videoStatus(ravi), (s) => s === 'live', 'live', 45_000);
      const second = await pictures(ravi, 3000);
      t.check('drone 2 frames change over time', moving(second), 'a moving picture', second.map((f) => f.count));
      const differences = second.flatMap((b) => first.flatMap((a) => (a.grey && b.grey ? [difference(a.grey, b.grey)] : [])));
      const closest = Number(Math.min(...differences).toFixed(1));
      t.notes.push(`closest picture difference between the two drones: ${closest}`);
      // The sample clips are very different scenes; near-identical pictures cannot be decided by a rule.
      if (closest >= 8) t.check('the picture changed with the drone', true, 'different footage', closest);
      else {
        const verdict = await judge.ask('Are these two drone views the same footage?', await ravi.page.screenshot());
        if (verdict === 'unsure') t.unsure.push(`the two pictures differ by only ${closest}`);
        else t.check('the picture changed with the drone', verdict === 'no', 'different footage', closest);
      }
    },
  },
  {
    id: 'L2-07', level: 2, layer: 2,
    intent: 'An older message never replaces newer data',
    preconditions: 'Simulator paused', actions: 'Publish a newer position, then an older one',
    expected: 'The newer position stays', validation: 'Panel and map position', evidence: 'Positions',
    async run(t) {
      const { users: [ravi] } = await t.room('Ravi');
      await ravi.mapReady();
      const last = t.feed.latest('drone-1', 'global_position');
      await faults.sim('stop');
      const publisher = await Publisher.connect();
      try {
        const at = (shift: number, timestamp: number) => ({ ...last, position: { ...last.position, latitude: last.position.latitude + shift }, timestamp });
        const newer = at(0.001, t.feed.now());
        const expected = String(newer.position.latitude);
        const shows = (lat: number | null) => lat !== null && Math.abs(lat - newer.position.latitude) < 1e-5;
        t.step('A newer position arrives, then a 5 s older one');
        publisher.send('drone-1', 'global_position', newer);
        await t.must('the newer position shows', async () => (await ravi.screen()).panel.lat, shows, expected, 8000);
        publisher.send('drone-1', 'global_position', at(-0.001, newer.timestamp - 5000));
        await t.always('the older position does not replace it', async () => (await ravi.screen()).panel.lat, shows, expected);
        const mapLat = async () => (await ravi.screen()).map.find((m) => m.id === 'drone-1')?.lat ?? null;
        await t.always('the map keeps the newer position', mapLat, shows, expected, 1000);
      } finally {
        publisher.close();
        await faults.sim('start');
      }
    },
  },
  {
    id: 'L2-08', level: 2, layer: 2,
    intent: 'Old data is never shown as healthy',
    preconditions: 'All drones live', actions: 'Pause all telemetry for 14 s, then resume',
    expected: 'Over 3 s old is not LIVE, over 10 s is LOST, everywhere; LIVE again after',
    validation: 'Every badge against the age of the tester’s own data', evidence: 'Badge and age',
    async run(t) {
      const { users: [ravi] } = await t.room('Ravi');
      await ravi.mapReady();
      const rows = async () => (await ravi.screen()).rows.map((r) => r.freshness);
      await t.must('all drones start live', rows, (f) => f.length > 1 && f.every((x) => x === 'live'), 'all live');
      t.step('All telemetry stops');
      await faults.sim('stop');
      try {
        const broken = async () => freshnessBreaks(await ravi.screen(), t.feed);
        await t.always('no badge claims more than the data allows', broken, (b) => b.length === 0, 'no broken badge', limits.staleMaxMs + 4000);
      } finally {
        await faults.sim('start');
      }
      t.step('Telemetry returns');
      await waitFor('telemetry back', () => t.feed.age('drone-1'), (a) => a < 2000, 20_000);
      await t.eventually('drones read live again', rows, (f) => f.every((x) => x === 'live'), 'all live');
    },
  },
];
