/** The one place that decides who may read what. Used for live events, snapshots and history. */
import type { ChatMessage, IncidentEvent } from '@cockpit/protocol';

/** `viewerId` null = someone without a key. */
export function canReadMessage(message: ChatMessage, viewerId: string | null): boolean {
  if (message.to === 'everyone') return true;
  return viewerId !== null && (message.from === viewerId || message.to.includes(viewerId));
}

/** The event as this viewer may see it. A hidden one keeps its seq and carries nothing else. */
export function eventFor(event: IncidentEvent, viewerId: string | null): IncidentEvent {
  if (event.type !== 'message_sent' || canReadMessage(event.payload.message, viewerId)) return event;
  return { id: event.id, seq: event.seq, at: event.at, actorId: null, actorName: '', type: 'hidden', payload: {} };
}
