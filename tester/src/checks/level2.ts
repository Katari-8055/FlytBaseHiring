/** Rules that compare the screen with the data. */
import { limits, type Limits3 } from '../config';
import type { Screen } from '../screen/read';
import type { Feed } from '../truth/feed';

export function metres(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = Math.PI / 180;
  const x = (b.longitude - a.longitude) * rad * Math.cos(((a.latitude + b.latitude) / 2) * rad);
  const y = (b.latitude - a.latitude) * rad;
  return Math.hypot(x, y) * 6_371_000;
}

export const nearAny = (point: { latitude: number; longitude: number }, truth: { latitude: number; longitude: number }[]) =>
  truth.some((t) => metres(point, t) <= limits.mapToleranceM);

/** Everything on screen about the selected drone must belong to that drone. Returns what does not. */
export function sameDrone(s: Screen, feed: Feed, droneId: string): string[] {
  const drone = feed.drones.find((d) => d.id === droneId)!;
  const dock = feed.devices.find((d) => d.id === drone.dockId);
  const wrong: string[] = [];
  const need = (ok: boolean, message: string) => ok || wrong.push(message);
  need(s.panel.droneId === droneId, `panel is for ${s.panel.droneId}`);
  need(s.panel.heading.includes(drone.name), `panel heading "${s.panel.heading}"`);
  need(s.panel.shownId === droneId, `panel id row "${s.panel.shownId}"`);
  need(!dock || s.panel.dock === dock.name, `dock "${s.panel.dock}", expected "${dock?.name}"`);
  need(
    s.panel.lat !== null && s.panel.lon !== null && nearAny({ latitude: s.panel.lat, longitude: s.panel.lon }, feed.recentPositions(droneId)),
    `position ${s.panel.lat},${s.panel.lon} was not reported by ${droneId}`,
  );
  const compass = Number.parseFloat(s.panel.compass);
  const yaws = feed.samples(droneId, 'attitude').slice(-8).map((x) => Math.round(x.payload?.yaw));
  need(Number.isNaN(compass) || yaws.some((y) => Math.abs(((compass - y + 540) % 360) - 180) <= 3), `compass ${compass} not among ${yaws}`);
  need(s.video.droneId === droneId, `video tile is for ${s.video.droneId}`);
  need(s.video.label.includes(drone.name), `video label "${s.video.label}"`);
  return wrong;
}

export type State = 'live' | 'delayed' | 'stale' | 'disconnected';

/** The meaning of the published limits, applied by the tester itself. */
export const stateFor = (ageMs: number, l: Limits3): State =>
  ageMs <= l.liveMaxMs ? 'live' : ageMs <= l.delayedMaxMs ? 'delayed' : ageMs <= l.staleMaxMs ? 'stale' : 'disconnected';

/**
 * Every label that data may carry when its age was somewhere from one value to the other (the screen was read
 * at some moment in between), allowing a margin for screens and clocks.
 */
export function allowedStates(ageMs: number, l: Limits3, otherAgeMs = ageMs): State[] {
  const order: State[] = ['live', 'delayed', 'stale', 'disconnected'];
  const youngest = Math.max(0, Math.min(ageMs, otherAgeMs) - limits.marginMs);
  const oldest = Math.max(ageMs, otherAgeMs) + limits.marginMs;
  return order.slice(order.indexOf(stateFor(youngest, l)), order.indexOf(stateFor(oldest, l)) + 1);
}

/** How old each drone's data is now. Take it before reading a screen. */
export const droneAges = (feed: Feed): Map<string, number> => new Map(feed.drones.map((d) => [d.id, feed.age(d.id)]));

/** Every place on screen where a drone's freshness is shown. */
export function droneLabels(s: Screen): { where: string; id: string; label: string }[] {
  return [
    ...s.rows.map((r) => ({ where: 'device list', id: r.id, label: r.freshness })),
    ...s.map.filter((m) => m.kind === 'drone' && m.freshness).map((m) => ({ where: 'map', id: m.id, label: m.freshness! })),
    ...(s.panel.droneId && s.panel.freshness ? [{ where: 'panel', id: s.panel.droneId, label: s.panel.freshness }] : []),
  ];
}

export function freshnessBreaks(s: Screen, feed: Feed, l: Limits3, before: Map<string, number>): string[] {
  return droneLabels(s).flatMap(({ where, id, label }) => {
    const age = feed.age(id);
    const allowed = allowedStates(age, l, before.get(id));
    return allowed.includes(label as State) ? [] : [`${id} on the ${where} says ${label} with data ${(age / 1000).toFixed(1)} s old (allowed: ${allowed.join('/')})`];
  });
}
