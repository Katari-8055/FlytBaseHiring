import type { DeviceInfo } from '@cockpit/protocol';
import { FRESHNESS_LABEL } from '../incident/freshness';
import { useDroneViews } from '../incident/useDroneView';
import { useTelemetryStore } from '../store/telemetry.store';
import { deviceRowTestId } from '../testids';

/** One row per drone, with its dock folded in: this is what an operator thinks of as "a site". */
export function DeviceList() {
  const devices = useTelemetryStore((s) => s.devices);
  const selected = useTelemetryStore((s) => s.selectedDeviceId);
  const select = useTelemetryStore((s) => s.select);
  const panTo = useTelemetryStore((s) => s.panTo);
  const data = useTelemetryStore((s) => s.data);
  const docks = new Map<string, DeviceInfo>(devices.filter((d) => d.type === 'dock').map((d) => [d.id, d]));
  const removed = useTelemetryStore((s) => s.removed);
  const drones = [...devices.filter((d) => d.type === 'drone'), ...Object.values(removed)];
  const viewOf = useDroneViews();

  return (
    <section className="panel">
      <h2>Devices</h2>
      <ul className="device-list">
        {drones.map((drone) => {
          const dock = drone.dockId ? docks.get(drone.dockId) : undefined;
          const dd = data[drone.id];
          const dockData = dock ? data[dock.id] : undefined;
          const flight = dd?.flight_status?.flight_status;
          const dockStatus = dockData?.dock?.status;
          const view = viewOf(drone.id);
          const freshness = view?.freshness ?? 'unavailable';
          const broken = view?.ruleWarnings ?? [];
          const worst = broken.find((w) => w.level === 'critical') ?? broken[0];
          return (
            <li
              key={drone.id}
              data-testid={deviceRowTestId(drone.id)}
              data-drone-id={drone.id}
              data-freshness={freshness}
              data-warning={worst?.level}
              data-selected={selected === drone.id}
              className={`device-row ${selected === drone.id ? 'selected' : ''}`}
              role="button"
              tabIndex={0}
              aria-pressed={selected === drone.id}
              onClick={() => {
                select(drone.id);
                panTo(drone.id);
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                e.currentTarget.click();
              }}
            >
              <div className="device-main">
                <span className="device-name">{drone.name}</span>
                {dock && <span className="device-sub">{dock.name}</span>}
              </div>
              <div className="device-pills">
                <span className={`pill fresh-${freshness}`}>{FRESHNESS_LABEL[freshness]}</span>
                {worst && <span className={`pill pill-warn-${worst.level}`}>{worst.message}</span>}
                {dock && <span className={`pill pill-${dockStatus ?? 'unknown'}`}>dock {dockStatus ?? '—'}</span>}
                <span className={`pill pill-${flight ?? 'unknown'}`}>{flight ?? '—'}</span>
              </div>
            </li>
          );
        })}
        {drones.length === 0 && <li className="muted">No drones yet — add one from the control dashboard</li>}
      </ul>
    </section>
  );
}
