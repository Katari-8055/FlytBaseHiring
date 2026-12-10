import { create } from 'zustand';
import type {
  AlertPayload,
  AttitudePayload,
  BatteryPayload,
  DeviceInfo,
  DockPayload,
  FlightStatusPayload,
  GlobalPositionPayload,
  HeartbeatPayload,
  TelemetryAttribute,
  VideoPayload,
} from '@cockpit/protocol';
// Both are plain helpers with no state of their own.
import { serverNow } from '../incident/clock';
import { readPosition, sourceTime } from '../incident/droneView';

export interface DeviceData {
  heartbeat?: HeartbeatPayload;
  global_position?: GlobalPositionPayload;
  attitude?: AttitudePayload;
  battery?: BatteryPayload;
  flight_status?: FlightStatusPayload;
  video?: VideoPayload;
  dock?: DockPayload;
}

export interface RigAlert extends AlertPayload {
  id: string;
  deviceId: string;
}

export type TrackPoint = [lon: number, lat: number, asl: number];

const MAX_ALERTS = 20;
const MAX_WARNINGS = 5;
const MAX_TRACK = 2000;

let alertSeq = 0;

export interface TelemetryState {
  devices: DeviceInfo[];
  /** Drones that were taken out of the simulation while this page was open. */
  removed: Record<string, DeviceInfo>;
  /** The latest warnings per drone, kept after the pop-up has gone. */
  warnings: Record<string, RigAlert[]>;
  selectedDeviceId: string | null;
  data: Record<string, DeviceData>;
  /** When each attribute last arrived: arrivedAt[deviceId][attribute], epoch ms. */
  arrivedAt: Record<string, Record<string, number>>;
  track: Record<string, TrackPoint[]>;
  alerts: RigAlert[];
  /** Bumped by panTo(); the map flies to the device when it sees a new seq. */
  panRequest: { deviceId: string; seq: number } | null;
  setDevices: (devices: DeviceInfo[]) => void;
  select: (deviceId: string) => void;
  panTo: (deviceId: string) => void;
  applyPayload: (deviceId: string, attribute: TelemetryAttribute, payload: unknown) => void;
  pushAlert: (deviceId: string, alert: AlertPayload) => void;
  dismissAlert: (id: string) => void;
  reset: () => void;
}

export const useTelemetryStore = create<TelemetryState>((set, get) => ({
  devices: [],
  removed: {},
  warnings: {},
  selectedDeviceId: null,
  panRequest: null,
  data: {},
  arrivedAt: {},
  track: {},
  alerts: [],

  setDevices(devices) {
    const { selectedDeviceId: current, data, arrivedAt, track, devices: before, removed: gone } = get();
    const ids = new Set(devices.map((d) => d.id));
    const removed = Object.fromEntries(
      [...Object.values(gone), ...before.filter((d) => d.type === 'drone')].filter((d) => !ids.has(d.id)).map((d) => [d.id, d]),
    );
    // A removed drone stays selected and reads "unavailable", rather than silently becoming another drone.
    const stillThere = current !== null && (ids.has(current) || current in removed);
    const firstDrone = devices.find((d) => d.type === 'drone')?.id ?? devices[0]?.id ?? null;
    const prune = <T,>(rec: Record<string, T>): Record<string, T> =>
      Object.fromEntries(Object.entries(rec).filter(([id]) => ids.has(id)));
    set({
      devices,
      removed,
      selectedDeviceId: stillThere ? current : firstDrone,
      data: prune(data),
      arrivedAt: prune(arrivedAt),
      track: prune(track),
    });
  },

  select(deviceId) {
    set({ selectedDeviceId: deviceId });
  },

  panTo(deviceId) {
    set({ panRequest: { deviceId, seq: (get().panRequest?.seq ?? 0) + 1 } });
  },

  applyPayload(deviceId, attribute, payload) {
    if (attribute === 'alerts') {
      get().pushAlert(deviceId, payload as AlertPayload);
      return;
    }
    // A delayed message must not overwrite newer data.
    const incoming = sourceTime(attribute, payload);
    const held = sourceTime(attribute, get().data[deviceId]?.[attribute]);
    if (incoming !== null && held !== null && incoming < held) return;

    set((s) => {
      const next: DeviceData = { ...(s.data[deviceId] ?? {}), [attribute]: payload };
      const patch: Partial<TelemetryState> = {
        data: { ...s.data, [deviceId]: next },
        arrivedAt: { ...s.arrivedAt, [deviceId]: { ...s.arrivedAt[deviceId], [attribute]: serverNow() } },
      };
      const p = attribute === 'global_position' ? readPosition(payload) : null;
      if (p) {
        const prev = s.track[deviceId] ?? [];
        const appended = [...prev, [p.longitude, p.latitude, p.elevation ?? 0] as TrackPoint];
        patch.track = { ...s.track, [deviceId]: appended.length > MAX_TRACK ? appended.slice(-MAX_TRACK) : appended };
      }
      return patch;
    });
  },

  pushAlert(deviceId, alert) {
    set((s) => {
      const entry: RigAlert = { ...alert, deviceId, id: `a-${++alertSeq}` };
      const alerts = [...s.alerts, entry];
      const warnings =
        alert.level === 'info'
          ? s.warnings
          : { ...s.warnings, [deviceId]: [...(s.warnings[deviceId] ?? []), entry].slice(-MAX_WARNINGS) };
      return { alerts: alerts.length > MAX_ALERTS ? alerts.slice(-MAX_ALERTS) : alerts, warnings };
    });
  },

  dismissAlert(id) {
    set((s) => ({ alerts: s.alerts.filter((a) => a.id !== id) }));
  },

  reset() {
    set({ devices: [], removed: {}, warnings: {}, selectedDeviceId: null, data: {}, arrivedAt: {}, track: {}, alerts: [], panRequest: null });
  },
}));
