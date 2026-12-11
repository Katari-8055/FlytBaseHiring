/** What has happened so far, for someone who joins late. The same wording as the closed record. */
import { useState } from 'react';
import { useIncidentStore } from '../incident/incident.store';
import { timeline } from '../incident/review';
import { TESTIDS } from '../testids';
import { useDroneName } from './MessageList';

export function Timeline() {
  const incident = useIncidentStore((s) => s.incident);
  const events = useIncidentStore((s) => s.events);
  const droneName = useDroneName();
  const [open, setOpen] = useState(false);
  if (incident?.status !== 'active') return null;
  // Positions are on the map; listing every move here would bury the rest.
  const entries = timeline(events, droneName).filter((e) => e.type !== 'participant_location');

  return (
    <section className="panel">
      <button type="button" className="chat-title" data-testid={TESTIDS.timelineToggle} aria-expanded={open} onClick={() => setOpen(!open)}>
        What has happened so far ({entries.length}) {open ? '▾' : '▸'}
      </button>
      {open && (
        <ol className="review-list timeline-live" data-testid={TESTIDS.timeline}>
          {entries.map((e) => (
            <li key={e.id} data-testid={TESTIDS.timelineEntry} data-event-seq={e.seq} data-event-type={e.type}>
              <time className="muted" dateTime={e.at}>
                {new Date(e.at).toLocaleTimeString()}
              </time>
              <strong>{e.who}</strong>
              <span>{e.what}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
