import { useDroneViews } from '../incident/useDroneView';
import { useIncidentStore } from '../incident/incident.store';
import { summarise } from '../incident/summary';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';

/** A newcomer's first read: what is in force now, without scrolling through the history. */
export function Summary() {
  const state = useIncidentStore();
  const devices = useTelemetryStore((s) => s.devices);
  const viewOf = useDroneViews();
  const { incident, session } = state;
  if (!session || incident?.status !== 'active') return null;

  const s = summarise({ ...state, selfId: session.participantId });
  const drones = devices.filter((d) => d.type === 'drone').map((d) => viewOf(d.id));
  const live = drones.filter((v) => v?.freshness === 'live').length;
  const warned = drones.filter((v) => v?.ruleWarnings.length).map((v) => `${v!.name}: ${v!.ruleWarnings.at(-1)!.message}`);

  return (
    <details
      className="panel summary"
      data-testid={TESTIDS.summary}
      data-people={s.people}
      data-areas={s.areas.length}
      data-pins={s.pins}
      data-requests={s.openRequests.length}
      data-urgent={s.urgentWaiting}
      data-drones-live={live}
      data-drones-total={drones.length}
    >
      <summary>
        Where things stand: {s.areas.length} area{s.areas.length === 1 ? '' : 's'} in force, {s.openRequests.length} open request
        {s.openRequests.length === 1 ? '' : 's'}
      </summary>
      <ul className="incident-list">
        <li>{incident.location ? `Incident at ${incident.location.lat.toFixed(5)}, ${incident.location.lon.toFixed(5)}` : 'No incident location set yet'}</li>
        <li>{s.people} here now</li>
        <li>
          {live} of {drones.length} drones live
        </li>
        {warned.map((w) => (
          <li key={w} className="incident-error">
            {w}
          </li>
        ))}
        {s.areas.map((a) => (
          <li key={a.id}>
            Area in force: “{a.label}” ({a.createdByName})
          </li>
        ))}
        <li>{s.pins} pins on the map</li>
        {s.openRequests.map((r) => (
          <li key={r.id}>
            {r.status === 'accepted' ? 'Being done' : 'Waiting'}: “{r.text}” ({r.createdByName})
          </li>
        ))}
        {s.urgentWaiting > 0 && <li className="incident-error">{s.urgentWaiting} urgent message(s) waiting for your “Got it”</li>}
      </ul>
    </details>
  );
}
