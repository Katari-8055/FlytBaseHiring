import { useState } from 'react';
import { useIncidentStore } from '../incident/incident.store';
import { TESTIDS } from '../testids';

/** An urgent message covers the top of the screen until the reader says they have it. */
export function UrgentAlerts() {
  const { session, incident, messages, acknowledge } = useIncidentStore();
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState<string | null>(null);
  if (!session || incident?.status !== 'active') return null;
  const waiting = messages.filter((m) => m.urgent && m.from !== session.participantId && !m.acknowledgedBy?.includes(session.participantId));
  const first = waiting[0];
  if (!first) return null;

  const got = async () => {
    setSending(first.id);
    setFailed(!(await acknowledge(first.id)));
    setSending(null);
  };

  return (
    <div className="urgent-alert" role="alertdialog" aria-label="Urgent message" data-testid={TESTIDS.urgentAlert} data-message-id={first.id}>
      <strong>URGENT from {first.fromName}</strong>
      <p>{first.text}</p>
      {failed && <p role="alert">Not sent. Press again.</p>}
      <button type="button" className="btn" data-testid={TESTIDS.urgentAck} disabled={sending === first.id} onClick={() => void got()}>
        {sending === first.id ? 'Sending…' : 'Got it'}
      </button>
      {waiting.length > 1 && <span> {waiting.length - 1} more after this</span>}
    </div>
  );
}
