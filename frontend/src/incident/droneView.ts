/**
 * Everything on screen about one drone is derived here, from that drone's id only.
 * Telemetry is treated as unknown data: any field may be missing or new.
 */
import { brokenRules, type WarningRule } from '@cockpit/protocol';
import { bug } from '../bugs';
import type { DeviceInfo } from '@cockpit/protocol';
import type { DeviceData } from '../store/telemetry.store';
import { liveness, type Freshness } from './freshness';
import { freshnessConfig } from './freshness.config';

export interface Position {
  latitude: number;
  longitude: number;
  height: number | null;
  elevation: number | null;
}

export interface Field {
  key: string;
  value: string;
}

export type Arrivals = Record<string, number>;

export interface DroneView {
  /** Warnings from the configured limits on telemetry values. */
  ruleWarnings: WarningRule[];
  id: string;
  name: string;
  dockName: string | null;
  flightStatus: string | null;
  position: Position | null;
  /** Epoch ms of the last position update. */
  positionAt: number | null;
  ageMs: number | null;
  /** Freshness of the telemetry as a whole. */
  freshness: Freshness;
  positionAgeMs: number | null;
  /** Freshness of the position alone: other data may still arrive when position stops. */
  positionFreshness: Freshness;
  /** The drone was taken out of the simulation. */
  removed: boolean;
  /** Every telemetry value we hold for this drone and its dock. */
  fields: Field[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const pick = (v: unknown, key: string): unknown => (isRecord(v) ? v[key] : undefined);

/**
 * Which drone a map click means, given the entity ids under the pointer, top first.
 * Icons (plain device ids) win over height labels. A parked drone sits under its dock icon.
 */
export function droneForClick(hits: string[], devices: DeviceInfo[]): string | null {
  const icon = hits.find((id) => !id.includes(':'));
  const label = hits.find((id) => id.startsWith('hlabel:'));
  const device = devices.find((d) => d.id === (icon ?? label?.slice('hlabel:'.length)));
  if (!device) return null;
  return device.type === 'drone' ? device.id : (device.droneId ?? null);
}

export function readPosition(payload: unknown): Position | null {
  const p = pick(payload, 'position');
  const latitude = num(pick(p, 'latitude'));
  const longitude = num(pick(p, 'longitude'));
  if (latitude === null || longitude === null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude, height: num(pick(p, 'height')), elevation: num(pick(p, 'elevation')) };
}

/** The time the device produced a payload, for the attributes that carry one. */
export function sourceTime(attribute: string, payload: unknown): number | null {
  if (attribute === 'global_position') return num(pick(payload, 'timestamp'));
  if (attribute === 'heartbeat') return num(pick(payload, 'device_heartbeat_timestamp'));
  return null;
}

/**
 * Age of a drone's telemetry. Uses the time inside the data, because the server
 * replays old values on subscribe. The older of position and heartbeat wins.
 * Only if neither carries a time do we fall back to when something last arrived.
 */
export function telemetryAge(data: DeviceData | undefined, arrivals: Arrivals | undefined, now: number): number | null {
  const stamps = [sourceTime('global_position', data?.global_position), sourceTime('heartbeat', data?.heartbeat)].filter(
    (t): t is number => t !== null,
  );
  if (stamps.length > 0) return Math.max(0, now - Math.min(...stamps));
  // Video state is only sent when it changes, so it says nothing about freshness.
  const arrived = Object.entries(arrivals ?? {}).flatMap(([attribute, at]) => (attribute === 'video' ? [] : [at]));
  return arrived.length > 0 ? Math.max(0, now - Math.max(...arrived)) : null;
}

export function flatten(prefix: string, value: unknown): Field[] {
  if (isRecord(value)) return Object.entries(value).flatMap(([k, v]) => flatten(`${prefix}.${k}`, v));
  let text: string;
  if (value === null || value === undefined) text = '—';
  else if (typeof value === 'number') text = String(Math.round(value * 1e6) / 1e6);
  else if (typeof value === 'object') text = JSON.stringify(value);
  else text = String(value);
  return [{ key: prefix, value: text }];
}

export interface DroneViewInput {
  droneId: string;
  devices: DeviceInfo[];
  data: Record<string, DeviceData>;
  arrivedAt: Record<string, Arrivals>;
  now: number;
  connected: boolean;
  removed?: boolean;
}

export function buildDroneView(input: DroneViewInput): DroneView | null {
  const { droneId, devices, data, arrivedAt, now, connected, removed = false } = input;
  const drone = devices.find((d) => d.id === droneId && d.type === 'drone');
  if (!drone) return null;
  const dock = devices.find((d) => d.id === drone.dockId);
  const own = data[drone.id];
  const ageMs = telemetryAge(own, arrivedAt[drone.id], now);
  const status = pick(own?.flight_status, 'flight_status');
  const position = readPosition(own?.global_position);
  const positionAt = position
    ? (sourceTime('global_position', own?.global_position) ?? arrivedAt[drone.id]?.global_position ?? null)
    : null;
  const positionAgeMs = positionAt === null ? null : Math.max(0, now - positionAt);
  const state = (age: number | null): Freshness => (removed ? 'unavailable' : liveness(age, freshnessConfig.drone, connected));
  const all = (d: DeviceData | undefined, prefix: string) =>
    Object.entries(d ?? {}).flatMap(([attribute, payload]) => flatten(`${prefix}${attribute}`, payload));

  return {
    id: drone.id,
    name: drone.name,
    dockName: dock?.name ?? null,
    flightStatus: typeof status === 'string' ? status : null,
    position,
    positionAt,
    ageMs,
    freshness: state(ageMs),
    positionAgeMs,
    positionFreshness: position ? state(positionAgeMs) : 'unavailable',
    removed,
    // BUG warning_hidden: values past their limits raise nothing on screen.
    ruleWarnings: removed || bug('warning_hidden') ? [] : brokenRules((own ?? {}) as Record<string, unknown>),
    fields: [...all(own, ''), ...(dock ? all(data[dock.id], 'dock/') : [])],
  };
}
