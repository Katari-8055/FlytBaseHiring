/** Watches drone telemetry as it is delivered: its age, flight state, position and warnings. */
import { FRESHNESS_CONFIG, brokenRules, freshnessFromAge, parseTopic } from '@cockpit/protocol';
import type { Freshness, GeoPoint } from '@cockpit/protocol';

export interface DroneReading {
  droneId: string;
  freshness: Freshness;
  /** Time inside the oldest of the data used. */
  lastDataAt: string;
}

export type DroneActivity =
  | { type: 'drone_flight'; payload: { droneId: string; status: string; previous: string } }
  | { type: 'drone_alert'; payload: { droneId: string; level: string; code: string; message: string } };

/** The attributes that carry their own time, and where. */
const TIME_FIELD: Record<string, string> = {
  global_position: 'timestamp',
  heartbeat: 'device_heartbeat_timestamp',
};

const record = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});

export class DroneWatcher {
  /** droneId -> attribute -> newest source time seen. */
  private seen = new Map<string, Map<string, number>>();
  private flight = new Map<string, string>();
  private positions = new Map<string, GeoPoint>();
  private removed = new Set<string>();
  /** droneId -> latest payload by attribute, and the warning rules currently broken. */
  private latest = new Map<string, Record<string, unknown>>();
  private broken = new Map<string, Set<string>>();

  constructor(
    private orgId: string,
    private onActivity: (activity: DroneActivity) => void = () => undefined,
  ) {}

  observe(topic: string, payload: unknown): void {
    const parsed = parseTopic(topic);
    if (!parsed || parsed.orgId !== this.orgId) return;
    const { deviceId, attribute } = parsed;
    const body = record(payload);

    if (attribute === 'alerts') {
      this.onActivity({
        type: 'drone_alert',
        payload: { droneId: deviceId, level: String(body.level ?? 'info'), code: String(body.code ?? ''), message: String(body.message ?? '') },
      });
      return;
    }
    this.warn(deviceId, attribute, body);
    if (attribute === 'flight_status' && typeof body.flight_status === 'string') {
      const previous = this.flight.get(deviceId);
      this.flight.set(deviceId, body.flight_status);
      if (previous && previous !== body.flight_status) {
        this.onActivity({ type: 'drone_flight', payload: { droneId: deviceId, status: body.flight_status, previous } });
      }
    }
    if (attribute === 'global_position') {
      const p = record(body.position);
      if (typeof p.latitude === 'number' && typeof p.longitude === 'number') {
        this.positions.set(deviceId, { lat: p.latitude, lon: p.longitude });
      }
    }
    const field = TIME_FIELD[attribute];
    const time = field ? body[field] : undefined;
    if (typeof time !== 'number' || !Number.isFinite(time)) return;
    const times = this.seen.get(deviceId) ?? new Map<string, number>();
    times.set(attribute, Math.max(time, times.get(attribute) ?? 0));
    this.seen.set(deviceId, times);
    this.removed.delete(deviceId);
  }

  /** One history entry each time a configured limit is newly crossed. */
  private warn(droneId: string, attribute: string, body: Record<string, unknown>): void {
    const data = { ...this.latest.get(droneId), [attribute]: body };
    this.latest.set(droneId, data);
    const now = brokenRules(data);
    const before = this.broken.get(droneId);
    for (const rule of now) {
      if (before?.has(rule.code)) continue;
      this.onActivity({ type: 'drone_alert', payload: { droneId, level: rule.level, code: rule.code, message: rule.message } });
    }
    this.broken.set(droneId, new Set(now.map((r) => r.code)));
  }

  /** A drone taken out of the simulation is unavailable, not merely silent. */
  remove(droneId: string): void {
    if (this.seen.has(droneId)) this.removed.add(droneId);
  }

  positionOf(droneId: string): GeoPoint | null {
    return this.positions.get(droneId) ?? null;
  }

  readings(now: number): DroneReading[] {
    // Only drones report a position; docks send heartbeats only and are not watched.
    const drones = [...this.seen].filter(([, times]) => times.has('global_position'));
    return drones.map(([droneId, times]) => {
      const oldest = Math.min(...times.values());
      const freshness = this.removed.has(droneId) ? 'unavailable' : freshnessFromAge(now - oldest, FRESHNESS_CONFIG.drone);
      return { droneId, freshness, lastDataAt: new Date(oldest).toISOString() };
    });
  }
}
