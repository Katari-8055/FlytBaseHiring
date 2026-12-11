/** Which past incident is being looked at, and how each event reads in its timeline. */
import { create } from 'zustand';
import type { IncidentEvent } from '@cockpit/protocol';
import { bug } from '../bugs';
import { FRESHNESS_LABEL } from './freshness';

/** Which closed record is open: one this tab owns, or one reached through a review link. */
export type ReviewSource = { incidentId: string; ownerKey: string } | { token: string };

export const useReview = create<{ source: ReviewSource | null }>(() => ({ source: null }));

export const openReview = (source: ReviewSource) => useReview.setState({ source });
export const closeReview = () => useReview.setState({ source: null });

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
          what: `pinned ${category}“${p.note}” at ${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}${about(p.droneId)}${p.photo ? ' (with a photo)' : ''}`,
          droneId: p.droneId,
        };
      }
      case 'message_sent': {
        const m = e.payload.message;
        const to = m.to === 'everyone' ? 'everyone' : `${m.to.map((id) => names.get(id) ?? 'someone').join(', ')} (private)`;
        return { what: `${m.urgent ? 'URGENT ' : ''}to ${to}: ${m.text}${about(m.droneId)}`, droneId: m.droneId };
      }
      case 'message_acknowledged':
        return { what: `acknowledged an urgent message from ${names.get(e.payload.from) ?? 'someone'}` };
      case 'request_added': {
        const q = e.payload.request;
        const where = q.place ? ` at ${q.place.lat.toFixed(5)}, ${q.place.lon.toFixed(5)}` : '';
        return { what: `asked the drone team: “${q.text}”${where}${about(q.droneId)}`, droneId: q.droneId };
      }
      case 'request_updated': {
        const q = e.payload.request;
        return { what: `${q.status} the request “${q.text}”`, droneId: q.droneId };
      }
      case 'drone_freshness': {
        const { droneId, freshness } = e.payload;
        const change = freshness === 'live' ? 'is Live again' : `data is ${FRESHNESS_LABEL[freshness]}`;
        return { what: `${droneName(droneId)} ${change}`, droneId };
      }
      case 'drone_flight': {
        const { droneId, status, previous } = e.payload;
        return { what: `${droneName(droneId)}: ${previous} → ${status}`, droneId };
      }
      case 'drone_alert':
        return { what: `${droneName(e.payload.droneId)} warning: ${e.payload.message}`, droneId: e.payload.droneId };
      case 'sim_event': {
        const { what, droneId } = e.payload;
        return { what: `simulator: ${what}${droneId ? ` (${droneName(droneId)})` : ''}`, droneId };
      }
      case 'participant_presence':
        return { what: e.payload.presence === 'connected' ? 'connected' : 'lost connection' };
      case 'participant_location': {
        const { lat, lon, source } = e.payload.location;
        return { what: `was at ${lat.toFixed(5)}, ${lon.toFixed(5)}${source === 'simulated' ? ' (simulated)' : ''}` };
      }
      case 'incident_location': {
        const { lat, lon } = e.payload.location;
        return { what: `set the incident location to ${lat.toFixed(5)}, ${lon.toFixed(5)}` };
      }
      case 'area_added': {
        const z = e.payload.area;
        const where =
          z.shape === 'circle'
            ? `circle of ${z.radiusM} m at ${z.center.lat.toFixed(5)}, ${z.center.lon.toFixed(5)}`
            : `${z.points.length}-point area`;
        const verb = z.replacesId ? `replaced an area with version ${z.version}` : 'marked an area';
        return { what: `${verb} “${z.label}” (${where})${about(z.droneId)}`, droneId: z.droneId };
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
