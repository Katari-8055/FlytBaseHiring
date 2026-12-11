/** Where things stand, for someone who has just arrived. */
import type { Area, ChatMessage, DroneRequest, Participant, Pin } from '@cockpit/protocol';
import { bug } from '../bugs';

export interface SummaryInput {
  participants: Participant[];
  pins: Pin[];
  areas: Area[];
  requests: DroneRequest[];
  messages: ChatMessage[];
  selfId: string;
}

export function summarise({ participants, pins, areas, requests, messages, selfId }: SummaryInput) {
  // BUG summary_outdated: boundaries that were replaced are still reported as in force.
  const inForce = bug('summary_outdated') ? areas : areas.filter((a) => a.status === 'current');
  return {
    people: participants.filter((p) => !p.leftAt).length,
    areas: inForce,
    pins: pins.length,
    openRequests: requests.filter((r) => r.status === 'open' || r.status === 'accepted'),
    urgentWaiting: messages.filter((m) => m.urgent && m.from !== selfId && !m.acknowledgedBy?.includes(selfId)).length,
  };
}
