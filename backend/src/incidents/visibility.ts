/** The one place that decides who may read what. Used for live events, snapshots and history. */
import type { ChatMessage, IncidentEvent } from '@cockpit/protocol';

/** A participant id, or RECORD for the closed record read by the owner or a reviewer. */
export type Viewer = string;
export const RECORD: Viewer = 'record';

export function canReadMessage(message: Pick<ChatMessage, 'from' | 'to'>, viewer: Viewer): boolean {
  if (message.to === 'everyone' || viewer === RECORD) return true;
  return message.from === viewer || message.to.includes(viewer);
}

/** The event as this viewer may see it. A hidden one keeps its seq and carries nothing else. */
export function eventFor(event: IncidentEvent, viewer: Viewer): IncidentEvent {
  const about =
    event.type === 'message_sent' ? event.payload.message : event.type === 'message_acknowledged' ? event.payload : null;
  return !about || canReadMessage(about, viewer) ? event : hide(event);
}

export function hide(event: IncidentEvent): IncidentEvent {
  return { id: event.id, seq: event.seq, at: event.at, actorId: null, actorName: '', type: 'hidden', payload: {} };
}
