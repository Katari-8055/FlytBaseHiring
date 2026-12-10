import { useIncidentStore } from '../incident/incident.store';
import { TESTIDS } from '../testids';
import { useDroneName } from './MessageList';

export function PinList() {
  const incident = useIncidentStore((s) => s.incident);
  const pins = useIncidentStore((s) => s.pins);
  const droneName = useDroneName();
  if (!incident) return null;

  return (
    <section className="panel pin-panel" data-testid={TESTIDS.pinList} data-count={pins.length}>
      <h2>Pins ({pins.length})</h2>
      <ul className="incident-list">
        {pins.map((p) => (
          <li
            key={p.id}
            data-testid={TESTIDS.pinRow}
            data-pin-id={p.id}
            data-author-id={p.createdBy}
            data-drone-id={p.droneId ?? undefined}
            data-lat={p.lat}
            data-lon={p.lon}
          >
            <div className="incident-name">
              {p.category && <span className="pill">{p.category}</span>} {p.note}
              {p.droneId && <span className="pill">{droneName(p.droneId)}</span>}
            </div>
            <div className="muted">
              {p.createdByName} · {new Date(p.createdAt).toLocaleTimeString()}
            </div>
          </li>
        ))}
        {pins.length === 0 && <li className="muted">No pins yet</li>}
      </ul>
    </section>
  );
}
