import { useEffect } from 'react';
import { DOCK_ATTRIBUTES, DRONE_ATTRIBUTES, attributesTopic, topic } from '@cockpit/protocol';
import type { DeviceInfo, TelemetryAttribute } from '@cockpit/protocol';
import { socketClient } from '../socket/socket-client';
import { useTelemetryStore } from '../store/telemetry.store';

export function useDeviceSubscriptions(devices: DeviceInfo[], orgId: string): void {
  const applyPayload = useTelemetryStore((s) => s.applyPayload);

  useEffect(() => {
    const unsubs = new Map<string, () => void>();
    const add = (deviceId: string, attr: TelemetryAttribute) => {
      const name = topic(orgId, deviceId, attr);
      if (unsubs.has(name)) return;
      unsubs.set(name, socketClient.subscribe(name, (payload) => applyPayload(deviceId, attr, payload)));
    };
    for (const d of devices) {
      for (const attr of d.type === 'drone' ? DRONE_ATTRIBUTES : DOCK_ATTRIBUTES) add(d.id, attr);
      // The field list is not fixed: subscribe to whatever else this device turns out to send.
      const list = attributesTopic(orgId, d.id);
      unsubs.set(
        list,
        socketClient.subscribe(list, (attrs) => {
          if (Array.isArray(attrs)) for (const a of attrs) if (typeof a === 'string') add(d.id, a as TelemetryAttribute);
        }),
      );
    }
    return () => {
      for (const u of unsubs.values()) u();
    };
  }, [devices, orgId, applyPayload]);
}
