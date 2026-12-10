import { useIncidentStore } from '../incident/incident.store';
import { TESTIDS } from '../testids';

export function ParticipantList() {
  const { session, incident, participants } = useIncidentStore();
  if (!session || !incident) return null;
  const present = participants.filter((p) => !p.leftAt);

  return (
    <section className="panel" data-testid={TESTIDS.participantList} data-count={present.length}>
      <h2>Participants ({present.length})</h2>
      <ul className="incident-list">
        {present.map((p) => (
          <li
            key={p.id}
            className="incident-row"
            data-testid={TESTIDS.participantRow}
            data-participant-id={p.id}
            data-self={p.id === session.participantId}
            data-joined-at={p.joinedAt}
          >
            <span className="incident-name">
              {p.name}
              {p.id === session.participantId && <span className="pill">you</span>}
            </span>
            <span className="muted">joined {new Date(p.joinedAt).toLocaleTimeString()}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
