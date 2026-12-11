/** Everything marked on the map: pins and areas, with who, when, where and about what. */
import type { Area, GeoPoint } from '@cockpit/protocol';
import { areaStatus, useIncidentStore } from '../incident/incident.store';
import { areaCentre } from '../incident/geometry';
import { TESTIDS } from '../testids';
import { useDroneName } from './MessageList';

const at = (p: GeoPoint) => `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;
const time = (iso: string) => new Date(iso).toLocaleTimeString();

function AreaRow({ area }: { area: Area }) {
  const setMode = useIncidentStore((s) => s.setMode);
  const droneName = useDroneName();
  const status = areaStatus(area);
  const centre = areaCentre(area);
  return (
    <li
      className={status === 'replaced' ? 'area-replaced' : undefined}
      data-testid={TESTIDS.areaRow}
      data-area-id={area.id}
      data-area-status={status}
      data-author-id={area.createdBy}
      data-lat={centre.lat}
      data-lon={centre.lon}
    >
      <div className="incident-row">
        <span className="incident-name">
          <span className={`pill ${status === 'current' ? 'area-current-pill' : ''}`}>{status === 'current' ? 'area' : 'REPLACED'}</span>{' '}
          <span className="area-label">{area.label}</span>
          {area.version > 1 && <span className="muted"> v{area.version}</span>}
        </span>
        {status === 'current' && (
          <button
            type="button"
            className="btn btn-small"
            data-testid={TESTIDS.areaReplace}
            title="Draw the new boundary; this one is marked replaced"
            onClick={() => setMode({ kind: 'area', shape: area.shape, points: [], replacesId: area.id })}
          >
            Replace
          </button>
        )}
      </div>
      <div className="muted">
        {area.createdByName} · {time(area.createdAt)} · {at(centre)}
        {area.droneId && ` · about ${droneName(area.droneId)}`}
      </div>
    </li>
  );
}

export function PinList() {
  const incident = useIncidentStore((s) => s.incident);
  const pins = useIncidentStore((s) => s.pins);
  const areas = useIncidentStore((s) => s.areas);
  const droneName = useDroneName();
  if (incident?.status !== 'active') return null;

  return (
    <section className="panel pin-panel" data-testid={TESTIDS.pinList} data-count={pins.length}>
      <h2>Marked on the map ({pins.length + areas.length})</h2>
      {incident.location && (
        <p className="muted" data-testid={TESTIDS.incidentLocation} data-lat={incident.location.lat} data-lon={incident.location.lon}>
          Incident at {at(incident.location)} · set by {incident.location.setByName} {time(incident.location.at)}
        </p>
      )}
      <ul className="incident-list">
        {[...areas].reverse().map((a) => (
          <AreaRow key={a.id} area={a} />
        ))}
        {pins.map((p) => (
          <li key={p.id} data-testid={TESTIDS.pinRow} data-pin-id={p.id} data-author-id={p.createdBy} data-drone-id={p.droneId ?? undefined} data-lat={p.lat} data-lon={p.lon}>
            <div className="incident-name">
              <span className="pill">{p.category ?? (p.droneId ? 'thing' : 'place')}</span> <span className="pin-label">{p.note}</span>
            </div>
            <div className="muted">
              {p.createdByName} · {time(p.createdAt)} · {at(p)}
              {p.droneId && ` · about ${droneName(p.droneId)}`}
            </div>
            {p.photo && <img className="photo-thumb" src={p.photo} alt={`Photo: ${p.note}`} data-testid={TESTIDS.pinPhotoThumb} />}
          </li>
        ))}
        {pins.length + areas.length === 0 && <li className="muted">Nothing marked yet</li>}
      </ul>
    </section>
  );
}
