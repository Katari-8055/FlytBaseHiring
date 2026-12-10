import { useEffect } from 'react';
import { participantTopic } from '@cockpit/protocol';
import type { IncidentMessage } from '@cockpit/protocol';
import { config } from '../config';
import { socketClient } from '../socket/socket-client';
import { useIncidentStore } from './incident.store';

/** Listens on this participant's private topic. A reconnect resubscribes and brings a fresh snapshot. */
export function useIncidentSubscription(): void {
  const session = useIncidentStore((s) => s.session);

  useEffect(() => {
    if (!session) return;
    return socketClient.subscribe(
      participantTopic(config.orgId, session.incidentId, session.participantId),
      (payload) => useIncidentStore.getState().receive(payload as IncidentMessage),
      session.key,
    );
  }, [session]);
}
