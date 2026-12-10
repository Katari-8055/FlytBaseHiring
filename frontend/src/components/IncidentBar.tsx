import { useEffect, useState, type FormEvent } from 'react';
import type { IncidentSummary } from '@cockpit/protocol';
import { apiFetch } from '../api/client';
import { incidentUiConfig } from '../incident/config';
import { useIncidentStore } from '../incident/incident.store';
import { useIncidentSubscription } from '../incident/useIncidentSubscription';
import { TESTIDS } from '../testids';

function useActiveIncidents(enabled: boolean): IncidentSummary[] {
  const [list, setList] = useState<IncidentSummary[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const load = () =>
      apiFetch<{ incidents: IncidentSummary[] }>('/api/incidents')
        .then((res) => {
          if (!stopped) setList(res.incidents.filter((i) => i.status === 'active'));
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
  const incidents = useActiveIncidents(true);
  const busy = pending !== null;

  const onStart = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && title.trim()) void start(title.trim(), name.trim());
  };

  return (
    <>
      <input
        className="field"
        data-testid={TESTIDS.incidentName}
        aria-label="Your name"
        placeholder="Your name"
        maxLength={40}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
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
              disabled={busy || !name.trim()}
              onClick={() => void join(i.id, name.trim())}
            >
              {pending === 'join' ? 'Joining…' : 'Join'}
            </button>
          </li>
        ))}
        {incidents.length === 0 && <li className="muted">No active incidents</li>}
      </ul>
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
      <div className="incident-row">
        {ended ? (
          <button type="button" className="btn btn-small" data-testid={TESTIDS.incidentClose} onClick={() => close()}>
            Close
          </button>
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
