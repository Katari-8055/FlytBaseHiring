import { useState, type FormEvent } from 'react';
import { INCIDENT_LIMITS } from '@cockpit/protocol';
import type { DroneRequest, RequestStatus } from '@cockpit/protocol';
import { useIncidentStore } from '../incident/incident.store';
import { newId } from '../incident/session';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';
import { useDroneName } from './MessageList';

const ORDER: Record<RequestStatus, number> = { open: 0, accepted: 1, done: 2, declined: 3 };
const WORD: Record<RequestStatus, string> = { open: 'waiting', accepted: 'being done', done: 'done', declined: 'declined' };

function Row({ request, canAnswer }: { request: DroneRequest; canAnswer: boolean }) {
  const answer = useIncidentStore((s) => s.answerRequest);
  const droneName = useDroneName();
  const [error, setError] = useState<string | null>(null);
  const open = request.status === 'open' || request.status === 'accepted';
  const act = (status: RequestStatus) => void answer(request.id, status).then(setError);
  return (
    <li data-testid={TESTIDS.requestRow} data-request-id={request.id} data-status={request.status} data-drone-id={request.droneId ?? undefined} data-lat={request.place?.lat} data-lon={request.place?.lon}>
      <div className="incident-name">
        <span className="pill">{WORD[request.status]}</span> {request.text}
      </div>
      <div className="muted">
        {request.createdByName} · {new Date(request.createdAt).toLocaleTimeString()}
        {request.droneId && ` · ${droneName(request.droneId)}`}
        {request.place && ` · ${request.place.lat.toFixed(5)}, ${request.place.lon.toFixed(5)}`}
        {request.handledByName && ` · ${request.handledByName}`}
      </div>
      {canAnswer && open && (
        <div className="incident-row">
          {request.status === 'open' && (
            <button type="button" className="btn btn-small btn-primary" data-testid={TESTIDS.requestAccept} onClick={() => act('accepted')}>
              Accept
            </button>
          )}
          <button type="button" className="btn btn-small" data-testid={TESTIDS.requestDone} onClick={() => act('done')}>
            Done
          </button>
          <button type="button" className="btn btn-small" data-testid={TESTIDS.requestDecline} onClick={() => act('declined')}>
            Cannot do
          </button>
        </div>
      )}
      {error && <p className="incident-error" role="alert">{error}</p>}
    </li>
  );
}

/** What people ask of the drone team, waiting ones first. */
export function RequestPanel() {
  const { session, incident, participants, requests, askDroneTeam } = useIncidentStore();
  const drones = useTelemetryStore((s) => s.devices).filter((d) => d.type === 'drone');
  const [text, setText] = useState('');
  const [droneId, setDroneId] = useState('');
  const [where, setWhere] = useState<'' | 'me' | 'incident'>('');
  const [draftId, setDraftId] = useState(newId);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!session || incident?.status !== 'active') return null;

  const me = participants.find((p) => p.id === session.participantId);
  const spot = where === 'me' ? me?.location : where === 'incident' ? incident.location : null;
  const place = spot ? { lat: spot.lat, lon: spot.lon } : null;
  const canAnswer = me?.role === 'drone_operator' || me?.role === 'owner';
  const waiting = requests.filter((r) => r.status === 'open').length;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending || !text.trim() || (!droneId && !place)) return;
    setSending(true);
    const failure = await askDroneTeam(draftId, { text: text.trim(), droneId: droneId || null, place });
    setSending(false);
    setError(failure);
    // Kept after a failure: pressing again sends the same request, not a second one.
    if (!failure) {
      setText('');
      setDraftId(newId());
    }
  };

  return (
    <section className="panel" data-testid={TESTIDS.requestPanel} data-count={requests.length}>
      <h2>Drone team requests ({waiting} waiting)</h2>
      <ul className="incident-list">
        {[...requests]
          .sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.createdAt.localeCompare(b.createdAt))
          .map((r) => (
            <Row key={r.id} request={r} canAnswer={canAnswer} />
          ))}
      </ul>
      <form className="join-form" onSubmit={(e) => void submit(e)}>
        <input className="field" aria-label="What do you need from the drone team" placeholder="For example: look behind the tank" data-testid={TESTIDS.requestInput} maxLength={INCIDENT_LIMITS.requestText} value={text} onChange={(e) => setText(e.target.value)} />
        <select className="field" aria-label="About which drone" data-testid={TESTIDS.requestDrone} value={droneId} onChange={(e) => setDroneId(e.target.value)}>
          <option value="">Any drone</option>
          {drones.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select className="field" aria-label="Where" data-testid={TESTIDS.requestPlace} value={where} onChange={(e) => setWhere(e.target.value as typeof where)}>
          <option value="">No particular place</option>
          {me?.location && <option value="me">Where I am</option>}
          {incident.location && <option value="incident">At the incident location</option>}
        </select>
        {!droneId && !place && <span className="muted">Choose a drone or a place.</span>}
        {error && (
          <p className="incident-error" role="alert" data-testid={TESTIDS.requestError}>
            Not sent: {error}
          </p>
        )}
        <button type="submit" className="btn btn-small btn-primary" data-testid={TESTIDS.requestSend} disabled={sending || !text.trim() || (!droneId && !place)}>
          {sending ? 'Sending…' : error ? 'Retry' : 'Ask'}
        </button>
      </form>
    </section>
  );
}
