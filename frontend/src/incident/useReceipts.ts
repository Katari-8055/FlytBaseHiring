/** Tells the server that messages meant for me have reached this device. */
import { useEffect } from 'react';
import { PARTICIPANT_KEY_HEADER } from '@cockpit/protocol';
import { apiFetch } from '../api/client';
import { useIncidentStore } from './incident.store';

export function useReceipts(): void {
  const session = useIncidentStore((s) => s.session);
  const messages = useIncidentStore((s) => s.messages);
  useEffect(() => {
    if (!session) return;
    for (const m of messages) {
      const key = `${session.participantId}:${m.id}`;
      if (m.from === session.participantId || m.deliveredTo?.includes(session.participantId) || told.has(key)) continue;
      told.add(key);
      apiFetch(`/api/incidents/${session.incidentId}/messages/${encodeURIComponent(m.id)}/receipt`, {
        method: 'POST',
        body: { participantId: session.participantId, kind: 'delivered' },
        headers: { [PARTICIPANT_KEY_HEADER]: session.key },
      }).catch(() => told.delete(key)); // tried again when the messages next change
    }
  }, [session, messages]);
}

const told = new Set<string>();
