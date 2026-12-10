/** Read-only timeline of one incident, laid over the map. */
import { useEffect, useState } from 'react';
import { PARTICIPANT_KEY_HEADER } from '@cockpit/protocol';
import type { IncidentEventsResponse } from '@cockpit/protocol';
import { ApiError, apiFetch } from '../api/client';
import { incidentUiConfig } from '../incident/config';
import { closeReview, timeline, useReview } from '../incident/review';
import { reviewKey } from '../incident/session';
import { TESTIDS } from '../testids';
import { useDroneName } from './MessageList';

function Review({ incidentId }: { incidentId: string }) {
  const [data, setData] = useState<IncidentEventsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const droneName = useDroneName();

  useEffect(() => {
    let stopped = false;
    const key = reviewKey(incidentId);
    setError(null);
    apiFetch<IncidentEventsResponse>(`/api/incidents/${incidentId}/events?afterSeq=0`, {
      headers: key ? { [PARTICIPANT_KEY_HEADER]: key } : undefined,
      timeoutMs: incidentUiConfig.requestTimeoutMs,
    })
      .then((res) => !stopped && setData(res))
      .catch((e) => !stopped && setError(e instanceof ApiError ? e.message : 'could not reach the server'));
    return () => {
      stopped = true;
    };
  }, [incidentId, attempt]);

  return (
    <section className="review-panel" data-testid={TESTIDS.reviewPanel} data-incident-id={incidentId} data-last-seq={data?.lastSeq}>
      <header className="incident-row">
        <strong className="incident-name">
          Review{data && `: ${data.incident.title}`} <span className="muted">(read only)</span>
        </strong>
        <button type="button" className="btn btn-small" data-testid={TESTIDS.reviewClose} onClick={closeReview}>
          Close review
        </button>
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
        <ol className="review-list">
          {timeline(data.events, droneName).map((entry) => (
            <li
              key={entry.id}
              data-testid={TESTIDS.reviewEntry}
              data-event-seq={entry.seq}
              data-event-type={entry.type}
              data-drone-id={entry.droneId ?? undefined}
            >
              <time className="muted" dateTime={entry.at}>
                {new Date(entry.at).toLocaleTimeString()}
              </time>
              <strong>{entry.who}</strong>
              <span>{entry.what}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function ReviewPanel() {
  const incidentId = useReview((s) => s.incidentId);
  return incidentId ? <Review key={incidentId} incidentId={incidentId} /> : null;
}
