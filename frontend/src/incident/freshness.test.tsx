import { act, render, screen } from '@testing-library/react';
import type { DeviceInfo } from '@cockpit/protocol';
import { DeviceList } from '../components/DeviceList';
import { writeMirror } from '../components/map-mirror';
import { TelemetryPanel } from '../components/TelemetryPanel';
import { useTelemetryStore } from '../store/telemetry.store';
import { clockOffset, startClock, useClock } from './clock';
import { buildDroneView, droneForClick, readPosition, telemetryAge } from './droneView';
import { liveness, participantFreshness, videoFreshness } from './freshness';
import { freshnessConfig } from './freshness.config';

const T = 1_800_000_000_000;

const devices: DeviceInfo[] = [
  { id: 'dock-1', type: 'dock', name: 'Dock 1', droneId: 'drone-1' },
  { id: 'drone-1', type: 'drone', name: 'Drone 1', dockId: 'dock-1' },
  { id: 'drone-2', type: 'drone', name: 'Drone 2' },
];

const position = (timestamp: number, latitude = 18.5) => ({
  position: { latitude, longitude: 73.7, height: 30, elevation: 590 },
  timestamp,
});

const apply = (id: string, attribute: string, payload: unknown) =>
  useTelemetryStore.getState().applyPayload(id, attribute as never, payload);

const tick = (now: number, status: 'connected' | 'reconnecting' = 'connected') =>
  act(() => useClock.setState({ now, status }));

beforeEach(() => {
  useTelemetryStore.getState().reset();
  useTelemetryStore.getState().setDevices(devices);
  useClock.setState({ now: T, status: 'connected' });
});

describe('freshness boundaries', () => {
  it.each([
    [0, 'live'],
    [3000, 'live'],
    [3001, 'delayed'],
    [6000, 'delayed'],
    [6001, 'stale'],
    [15000, 'stale'],
    [15001, 'disconnected'],
    [null, 'unavailable'],
  ] as const)('drone data of age %s is %s', (age, expected) => {
    expect(liveness(age, freshnessConfig.drone, true)).toBe(expected);
  });

  it('shows nothing as live without a server connection', () => {
    expect(liveness(0, freshnessConfig.drone, false)).toBe('disconnected');
    expect(videoFreshness({ enabled: true, reconnecting: false, frameAgeMs: 0, openForMs: 9000, connected: false })).toBe(
      'disconnected',
    );
  });

  it('names the video states', () => {
    const base = { enabled: true, reconnecting: false, openForMs: 1000, connected: true };
    const at = (frameAgeMs: number | null) => videoFreshness({ ...base, frameAgeMs });
    expect(videoFreshness({ ...base, enabled: false, frameAgeMs: 0 })).toBe('unavailable');
    expect([at(null), at(2000), at(2001), at(5001), at(15001)]).toEqual([
      'unavailable',
      'live',
      'delayed',
      'stale',
      'disconnected',
    ]);
    expect(videoFreshness({ ...base, openForMs: 15001, frameAgeMs: null })).toBe('disconnected');
    expect(videoFreshness({ ...base, reconnecting: true, frameAgeMs: 0 })).toBe('delayed');
  });

  it('gives a person their own freshness', () => {
    const iso = (ms: number) => new Date(ms).toISOString();
    const location = { lat: 1, lon: 2, accuracy: 5, source: 'device' as const, at: iso(T), movedAt: iso(T) };
    const person = { id: 'p', name: 'Bo', role: 'field' as const, joinedAt: iso(T), leftAt: null, presenceAt: iso(T) };
    const here = { ...person, presence: 'connected' as const, location };
    expect([0, 5001, 10001, 20001].map((d) => participantFreshness(here, T + d, true))).toEqual([
      'live',
      'delayed',
      'stale',
      'disconnected',
    ]);
    expect(participantFreshness({ ...here, location: null }, T, true)).toBe('unavailable');
    expect(participantFreshness({ ...here, presence: 'disconnected' }, T, true)).toBe('disconnected');
    expect(participantFreshness({ ...here, presence: 'left' }, T, true)).toBe('unavailable');
    expect(participantFreshness(here, T, false)).toBe('disconnected');
  });

  it('uses the time inside the data, so a replayed old value is not live', () => {
    apply('drone-1', 'global_position', position(T - 60_000));
    const { data, arrivedAt } = useTelemetryStore.getState();
    expect(telemetryAge(data['drone-1'], arrivedAt['drone-1'], T)).toBe(60_000);
  });

  it('takes the older of position and heartbeat', () => {
    apply('drone-1', 'global_position', position(T));
    apply('drone-1', 'heartbeat', { device_heartbeat_timestamp: T - 5000 });
    expect(telemetryAge(useTelemetryStore.getState().data['drone-1'], undefined, T)).toBe(5000);
  });

  it('ignores a delayed position that is older than the one on screen', () => {
    apply('drone-1', 'global_position', position(T, 18.6));
    apply('drone-1', 'global_position', position(T - 1000, 18.1));
    expect(useTelemetryStore.getState().data['drone-1'].global_position?.position.latitude).toBe(18.6);
    expect(useTelemetryStore.getState().track['drone-1']).toHaveLength(1);
  });
});

