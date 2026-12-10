/** Which past incident is being looked at, and how each event reads in its timeline. */
import { create } from 'zustand';
import type { IncidentEvent } from '@cockpit/protocol';
import { bug } from '../bugs';

export const useReview = create<{ incidentId: string | null }>(() => ({ incidentId: null }));

export const openReview = (incidentId: string) => useReview.setState({ incidentId });
export const closeReview = () => useReview.setState({ incidentId: null });

export interface TimelineEntry {
  id: string;
  seq: number;
  type: IncidentEvent['type'];
  at: string;
  who: string;
  what: string;
  droneId: string | null;
}

/**
 * The timeline in seq order (never by time: two events can share a timestamp).
 * `hidden` events are left out, so private messages do not show to others at all.
 */
export function timeline(events: IncidentEvent[], droneName: (id: string) => string): TimelineEntry[] {
  const ordered = [...events].sort((a, b) => a.seq - b.seq);
  const names = new Map<string, string>();
  for (const e of ordered) if (e.type === 'participant_joined') names.set(e.payload.participant.id, e.payload.participant.name);
  // BUG history_order: chat messages are filed after everything else, even after the end.
  if (bug('history_order')) ordered.sort((a, b) => Number(a.type === 'message_sent') - Number(b.type === 'message_sent'));
  const about = (droneId: string | null) => (droneId ? ` [${droneName(droneId)}]` : '');

  const describe = (e: IncidentEvent): { what: string; droneId?: string | null } => {
    switch (e.type) {
      case 'incident_started':
        return { what: `started the incident “${e.payload.title}”` };
      case 'participant_joined':
        return { what: 'joined' };
      case 'participant_left':
        return { what: 'left' };
      case 'incident_ended':
        return { what: 'ended the incident' };
      case 'pin_added': {
        const p = e.payload.pin;
        const category = p.category ? `[${p.category}] ` : '';
        return {
          what: `pinned ${category}“${p.note}” at ${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}${about(p.droneId)}`,
          droneId: p.droneId,
        };
      }
      case 'message_sent': {
        const m = e.payload.message;
        const to = m.to === 'everyone' ? 'everyone' : `${m.to.map((id) => names.get(id) ?? 'someone').join(', ')} (private)`;
        return { what: `to ${to}: ${m.text}${about(m.droneId)}`, droneId: m.droneId };
      }
      case 'drone_freshness': {
        const { droneId, freshness } = e.payload;
        const change = freshness === 'live' ? 'is LIVE again' : `went ${freshness.toUpperCase()}`;
        return { what: `${droneName(droneId)} ${change}`, droneId };
      }
      default:
        return { what: e.type };
    }
  };

  return ordered
    .filter((e) => e.type !== 'hidden')
    .map((e) => {
      const { what, droneId = null } = describe(e);
      return { id: e.id, seq: e.seq, type: e.type, at: e.at, who: e.actorName, what, droneId };
    });
}
