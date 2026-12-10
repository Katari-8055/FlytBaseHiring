import { useState, type FormEvent } from 'react';
import { INCIDENT_LIMITS, ROLE_LABELS } from '@cockpit/protocol';
import { useClock } from '../incident/clock';
import { durationText } from '../incident/freshness';
import { ENDED_NOTICE, useIncidentStore } from '../incident/incident.store';
import { openReview } from '../incident/review';
import { inviteLink, ownedIncidents } from '../incident/session';
import { useIncidentSubscription } from '../incident/useIncidentSubscription';
import { useShareLocation } from '../incident/useShareLocation';
import { TESTIDS } from '../testids';
import { ConnectionState } from './ConnectionState';

/** The operator's start screen. Invited people never see this. */
function Lobby() {
  const { pending, start, join } = useIncidentStore();
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const owned = ownedIncidents().reverse();

  const onStart = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && title.trim()) void start(title.trim(), name.trim());
  };

  return (
    <>
      <form className="join-form" onSubmit={onStart}>
        <input
          className="field"
          data-testid={TESTIDS.incidentName}
          aria-label="Your name"
          placeholder="Your name"
          maxLength={INCIDENT_LIMITS.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          className="field"
          data-testid={TESTIDS.incidentTitle}
          aria-label="New incident title"
          placeholder="What is happening?"
          maxLength={INCIDENT_LIMITS.title}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button type="submit" className="btn btn-small btn-primary" data-testid={TESTIDS.incidentStart} disabled={pending !== null || !name.trim() || !title.trim()}>
          {pending === 'start' ? 'Starting…' : 'Start incident'}
        </button>
      </form>
      {owned.length > 0 && (
        <details>
          <summary data-testid={TESTIDS.pastIncidents}>Incidents you started ({owned.length})</summary>
          <ul className="incident-list past-list">
            {owned.map((i) => (
              <li key={i.incidentId} className="incident-row" data-testid={TESTIDS.pastIncident} data-incident-id={i.incidentId}>
                <span className="incident-name">{i.title}</span>
                <button
                  type="button"
                  className="btn btn-small"
                  data-testid={TESTIDS.incidentRejoin}
                  disabled={pending !== null || !name.trim()}
                  title="Type your name above first"
                  onClick={() => void join(i.inviteToken, name.trim(), 'owner')}
                >
                  Rejoin
                </button>
                <button type="button" className="btn btn-small" data-testid={TESTIDS.reviewOpen} onClick={() => openReview({ incidentId: i.incidentId, ownerKey: i.ownerKey })}>
                  Record
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function InviteLink({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  const link = inviteLink(token);
  const copy = () =>
    navigator.clipboard
      ?.writeText(link)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));

  return (
    <div className="incident-row">
      <input className="field" readOnly aria-label="Invite link" data-testid={TESTIDS.inviteLink} value={link} onFocus={(e) => e.target.select()} />
      <button type="button" className="btn btn-small" data-testid={TESTIDS.inviteCopy} onClick={() => void copy()}>
        {copied ? 'Copied' : 'Copy invite'}
      </button>
    </div>
  );
}

function Inside() {
  const { incident, session, participants, pending, leave, end, close } = useIncidentStore();
  const now = useClock((s) => s.now);
  const [confirming, setConfirming] = useState(false);
  if (!incident || !session) return <p className="muted">Entering the incident…</p>;
  const ended = incident.status === 'ended';
  const me = participants.find((p) => p.id === session.participantId);
  const isOwner = me?.role === 'owner';
  const ranUntil = incident.endedAt ? Date.parse(incident.endedAt) : now;

  return (
    <>
      <div className="incident-row">
        <strong className="incident-name" data-testid={TESTIDS.incidentCurrentTitle}>
          {incident.title}
        </strong>
        <span className="muted" data-testid={TESTIDS.incidentElapsed}>
          {durationText(ranUntil - Date.parse(incident.createdAt))}
        </span>
        <span className={`pill ${ended ? '' : 'pill-open'}`} data-testid={TESTIDS.incidentStatus}>
          {incident.status}
        </span>
      </div>
      {ended ? (
        <>
          <p role="status" data-testid={TESTIDS.incidentEndedNotice}>
            {ENDED_NOTICE}
          </p>
          <div className="incident-row">
            <button type="button" className="btn btn-small" data-testid={TESTIDS.incidentClose} onClick={() => close()}>
              Close
            </button>
            {session.ownerKey && (
              <button type="button" className="btn btn-small btn-primary" data-testid={TESTIDS.reviewOpen} onClick={() => openReview({ incidentId: incident.id, ownerKey: session.ownerKey! })}>
                Open the record
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <ConnectionState />
          {me && <span className="muted">You are {me.name} · {ROLE_LABELS[me.role]}</span>}
          {session.ownerKey && <InviteLink token={session.inviteToken} />}
          <div className="incident-row">
            <button type="button" className="btn btn-small" data-testid={TESTIDS.incidentLeave} disabled={pending !== null} onClick={() => void leave()}>
              {pending === 'leave' ? 'Leaving…' : 'Leave'}
            </button>
            {isOwner &&
              (confirming ? (
                <>
                  <button type="button" className="btn btn-small" onClick={() => setConfirming(false)}>
                    Keep going
                  </button>
                  <button type="button" className="btn btn-small btn-danger" data-testid={TESTIDS.incidentEndConfirm} disabled={pending !== null} onClick={() => void end()}>
                    {pending === 'end' ? 'Ending…' : 'End for everyone'}
                  </button>
                </>
              ) : (
                <button type="button" className="btn btn-small btn-danger" data-testid={TESTIDS.incidentEnd} onClick={() => setConfirming(true)}>
                  End incident
                </button>
              ))}
          </div>
        </>
      )}
    </>
  );
}

export function IncidentBar() {
  useIncidentSubscription();
  useShareLocation();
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
