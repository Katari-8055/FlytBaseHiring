/**
 * Sends this person's position while they are in an incident: from the browser's geolocation,
 * or a slow simulated walk (marked as simulated) when the browser never gives one.
 */
import { useEffect } from 'react';
import { PARTICIPANT_KEY_HEADER } from '@cockpit/protocol';
import type { GeoPoint } from '@cockpit/protocol';
import { apiFetch } from '../api/client';
import { socketClient } from '../socket/socket-client';
import { useTelemetryStore } from '../store/telemetry.store';
import { incidentUiConfig } from './config';
import { freshnessConfig } from './freshness.config';
import { useIncidentStore } from './incident.store';

const FIX_TIMEOUT_MS = 4000;
const FALLBACK_START: GeoPoint = { lat: 18.5204, lon: 73.8567 };

/** The same person walks the same loop every time: no randomness. */
export function simulatedStep(id: string, step: number, start: GeoPoint): GeoPoint {
  let hash = 0;
  for (const c of id) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  const angle = ((hash % 360) * Math.PI) / 180 + step * 0.05;
  const radiusM = 40 + (hash % 80);
  return {
    lat: start.lat + (Math.cos(angle) * radiusM) / 111320,
    lon: start.lon + (Math.sin(angle) * radiusM) / (111320 * Math.cos((start.lat * Math.PI) / 180)),
  };
}

function simulatedStart(): GeoPoint {
  const { devices, data } = useTelemetryStore.getState();
  for (const d of devices) {
    const at = data[d.id]?.dock?.dock_location;
    if (at) return { lat: at.latitude, lon: at.longitude };
  }
  return FALLBACK_START;
}

export function useShareLocation(): void {
  const session = useIncidentStore((s) => s.session);
  const active = useIncidentStore((s) => s.incident?.status === 'active');

  useEffect(() => {
    if (!session || !active) return;
    let stopped = false;
    let sending = false;
    let hadFix = false;
    let answered = false;
    let step = 0;
    const startedAt = Date.now();

    const send = (spot: GeoPoint, source: 'device' | 'simulated', accuracy?: number) => {
      if (stopped || sending || socketClient.status !== 'connected') return;
      sending = true;
      apiFetch(`/api/incidents/${session.incidentId}/location`, {
        method: 'POST',
        body: { participantId: session.participantId, ...spot, accuracy, source },
        headers: { [PARTICIPANT_KEY_HEADER]: session.key },
        timeoutMs: incidentUiConfig.requestTimeoutMs,
      })
        // A lost update is not an error to show: others see this position getting old.
        .catch(() => undefined)
        .finally(() => {
          sending = false;
        });
    };

    // Only when the browser has never given a position; after a real fix, silence is the truth.
    const simulate = () => {
      if (!hadFix) send(simulatedStep(session.participantId, step++, simulatedStart()), 'simulated');
    };

    const tick = () => {
      if (!navigator.geolocation) return simulate();
      // Still waiting on the permission question after a while: carry on with the simulated walk.
      if (!answered && Date.now() - startedAt > 2 * FIX_TIMEOUT_MS) simulate();
      navigator.geolocation.getCurrentPosition(
        (p) => {
          answered = hadFix = true;
          send({ lat: p.coords.latitude, lon: p.coords.longitude }, 'device', p.coords.accuracy);
        },
        () => {
          answered = true;
          simulate();
        },
        { timeout: FIX_TIMEOUT_MS, maximumAge: freshnessConfig.locationSendMs },
      );
    };

    tick();
    const timer = setInterval(tick, freshnessConfig.locationSendMs);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [session, active]);
}
