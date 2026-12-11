import { Suspense, lazy, useEffect, useState } from 'react';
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
import { RequestPanel } from '../components/RequestPanel';
import { Summary } from '../components/Summary';
import { UrgentAlerts } from '../components/UrgentAlerts';
import { useReceipts } from '../incident/useReceipts';
import { ReviewPanel } from '../components/ReviewPanel';
import { socketClient } from '../socket/socket-client';
import { useTelemetryStore } from '../store/telemetry.store';
import { AlertToasts } from '../components/AlertToasts';
import { DeviceList } from '../components/DeviceList';
import { IncidentBar } from '../components/IncidentBar';
import { ParticipantList } from '../components/ParticipantList';
import { SocketBadge } from '../components/SocketBadge';
import { Timeline } from '../components/Timeline';
import { TelemetryPanel } from '../components/TelemetryPanel';
import { VideoTile } from '../components/VideoTile';

const CesiumMap = lazy(() => import('../components/CesiumMap').then((m) => ({ default: m.CesiumMap })));

const TABS = [
  ['map', 'Map'],
  ['incident', 'Incident'],
  ['drones', 'Drones'],
  ['chat', 'Chat'],
] as const;
type Tab = (typeof TABS)[number][0];

/** `guest`: someone who came by invite link, who gets this incident and nothing else of the operator's. */
export function CockpitPage({ guest = false }: { guest?: boolean }) {
  // Only used on a phone, where there is room for one thing at a time.
  const [tab, setTab] = useState<Tab>('map');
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
  useReceipts();

  return (
    <div className="cockpit" data-tab={tab} data-guest={guest}>
      <header className="cockpit-top">
        <div className="brand">FlytBase Cockpit</div>
        <div className="top-right">
          <SocketBadge />
          {!guest && (
            <a className="dashboard-link" href={`${config.apiUrl}/dashboard`} target="_blank" rel="noreferrer">
              Control panel →
            </a>
          )}
        </div>
      </header>
      <aside className="cockpit-left">
        <div className="group-incident">
          <IncidentBar />
          <Summary />
          <ParticipantList />
          <RequestPanel />
          <PinList />
          <Timeline />
        </div>
        <div className="group-drones">
          <DeviceList />
          <TelemetryPanel />
        </div>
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
      <nav className="tabbar" aria-label="Sections">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" data-testid={`tab-${id}`} aria-pressed={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      <AlertToasts />
      <UrgentAlerts />
    </div>
  );
}
