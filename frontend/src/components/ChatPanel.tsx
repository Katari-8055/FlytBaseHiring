import { useState, type FormEvent } from 'react';
import { INCIDENT_LIMITS } from '@cockpit/protocol';
import { incidentUiConfig } from '../incident/config';
import { useIncidentStore } from '../incident/incident.store';
import { newId } from '../incident/session';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';
import { MessageList, participantName } from './MessageList';

function Chat() {
  const { session, incident, participants, messages, outbox, sendMessage, retryMessage } = useIncidentStore();
  const drones = useTelemetryStore((s) => s.devices).filter((d) => d.type === 'drone');
  const [open, setOpen] = useState(
    () => window.innerWidth > incidentUiConfig.chatClosedBelowPx || window.innerWidth <= incidentUiConfig.phoneMaxPx,
  );
  const [text, setText] = useState('');
  const [draftId, setDraftId] = useState(newId);
  const [droneId, setDroneId] = useState('');
  const [urgent, setUrgent] = useState(false);
  /** Nobody ticked = everyone. A ticked person stays ticked if they leave, so a private message never becomes public. */
  const [recipients, setRecipients] = useState<string[]>([]);
  if (!session || !incident) return null;

  const ended = incident.status === 'ended';
  const others = participants.filter((p) => p.id !== session.participantId && (!p.leftAt || recipients.includes(p.id)));
  const isPrivate = recipients.length > 0;
  const toText = recipients.length === 0 ? 'Everyone' : `${recipients.map((id) => participantName(participants, id)).join(', ')} (private)`;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    // A second click before the screen updates still carries this draftId, so the store ignores it.
    void sendMessage(draftId, { text, to: recipients.length ? recipients : 'everyone', droneId: droneId || null, urgent });
    setDraftId(newId());
    setText('');
    setUrgent(false);
  };

  const toggle = (id: string) =>
    setRecipients((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));

  return (
    <section className="chat-panel" data-testid={TESTIDS.chatPanel}>
      <button type="button" className="chat-title" aria-expanded={open} onClick={() => setOpen(!open)}>
        Chat ({messages.length}) {open ? '▾' : '▴'}
      </button>
      {open && (
        <>
          <div className="chat-scroll">
            <div>
              <MessageList messages={messages} participants={participants} selfId={session.participantId} testId={TESTIDS.chatList} />
              {outbox.map((o) => (
                <div key={o.id} className="message message-pending" data-testid={TESTIDS.chatPending} data-message-id={o.id} data-state={o.status} data-delivery={o.status === 'failed' ? 'failed' : 'sending'}>
                  <div className="message-meta">
                    <strong>You</strong>
                    <span className={o.status === 'failed' ? 'incident-error' : 'muted'}>
                      {o.status === 'failed' ? `failed: ${o.error}` : 'sending…'}
                    </span>
                    {o.status === 'failed' && !ended && (
                      <button type="button" className="btn btn-small" data-testid={TESTIDS.chatRetry} onClick={() => void retryMessage(o.id)}>
                        Retry
                      </button>
                    )}
                  </div>
                  <div className="message-text">{o.text}</div>
                </div>
              ))}
              {messages.length === 0 && outbox.length === 0 && <p className="muted">No messages yet</p>}
            </div>
          </div>

          {ended ? (
            <p className="muted chat-ended">The incident has ended.</p>
          ) : (
            <form className="chat-form" onSubmit={submit}>
              <details className="chat-to">
                <summary data-testid={TESTIDS.chatTo} data-private={recipients.length > 0}>
                  To: {toText}
                </summary>
                {others.map((p) => (
                  <label key={p.id}>
                    <input
                      type="checkbox"
                      data-testid={TESTIDS.chatRecipient}
                      data-participant-id={p.id}
                      checked={recipients.includes(p.id)}
                      onChange={() => toggle(p.id)}
                    />
                    {p.name}
                    {p.leftAt && ' (left)'}
                  </label>
                ))}
                {others.length === 0 && <span className="muted">Nobody else is here</span>}
              </details>
              {isPrivate && <span className="muted">Private now. It is part of the record the owner can read after the end.</span>}
              <select className="field" aria-label="Tag a drone" data-testid={TESTIDS.chatDrone} value={droneId} onChange={(e) => setDroneId(e.target.value)}>
                <option value="">No drone tag</option>
                {drones.map((d) => (
                  <option key={d.id} value={d.id}>
                    About {d.name}
                  </option>
                ))}
              </select>
              <label className="chat-urgent">
                <input type="checkbox" data-testid={TESTIDS.chatUrgent} checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />
                Urgent: everyone it is for must press “Got it”
              </label>
              <div className="incident-row">
                <input
                  className="field"
                  aria-label="Message"
                  placeholder="Message"
                  data-testid={TESTIDS.chatInput}
                  maxLength={INCIDENT_LIMITS.messageText}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <button type="submit" className="btn btn-small btn-primary" data-testid={TESTIDS.chatSend} disabled={!text.trim()}>
                  Send
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}

/** Re-created per incident, so no draft or recipient carries over to another one. */
export function ChatPanel() {
  const incidentId = useIncidentStore((s) => s.session?.incidentId);
  return <Chat key={incidentId ?? 'none'} />;
}
