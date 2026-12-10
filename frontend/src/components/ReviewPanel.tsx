/** The read-only record of one closed incident. */
import { useEffect, useState } from 'react';
import { OWNER_KEY_HEADER, ROLE_LABELS } from '@cockpit/protocol';
import type { IncidentSnapshot } from '@cockpit/protocol';
import { ApiError, apiFetch } from '../api/client';
import { incidentUiConfig } from '../incident/config';
import { durationText } from '../incident/freshness';
import { closeReview, timeline, useReview, type ReviewSource } from '../incident/review';
import { reviewLink } from '../incident/session';
import { TESTIDS } from '../testids';
import { useDroneName } from './MessageList';

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString() : '—');

export function Review({ source, onClose }: { source: ReviewSource; onClose?: () => void }) {
  const [data, setData] = useState<IncidentSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [link, setLink] = useState<string | null>(null);
  const droneName = useDroneName();
  const owner = 'ownerKey' in source ? source : null;
  const path = owner ? `/api/incidents/${owner.incidentId}` : `/api/review/${'token' in source ? source.token : ''}`;
  const headers: Record<string, string> = owner ? { [OWNER_KEY_HEADER]: owner.ownerKey } : {};

  useEffect(() => {
    let stopped = false;
    setError(null);
    apiFetch<IncidentSnapshot>(path, { headers, timeoutMs: incidentUiConfig.requestTimeoutMs })
      .then((res) => !stopped && setData(res))
      .catch((e) => {
        if (stopped) return;
        if (!(e instanceof ApiError)) return setError('Could not reach the server.');
        setError(e.status === 404 ? 'No record here. A record opens once the incident has ended.' : e.message);
      });
    return () => {
      stopped = true;
    };
    // headers are derived from path's source
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, attempt]);

  const share = () =>
    apiFetch<{ reviewToken: string }>(`${path}/review-token`, { method: 'POST', body: {}, headers })
      .then((res) => setLink(reviewLink(res.reviewToken)))
      .catch(() => setError('Could not create a review link.'));

  return (
    <section className="review-panel" data-testid={TESTIDS.reviewPanel} data-incident-id={data?.incident.id} data-last-seq={data?.lastSeq}>
      <header className="incident-row">
        <strong className="incident-name">
          Record{data && `: ${data.incident.title}`} <span className="muted">(read only)</span>
        </strong>
        {onClose && (
          <button type="button" className="btn btn-small" data-testid={TESTIDS.reviewClose} onClick={onClose}>
            Close record
          </button>
        )}
      </header>
      {error && (
        <div className="incident-row">
          <p className="incident-error" role="alert" data-testid={TESTIDS.reviewError}>
            {error}
          </p>
          <button type="button" className="btn btn-small" onClick={() => setAttempt(attempt + 1)}>
            Try again
          </button>
        </div>
      )}
      {!data && !error && <p className="muted">Loading…</p>}
      {data && (
        <>
          <p data-testid={TESTIDS.reviewTimes}>
            Started {time(data.incident.createdAt)} by {data.incident.createdByName} · Ended {time(data.incident.endedAt)}
            {data.incident.endedAt && ` · lasted ${durationText(Date.parse(data.incident.endedAt) - Date.parse(data.incident.createdAt))}`}
          </p>
          {owner &&
            (link ? (
              <input className="field" readOnly aria-label="Review link" data-testid={TESTIDS.reviewLink} value={link} onFocus={(e) => e.target.select()} />
            ) : (
              <button type="button" className="btn btn-small" data-testid={TESTIDS.reviewShare} onClick={() => void share()}>
                Create a review link to give to someone
              </button>
            ))}
          <ul className="review-people" aria-label="Who took part">
            {data.participants.map((p) => (
              <li key={p.id} data-testid={TESTIDS.reviewParticipant} data-participant-id={p.id} data-role={p.role}>
                <strong>{p.name}</strong> ({ROLE_LABELS[p.role]}) joined {time(p.joinedAt)}
                {p.leftAt ? `, left ${time(p.leftAt)}` : ', stayed to the end'}
              </li>
            ))}
          </ul>
          <ol className="review-list">
            {timeline(data.events, droneName).map((entry) => (
              <li key={entry.id} data-testid={TESTIDS.reviewEntry} data-event-seq={entry.seq} data-event-type={entry.type} data-drone-id={entry.droneId ?? undefined}>
                <time className="muted" dateTime={entry.at}>
                  {time(entry.at)}
                </time>
                <strong>{entry.who}</strong>
                <span>{entry.what}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

export function ReviewPanel() {
  const source = useReview((s) => s.source);
  return source ? <Review key={JSON.stringify(source).length + ('token' in source ? source.token : source.incidentId)} source={source} onClose={closeReview} /> : null;
}
