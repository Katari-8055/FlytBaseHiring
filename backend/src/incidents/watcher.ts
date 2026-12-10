/** Watches how old each drone's telemetry is, using the same rule as the browser. */
import { FRESHNESS_LIMITS, parseTopic } from '@cockpit/protocol';
import type { DroneFreshness } from '@cockpit/protocol';

export interface DroneReading {
  droneId: string;
  freshness: DroneFreshness;
  /** Time inside the oldest of the data used. */
  lastDataAt: string;
}

/** The attributes that carry their own time, and where. */
const TIME_FIELD: Record<string, string> = {
  global_position: 'timestamp',
  heartbeat: 'device_heartbeat_timestamp',
};

export class DroneWatcher {
  /** droneId -> attribute -> newest source time seen. */
  private seen = new Map<string, Map<string, number>>();

  constructor(private orgId: string) {}

  observe(topic: string, payload: unknown): void {
    const parsed = parseTopic(topic);
    if (!parsed || parsed.orgId !== this.orgId) return;
    const field = TIME_FIELD[parsed.attribute];
    const time = field ? (payload as Record<string, unknown> | null)?.[field] : undefined;
    if (typeof time !== 'number' || !Number.isFinite(time)) return;
    const times = this.seen.get(parsed.deviceId) ?? new Map<string, number>();
    times.set(parsed.attribute, Math.max(time, times.get(parsed.attribute) ?? 0));
    this.seen.set(parsed.deviceId, times);
  }

  readings(now: number): DroneReading[] {
    // Only drones report a position; docks send heartbeats only and are not watched.
    const drones = [...this.seen].filter(([, times]) => times.has('global_position'));
    return drones.map(([droneId, times]) => {
      const oldest = Math.min(...times.values());
      const age = now - oldest;
      const freshness: DroneFreshness =
        age <= FRESHNESS_LIMITS.liveMaxMs ? 'live' : age <= FRESHNESS_LIMITS.staleMaxMs ? 'stale' : 'lost';
      return { droneId, freshness, lastDataAt: new Date(oldest).toISOString() };
    });
  }
}
