import { useTelemetryStore } from '../store/telemetry.store';
import { useClock } from './clock';
import { buildDroneView, type DroneView } from './droneView';

/** Returns a function that builds the view of any drone from the same moment of data. */
export function useDroneViews(): (droneId: string) => DroneView | null {
  const devices = useTelemetryStore((s) => s.devices);
  const data = useTelemetryStore((s) => s.data);
  const arrivedAt = useTelemetryStore((s) => s.arrivedAt);
  const gone = useTelemetryStore((s) => s.removed);
  const now = useClock((s) => s.now);
  const connected = useClock((s) => s.status === 'connected');
  return (droneId) => {
    const removed = gone[droneId];
    const known = removed ? [...devices, removed] : devices;
    return buildDroneView({ droneId, devices: known, data, arrivedAt, now, connected, removed: !!removed });
  };
}
