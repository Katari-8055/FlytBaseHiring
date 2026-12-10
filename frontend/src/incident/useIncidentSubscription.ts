import { useEffect } from 'react';
import { participantTopic } from '@cockpit/protocol';
import type { IncidentMessage } from '@cockpit/protocol';
import { config } from '../config';
import { socketClient } from '../socket/socket-client';
import { useIncidentStore } from './incident.store';

/**
 * Listens on this participant's private topic. A reconnect resubscribes (fresh snapshot)
 * and also asks for the events after the last one seen.
 */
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

  useEffect(() => {
    let dropped = false;
    return socketClient.onStatus((status) => {
      if (status !== 'connected') dropped = true;
      else if (dropped) {
        dropped = false;
        void useIncidentStore.getState().reconnected();
      }
    });
  }, []);
}
