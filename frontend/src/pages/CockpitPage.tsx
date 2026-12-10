import { Suspense, lazy, useEffect } from 'react';
import { DEVICES_TOPIC } from '@cockpit/protocol';
import type { DeviceInfo } from '@cockpit/protocol';
import { apiFetch } from '../api/client';
import { config } from '../config';
import { useDeviceSubscriptions } from '../hooks/useDeviceSubscriptions';
import { startClock } from '../incident/clock';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { ChatPanel } from '../components/ChatPanel';
import { PinList } from '../components/PinList';
import { PinTools } from '../components/PinTools';
import { ReviewPanel } from '../components/ReviewPanel';
import { socketClient } from '../socket/socket-client';
import { useTelemetryStore } from '../store/telemetry.store';
import { AlertToasts } from '../components/AlertToasts';
import { DeviceList } from '../components/DeviceList';
import { IncidentBar } from '../components/IncidentBar';
import { ParticipantList } from '../components/ParticipantList';
import { SocketBadge } from '../components/SocketBadge';
import { TelemetryPanel } from '../components/TelemetryPanel';
import { VideoTile } from '../components/VideoTile';

const CesiumMap = lazy(() => import('../components/CesiumMap').then((m) => ({ default: m.CesiumMap })));

export function CockpitPage() {
  const devices = useTelemetryStore((s) => s.devices);
  const setDevices = useTelemetryStore((s) => s.setDevices);

  useEffect(() => {
    socketClient.connect(config.apiUrl, config.orgId);
    const unsubscribe = socketClient.subscribe(DEVICES_TOPIC, (payload) => {
      if (Array.isArray(payload)) setDevices(payload as DeviceInfo[]);
    });
    apiFetch<{ devices: DeviceInfo[] }>('/api/devices')
      .then((res) => {
        if (useTelemetryStore.getState().devices.length === 0) setDevices(res.devices);
      })
      .catch(() => undefined);
    return () => {
      unsubscribe();
      socketClient.disconnect();
    };
  }, [setDevices]);

  useDeviceSubscriptions(devices, config.orgId);
  useEffect(() => startClock(), []);

  return (
    <div className="cockpit">
      <header className="cockpit-top">
        <div className="brand">FlytBase Cockpit</div>
        <div className="top-right">
          <SocketBadge />
          <a className="dashboard-link" href={`${config.apiUrl}/dashboard`} target="_blank" rel="noreferrer">
            Control panel →
          </a>
        </div>
      </header>
      <aside className="cockpit-left">
        <IncidentBar />
        <ParticipantList />
        <PinList />
        <DeviceList />
        <TelemetryPanel />
      </aside>
      <main className="cockpit-map">
        <Suspense fallback={<div className="map-loading">Loading map…</div>}>
          <CesiumMap />
        </Suspense>
        <VideoTile />
        <ConnectionBanner />
        <PinTools />
        <ChatPanel />
        <ReviewPanel />
      </main>
      <AlertToasts />
    </div>
  );
}
