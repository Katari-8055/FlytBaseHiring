/** "Did it land?": how far a message of mine has got. */
import type { ChatMessage, Participant } from '@cockpit/protocol';
import { bug } from '../bugs';

export interface Delivery {
  recipients: number;
  delivered: number;
  acknowledged: number;
}

export function deliveryOf(m: ChatMessage, participants: Participant[]): Delivery {
  // For everyone: the people who are in the incident now, not counting the sender.
  const ids = m.to === 'everyone' ? participants.filter((p) => !p.leftAt && p.id !== m.from).map((p) => p.id) : m.to;
  const among = (list: string[] = []) => ids.filter((id) => list.includes(id)).length;
  // BUG receipt_early: a message counts as delivered to everyone the moment the server has it.
  const delivered = bug('receipt_early') ? ids.length : among(m.deliveredTo);
  return { recipients: ids.length, delivered, acknowledged: among(m.acknowledgedBy) };
}

export function deliveryText(d: Delivery, urgent: boolean): string {
  const reached = `delivered to ${d.delivered} of ${d.recipients}`;
  return urgent ? `${reached} · ${d.acknowledged} of ${d.recipients} pressed “Got it”` : reached;
}
