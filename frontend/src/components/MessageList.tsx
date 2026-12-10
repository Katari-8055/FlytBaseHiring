import type { ChatMessage, Participant } from '@cockpit/protocol';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';

export const participantName = (participants: Participant[], id: string) =>
  participants.find((p) => p.id === id)?.name ?? 'someone';

export function useDroneName(): (droneId: string) => string {
  const devices = useTelemetryStore((s) => s.devices);
  return (droneId) => devices.find((d) => d.id === droneId)?.name ?? droneId;
}

interface Props {
  messages: ChatMessage[];
  participants: Participant[];
  selfId: string;
  testId: string;
}

/** Confirmed messages only, in the order the server accepted them. */
export function MessageList({ messages, participants, selfId, testId }: Props) {
  const droneName = useDroneName();
  return (
    <ul className="message-list" data-testid={testId}>
      {messages.map((m) => {
        const isPrivate = m.to !== 'everyone';
        return (
          <li
            key={m.id}
            className={isPrivate ? 'message message-private' : 'message'}
            data-testid={TESTIDS.chatMessage}
            data-message-id={m.id}
            data-from-id={m.from}
            data-private={isPrivate}
            data-delivery={m.from === selfId ? 'sent' : 'received'}
            data-drone-id={m.droneId ?? undefined}
          >
            <div className="message-meta">
              <strong>{m.from === selfId ? 'You' : m.fromName}</strong>
              {m.to !== 'everyone' && <span> → {m.to.map((id) => (id === selfId ? 'you' : participantName(participants, id))).join(', ')} (private)</span>}
              {m.droneId && <span className="pill">{droneName(m.droneId)}</span>}
              <span className="muted">
                {new Date(m.at).toLocaleTimeString()}
                {m.from === selfId && ' · sent'}
              </span>
            </div>
            <div className="message-text">{m.text}</div>
          </li>
        );
      })}
    </ul>
  );
}