describe('unknown and missing telemetry', () => {
  it('shows new attributes and fields, and survives missing or broken ones', () => {
    apply('drone-1', 'global_position', { timestamp: T });
    apply('drone-1', 'battery', {});
    apply('drone-1', 'gimbal', { pitch: -45, mode: 'follow', targets: [1, 2] });
    apply('dock-1', 'dock', { door: 'open' });
    render(<TelemetryPanel />);
    const fields = screen.getByTestId('drone-fields').textContent;
    expect(fields).toContain('gimbal.pitch-45');
    expect(fields).toContain('gimbal.targets[1,2]');
    expect(fields).toContain('dock/dock.dooropen');
    expect(screen.getByTestId('drone-position')).toHaveTextContent('—');
    expect(screen.getByTestId('telemetry-battery')).toHaveTextContent('—');
    expect(screen.getByTestId('telemetry-wind')).toHaveTextContent('—');
  });

  it('rejects impossible positions', () => {
    expect(readPosition(undefined)).toBeNull();
    expect(readPosition({ position: { latitude: 'x', longitude: 1 } })).toBeNull();
    expect(readPosition({ position: { latitude: 91, longitude: 1 } })).toBeNull();
  });

  it('falls back to arrival time only when the data carries no time', () => {
    expect(telemetryAge({}, { battery: T - 4000, video: T }, T)).toBe(4000);
    expect(telemetryAge(undefined, undefined, T)).toBeNull();
  });
});

describe('one drone never changes another', () => {
  it('ages each drone on its own as the clock ticks', () => {
    for (const id of ['drone-1', 'drone-2']) apply(id, 'global_position', position(T));
    render(<DeviceList />);
    const row = (id: string) => screen.getByTestId(`device-row-${id}`);
    expect(row('drone-1')).toHaveAttribute('data-freshness', 'live');

    // drone-2 keeps reporting, drone-1 goes silent.
    for (const [at, expected] of [
      [T + 3000, 'live'],
      [T + 3001, 'delayed'],
      [T + 6001, 'stale'],
      [T + 15001, 'disconnected'],
    ] as const) {
      act(() => apply('drone-2', 'global_position', position(at)));
      tick(at);
      expect(row('drone-1')).toHaveAttribute('data-freshness', expected);
      expect(row('drone-2')).toHaveAttribute('data-freshness', 'live');
    }

    tick(T + 15001, 'reconnecting');
    expect(row('drone-2')).toHaveAttribute('data-freshness', 'disconnected');
  });

  it('builds a view from the chosen drone only', () => {
    apply('drone-1', 'battery', { percent: 11 });
    apply('drone-2', 'battery', { percent: 22 });
    const { data, arrivedAt } = useTelemetryStore.getState();
    const view = buildDroneView({ droneId: 'drone-2', devices, data, arrivedAt, now: T, connected: true });
    expect(view?.name).toBe('Drone 2');
    expect(view?.fields).toEqual([{ key: 'battery.percent', value: '22' }]);
  });
});

describe('map clicks and server clock', () => {
  it('selects the drone for a click on it or on its dock', () => {
    expect(droneForClick(['drone-2'], devices)).toBe('drone-2');
    expect(droneForClick(['dock-1'], devices)).toBe('drone-1');
    // Another device's label lying over the icon does not steal the click.
    expect(droneForClick(['hlabel:drone-2', 'dock-1', 'drone-1'], devices)).toBe('drone-1');
    expect(droneForClick(['hlabel:drone-2'], devices)).toBe('drone-2');
    expect(droneForClick(['track:drone-1'], devices)).toBeNull();
    expect(droneForClick([], devices)).toBeNull();
  });

  it('corrects a wrong laptop clock but ignores measurement noise', () => {
    expect(clockOffset(1000, 61_000, 1100)).toBe(59_900);
    expect(clockOffset(61_000, 1000, 61_100)).toBe(-60_000);
    expect(clockOffset(1000, 1100, 4000)).toBe(0);
    // A request that left late on a busy page, with clocks 60 ms apart: not a 2 s correction.
    expect(clockOffset(1000, 5060, 5010)).toBe(50);
  });
});

describe('a removed drone', () => {
  it('stays on screen as Unavailable when it was the selected one', () => {
    useTelemetryStore.getState().select('drone-2');
    render(<TelemetryPanel />);
    act(() => useTelemetryStore.getState().setDevices(devices.filter((d) => d.id !== 'drone-2')));
    const panel = screen.getByTestId('drone-panel');
    expect(panel).toHaveAttribute('data-drone-id', 'drone-2');
    expect(panel).toHaveAttribute('data-freshness', 'unavailable');
  });

  it('is Unavailable, not merely old', () => {
    apply('drone-1', 'global_position', position(T));
    const { data, arrivedAt } = useTelemetryStore.getState();
    const view = buildDroneView({ droneId: 'drone-1', devices, data, arrivedAt, now: T, connected: true, removed: true });
    expect([view?.freshness, view?.positionFreshness]).toEqual(['unavailable', 'unavailable']);
  });
});

describe('map mirror', () => {
  it('keeps one row per marker and removes vanished ones', () => {
    const list = document.createElement('ul');
    const item = { kind: 'drone' as const, lat: 1, lon: 2, freshness: 'live', selected: false, status: null, label: 'a', screen: null };
    writeMirror(list, [{ ...item, id: 'drone-1' }, { ...item, id: 'drone-2' }]);
    const first = list.children[0];
    writeMirror(list, [{ ...item, id: 'drone-1', freshness: 'stale' }]);
    expect(list.children).toHaveLength(1);
    expect(list.children[0]).toBe(first);
    expect(first).toHaveAttribute('data-freshness', 'stale');
    expect(first).toHaveAttribute('data-drone-id', 'drone-1');
    expect(first).toHaveAttribute('data-lat', '1.0000000');
  });
});

describe('the browser losing the network', () => {
  it('reads Disconnected at once, without waiting for the socket to notice', () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const stop = startClock();
    online.mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    expect(useClock.getState().status).toBe('disconnected');
    stop();
    online.mockRestore();
  });
});
