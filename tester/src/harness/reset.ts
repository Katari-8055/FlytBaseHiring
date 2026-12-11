/** Puts the running app into a known state and proves it is ready. */
import { faults } from '../faults/control';
import { get } from '../truth/api';
import type { Feed } from '../truth/feed';
import { waitFor } from './wait';

export async function ready(feed: Feed): Promise<void> {
  await waitFor('backend, simulator and video', () => get('/api/health'), (h) => h.simulator === 'connected' && h.video === 'up', 45_000);
  await waitFor(
    'fresh telemetry from every drone',
    () => feed.drones.map((d) => Math.round(feed.age(d.id))),
    (ages) => ages.length > 1 && ages.every((a) => a < 2500),
    30_000,
  );
}

export async function reset(feed: Feed): Promise<void> {
  await faults.clear();
  await faults.sim('reset');
  await faults.sim('start');
  for (const d of feed.drones) if (feed.latest(d.id, 'video')?.enabled === false) await faults.video('start', d.id);
  await ready(feed);
}
