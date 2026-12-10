import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { IncidentSummary } from '@cockpit/protocol';
import { apiFetch } from '../api/client';
import { incidentUiConfig } from '../incident/config';
import { useIncidentStore } from '../incident/incident.store';
import { openReview } from '../incident/review';
import { useIncidentSubscription } from '../incident/useIncidentSubscription';
import { TESTIDS } from '../testids';
import { ConnectionState } from './ConnectionState';

function useIncidentList(enabled: boolean): IncidentSummary[] {
  const [list, setList] = useState<IncidentSummary[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const load = () =>
      apiFetch<{ incidents: IncidentSummary[] }>('/api/incidents')
        .then((res) => {
          if (!stopped) setList(res.incidents);
        })
        .catch(() => undefined);
    void load();
    const timer = setInterval(load, incidentUiConfig.listPollMs);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [enabled]);
  return list;
}

function Lobby() {
  const { pending, start, join } = useIncidentStore();
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const all = useIncidentList(true);
  const incidents = all.filter((i) => i.status === 'active');
  const past = all.filter((i) => i.status === 'ended').reverse();
  const busy = pending !== null;
  const nameInput = useRef<HTMLInputElement>(null);
  const [nameMissing, setNameMissing] = useState(false);

  /** Join stays clickable, so an empty name is explained instead of looking broken. */
  const onJoin = (incidentId: string) => {
    if (name.trim()) return void join(incidentId, name.trim());
    setNameMissing(true);
    nameInput.current?.focus();
  };

  const onStart = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && title.trim()) void start(title.trim(), name.trim());
  };

  return (
    <>
      <input
        ref={nameInput}
        className="field"
        aria-invalid={nameMissing && !name.trim()}
        data-testid={TESTIDS.incidentName}
        aria-label="Your name"
        placeholder="Your name"
        maxLength={40}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      {nameMissing && !name.trim() && (
        <p className="incident-error" role="alert" data-testid={TESTIDS.incidentNameHint}>
          Type your name first, then press Join.
        </p>
      )}
      <form className="incident-row" onSubmit={onStart}>
        <input
          className="field"
          data-testid={TESTIDS.incidentTitle}
          aria-label="New incident title"
          placeholder="New incident title"
          maxLength={80}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button
          type="submit"
          className="btn btn-small btn-primary"
          data-testid={TESTIDS.incidentStart}
          disabled={busy || !name.trim() || !title.trim()}
        >
          {pending === 'start' ? 'Starting…' : 'Start'}
        </button>
      </form>
      <ul className="incident-list" data-testid={TESTIDS.incidentList}>
        {incidents.map((i) => (
          <li key={i.id} className="incident-row" data-testid={TESTIDS.incidentItem} data-incident-id={i.id}>
            <span className="incident-name">
              {i.title} <span className="muted">· {i.participantCount} inside</span>
            </span>
            <button
              type="button"
              className="btn btn-small"
              data-testid={TESTIDS.incidentJoin}
              disabled={busy}
              onClick={() => onJoin(i.id)}
            >
              {pending === 'join' ? 'Joining…' : 'Join'}
            </button>
          </li>
        ))}
        {incidents.length === 0 && <li className="muted">No active incidents</li>}
      </ul>
      {past.length > 0 && (
        <details>
          <summary data-testid={TESTIDS.pastIncidents}>Past incidents ({past.length})</summary>
          <ul className="incident-list past-list">
            {past.map((i) => (
              <li key={i.id} className="incident-row" data-testid={TESTIDS.pastIncident} data-incident-id={i.id}>
                <span className="incident-name">
                  {i.title} <span className="muted">· {new Date(i.createdAt).toLocaleTimeString()}</span>
                </span>
                <button type="button" className="btn btn-small" data-testid={TESTIDS.reviewOpen} onClick={() => openReview(i.id)}>
                  Review
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function Inside() {
  const { incident, pending, leave, end, close } = useIncidentStore();
  if (!incident) return <p className="muted">Entering the incident…</p>;
  const ended = incident.status === 'ended';

  return (
    <>
      <div className="incident-row">
        <strong className="incident-name" data-testid={TESTIDS.incidentCurrentTitle}>
          {incident.title}
        </strong>
        <span className={`pill ${ended ? '' : 'pill-open'}`} data-testid={TESTIDS.incidentStatus}>
          {incident.status}
        </span>
      </div>
      <ConnectionState />
      <div className="incident-row">
        {ended ? (
          <>
            <button type="button" className="btn btn-small" data-testid={TESTIDS.incidentClose} onClick={() => close()}>
              Close
            </button>
            <button type="button" className="btn btn-small" data-testid={TESTIDS.reviewOpen} onClick={() => openReview(incident.id)}>
              Review
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-small"
              data-testid={TESTIDS.incidentLeave}
              disabled={pending !== null}
              onClick={() => void leave()}
            >
              {pending === 'leave' ? 'Leaving…' : 'Leave'}
            </button>
            <button
              type="button"
              className="btn btn-small btn-danger"
              data-testid={TESTIDS.incidentEnd}
              disabled={pending !== null}
              onClick={() => void end()}
            >
              {pending === 'end' ? 'Ending…' : 'End incident'}
            </button>
          </>
        )}
      </div>
    </>
  );
}

export function IncidentBar() {
  useIncidentSubscription();
  const { session, sync, incident, lastSeq, error } = useIncidentStore();

  return (
    <section
      className="panel incident-bar"
      data-testid={TESTIDS.incidentBar}
      data-sync={sync}
      data-incident-id={incident?.id}
      data-incident-status={incident?.status}
      data-participant-id={incident ? session?.participantId : undefined}
      data-last-seq={lastSeq}
    >
      <h2>Incident</h2>
      {session ? <Inside /> : <Lobby />}
      {error && (
        <p className="incident-error" role="alert" data-testid={TESTIDS.incidentError}>
          {error}
        </p>
      )}
    </section>
  );
}
