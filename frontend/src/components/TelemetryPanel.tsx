import { useRef } from 'react';
import { bug } from '../bugs';
import { useClock } from '../incident/clock';
import { FRESHNESS_LABEL, agoText, type Freshness } from '../incident/freshness';
import { useVideoState } from '../incident/video.store';
import { useIncidentStore } from '../incident/incident.store';
import { MessageList } from './MessageList';
import { useDroneViews } from '../incident/useDroneView';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';

const WIND_DIRS = ['N/A', 'calm', 'N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

function fmt(v: unknown, unit: string, digits = 1): string {
  return typeof v !== 'number' || !Number.isFinite(v) ? '—' : `${v.toFixed(digits)} ${unit}`;
}

function windLabel(dir: unknown): string {
  return typeof dir === 'number' ? (WIND_DIRS[dir + 1] ?? '') : '';
}

function Part({ label, testid, freshness }: { label: string; testid: string; freshness: Freshness }) {
  return (
    <span className={`pill fresh-${freshness}`} data-testid={testid} data-freshness={freshness}>
      {label}: {FRESHNESS_LABEL[freshness]}
    </span>
  );
}

/** Everything about the selected drone. All of it comes from that one drone's data. */
export function TelemetryPanel() {
  const selected = useTelemetryStore((s) => s.selectedDeviceId);
  const devices = useTelemetryStore((s) => s.devices);
  const data = useTelemetryStore((s) => s.data);
  const connected = useClock((s) => s.status === 'connected');
  const viewOf = useDroneViews();
  const video = useVideoState();
  const warnings = useTelemetryStore((s) => s.warnings);
  const session = useIncidentStore((s) => s.session);
  const messages = useIncidentStore((s) => s.messages);
  const participants = useIncidentStore((s) => s.participants);

  const gone = useTelemetryStore((s) => (selected ? s.removed[selected] : undefined));

  const device = devices.find((d) => d.id === selected) ?? gone;
  const droneId = device?.type === 'drone' ? device.id : device?.droneId;
  const looked = useRef<{ now?: string; before?: string }>({});
  if (droneId !== looked.current.now) looked.current = { before: looked.current.now, now: droneId };

  let dataId = droneId;
  let view = droneId ? viewOf(droneId) : null;
  // BUG wrong_drone_data: after a switch, the new drone's heading sits over the previous drone's data.
  const old = bug('wrong_drone_data') && looked.current.before ? viewOf(looked.current.before) : null;
  if (view && old) {
    dataId = old.id;
    view = { ...old, id: view.id, name: view.name };
  }
  const drone = dataId ? data[dataId] : undefined;
  const dockId = devices.find((d) => d.id === dataId)?.dockId;
  const wind = dockId ? data[dockId]?.dock?.weather?.wind : undefined;
  const pos = drone?.global_position;
  const status = view?.flightStatus ?? 'unknown';

  const rows: Array<{ label: string; value: string; testid: string }> = [
    { label: 'Battery', value: fmt(drone?.battery?.percent, '%', 0), testid: TESTIDS.telemetryBattery },
    { label: 'Altitude RLT', value: fmt(pos?.position?.height, 'm'), testid: TESTIDS.telemetryAltRlt },
    { label: 'Altitude AGL', value: fmt(pos?.position?.height, 'm'), testid: TESTIDS.telemetryAltAgl },
    { label: 'Altitude ASL', value: fmt(pos?.position?.elevation, 'm'), testid: TESTIDS.telemetryAltAsl },
    { label: 'H-Speed', value: fmt(pos?.speed?.horizontal, 'm/s'), testid: TESTIDS.telemetryHSpeed },
    { label: 'V-Speed', value: fmt(pos?.speed?.vertical, 'm/s'), testid: TESTIDS.telemetryVSpeed },
    { label: 'Heading', value: fmt(drone?.attitude?.yaw, '°', 0), testid: TESTIDS.telemetryHeading },
    {
      label: 'Wind',
      value: typeof wind?.speed === 'number' ? `${windLabel(wind.direction)} ${wind.speed.toFixed(1)} m/s` : '—',
      testid: TESTIDS.telemetryWind,
    },
    { label: 'Dist. from home', value: fmt(pos?.home_position?.distance, 'm', 0), testid: TESTIDS.telemetryHomeDistance },
  ];

  return (
    <section
      className="panel drone-panel"
      data-testid={TESTIDS.dronePanel}
      data-drone-id={view?.id}
      data-freshness={view?.freshness}
      data-position-freshness={view?.positionFreshness}
      data-age-ms={view?.ageMs ?? undefined}
      data-flight-status={view?.flightStatus ?? undefined}
      data-lat={view?.position?.latitude}
      data-lon={view?.position?.longitude}
    >
      <h2 className="panel-title">
        <span>Drone Telemetry{view ? ` · ${view.name}` : ''}</span>
        <span data-testid={TESTIDS.statusFlight} className={`pill pill-${status}`}>
          {status}
        </span>
      </h2>

      {view && (
        <>
          {view.removed && (
            <p className="incident-error" role="status">
              This drone was removed from the simulation. Its information is no longer available.
            </p>
          )}
          <div className="drone-freshness">
            <Part label="Telemetry" testid={TESTIDS.droneFreshness} freshness={view.freshness} />
            <Part label="Position" testid={TESTIDS.dronePartPosition} freshness={view.positionFreshness} />
            <Part label="Video" testid={TESTIDS.dronePartVideo} freshness={video.droneId === view.id ? video.freshness : 'unavailable'} />
            <span className="muted" data-testid={TESTIDS.droneUpdated}>
              {view.ageMs === null ? 'no data received yet' : `updated ${agoText(view.ageMs)}`}
              {!connected && ' · you are disconnected'}
            </span>
          </div>
          <ul className="drone-warnings" data-testid={TESTIDS.droneWarnings} aria-label="Warnings">
            {view.ruleWarnings.map((w) => (
              <li key={w.code} className={`warning-${w.level}`} data-testid={TESTIDS.droneRuleWarning} data-code={w.code} data-level={w.level}>
                {w.message}
              </li>
            ))}
            {(warnings[view.id] ?? []).map((w) => (
              <li key={w.id} className={`warning-${w.level}`} data-testid={TESTIDS.droneWarning}>
                {w.message} <span className="muted">{new Date(w.timestamp).toLocaleTimeString()}</span>
              </li>
            ))}
            {(warnings[view.id] ?? []).length + view.ruleWarnings.length === 0 && <li className="muted">No warnings</li>}
          </ul>
          <dl className="drone-facts">
            <dt>ID</dt>
            <dd data-testid={TESTIDS.droneId}>{view.id}</dd>
            <dt>Dock</dt>
            <dd data-testid={TESTIDS.droneDock}>{view.dockName ?? '—'}</dd>
            <dt>Position</dt>
            <dd data-testid={TESTIDS.dronePosition}>
              {view.position ? `${view.position.latitude.toFixed(6)}, ${view.position.longitude.toFixed(6)}` : '—'}
            </dd>
            <dt>Position at</dt>
            <dd data-testid={TESTIDS.dronePositionAt}>
              {view.positionAt === null ? '—' : new Date(view.positionAt).toLocaleTimeString()}
            </dd>
          </dl>
        </>
      )}

      <dl className={`telemetry ${view && view.freshness !== 'live' ? 'telemetry-old' : ''}`}>
        {rows.map((r) => (
          <div key={r.testid} className="telemetry-row">
            <dt>{r.label}</dt>
            <dd data-testid={r.testid}>{r.value}</dd>
          </div>
        ))}
      </dl>

      {view && session && (
        <details open>
          <summary>Messages about {view.name}</summary>
          <MessageList
            messages={messages.filter((m) => m.droneId === view.id)}
            participants={participants}
            selfId={session.participantId}
            testId={TESTIDS.droneMessages}
          />
        </details>
      )}

      {view && view.fields.length > 0 && (
        <details open className={view.freshness !== 'live' ? 'telemetry-old' : undefined}>
          <summary>All telemetry</summary>
          <dl className="drone-facts" data-testid={TESTIDS.droneFields}>
            {view.fields.map((f) => (
              <div key={f.key} className="drone-field" data-testid={TESTIDS.droneField} data-key={f.key}>
                <dt>{f.key}</dt>
                <dd>{f.value}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </section>
  );
}
