import { limits } from '../config';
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
  const heading = Number.parseFloat(s.panel.heading_deg);
  const yaws = feed.samples(droneId, 'attitude').slice(-8).map((x) => Math.round(x.payload?.yaw));
  need(Number.isNaN(heading) || yaws.some((y) => Math.abs(((heading - y + 540) % 360) - 180) <= 3), `compass ${heading} not among ${yaws}`);
  need(s.video.droneId === droneId, `video tile is for ${s.video.droneId}`);
  need(s.video.label.includes(drone.name), `video label "${s.video.label}"`);
  return wrong;
}

/** The freshness rule: what the age of the data allows the screen to say. */
export function freshnessBreak(label: string, ageMs: number): string | null {
  if (label === 'live' && ageMs > limits.liveMaxMs + limits.marginMs) return `labelled live with data ${Math.round(ageMs / 1000)} s old`;
  if (label !== 'lost' && ageMs > limits.staleMaxMs + limits.marginMs) return `labelled ${label} with data ${Math.round(ageMs / 1000)} s old`;
  return null;
}

/** Applies the rule to every place a drone's freshness is shown. */
export function freshnessBreaks(s: Screen, feed: Feed): string[] {
  const shown = [
    ...s.rows.map((r) => ({ where: 'device list', id: r.id, label: r.freshness })),
    ...s.map.filter((m) => m.kind === 'drone' && m.freshness).map((m) => ({ where: 'map', id: m.id, label: m.freshness! })),
    ...(s.panel.droneId && s.panel.freshness ? [{ where: 'panel', id: s.panel.droneId, label: s.panel.freshness }] : []),
  ];
  return shown.flatMap(({ where, id, label }) => {
    const broken = freshnessBreak(label, feed.age(id));
    return broken ? [`${id} on the ${where} ${broken}`] : [];
  });
}
