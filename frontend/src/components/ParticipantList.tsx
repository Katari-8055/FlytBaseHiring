import { ROLE_LABELS } from '@cockpit/protocol';
import { useClock } from '../incident/clock';
import { FRESHNESS_LABEL, agoText, participantFreshness } from '../incident/freshness';
import { useIncidentStore } from '../incident/incident.store';
import { TESTIDS } from '../testids';

/** Standing still for this long is worth pointing out (a searcher who stopped moving). */
const STILL_AFTER_MS = 120_000;

export function ParticipantList() {
  const { session, incident, participants } = useIncidentStore();
  const now = useClock((s) => s.now);
  const connected = useClock((s) => s.status === 'connected');
  if (!session || incident?.status !== 'active') return null;
  const present = participants.filter((p) => !p.leftAt);
  const ordered = [...present, ...participants.filter((p) => p.leftAt)];

  return (
    <section className="panel participant-panel" data-testid={TESTIDS.participantList} data-count={present.length}>
      <h2>People ({present.length})</h2>
      <ul className="incident-list">
        {ordered.map((p) => {
          const freshness = participantFreshness(p, now, connected);
          const age = p.location ? now - Date.parse(p.location.at) : null;
          const still = p.location ? now - Date.parse(p.location.movedAt) : 0;
          return (
            <li
              key={p.id}
              className="person-row"
              data-testid={TESTIDS.participantRow}
              data-participant-id={p.id}
              data-self={p.id === session.participantId}
              data-presence={p.presence}
              data-role={p.role}
              data-freshness={freshness}
              data-lat={p.location?.lat}
              data-lon={p.location?.lon}
            >
              <div className="incident-row">
                <span className="incident-name">
                  <span data-testid={TESTIDS.participantName}>{p.name}</span>
                  {p.id === session.participantId && <span className="pill">you</span>}
                </span>
                <span className={`pill presence-${p.presence}`}>{p.presence}</span>
              </div>
              <div className="muted">
                {ROLE_LABELS[p.role]} · {p.presence === 'left' ? 'left' : p.presence === 'disconnected' ? 'lost' : 'since'}{' '}
                {new Date(p.presence === 'connected' ? p.joinedAt : p.presenceAt).toLocaleTimeString()}
              </div>
              {p.presence !== 'left' && (
                <div className="muted">
                  <span className={`pill fresh-${freshness}`}>{FRESHNESS_LABEL[freshness]}</span>{' '}
                  {p.location ? `location ${agoText(age)}${p.location.source === 'simulated' ? ' (simulated)' : ''}` : 'no location yet'}
                  {still > STILL_AFTER_MS && ` · not moved for ${Math.floor(still / 60000)} min`}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
