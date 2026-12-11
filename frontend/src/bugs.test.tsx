import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bug } from './bugs';
import { TelemetryPanel } from './components/TelemetryPanel';
import { config } from './config';
import { liveness, videoFreshness } from './incident/freshness';
import { freshnessConfig } from './incident/freshness.config';
import { areaStatus, useIncidentStore } from './incident/incident.store';
import { timeline } from './incident/review';
import { useTelemetryStore } from './store/telemetry.store';
import { TESTIDS } from './testids';

const store = useIncidentStore;
const me = {
  id: 'p1',
  name: 'Asha',
  role: 'field' as const,
  joinedAt: '2026-01-01T00:00:00Z',
  leftAt: null,
  presence: 'connected' as const,
  presenceAt: '2026-01-01T00:00:00Z',
  location: null,
};
const session = { incidentId: 'i1', participantId: 'p1', key: 'k', inviteToken: 't' };
const refuse = () => vi.fn(async () => new Response(JSON.stringify({ error: 'no' }), { status: 409 }));
const send = () => store.getState().sendMessage('m1', { text: 'hello', to: 'everyone', droneId: null });

describe('switchable bugs (frontend)', () => {
  beforeEach(() => {
    store.getState().close();
    store.setState({ session, participants: [me] });
    vi.stubGlobal('fetch', refuse());
  });
  afterEach(() => {
    config.bugs = '';
    vi.unstubAllGlobals();
  });

  it('no flag is on by default', () => {
    expect(bug('double_join')).toBe(false);
    expect(bug('early_success')).toBe(false);
  });

  it('early_success off: a refused message shows as failed and is not listed', async () => {
    await send();
    expect(store.getState().messages).toEqual([]);
    expect(store.getState().outbox[0].status).toBe('failed');
  });

  it('early_success on: a refused message and pin look saved', async () => {
    config.bugs = 'early_success';
    await send();
    store.getState().setMode({ kind: 'pin' });
    store.getState().mapClick(1, 2);
    await store.getState().saveDraft({ note: 'gate', category: null, droneId: null });
    expect(store.getState().messages.map((m) => m.text)).toEqual(['hello']);
    expect(store.getState().pins.map((p) => p.note)).toEqual(['gate']);
    expect(store.getState().outbox).toEqual([]);
    expect(store.getState().draft).toBeNull();
  });

  it('double_join on: joining is not marked pending and both clicks reach the server', async () => {
    config.bugs = 'double_join';
    store.getState().close();
    const fetch = refuse();
    vi.stubGlobal('fetch', fetch);
    vi.useFakeTimers();
    const clicks = [store.getState().join('t', 'Asha', 'field'), store.getState().join('t', 'Asha', 'field')];
    expect(store.getState().pending).toBeNull();
    await vi.advanceTimersByTimeAsync(1100);
    await Promise.all(clicks);
    expect(fetch).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});

describe('switchable bugs (drones and video)', () => {
  afterEach(() => {
    config.bugs = '';
    cleanup();
  });

  const frozen = { enabled: true, reconnecting: false, frameAgeMs: 30_000, openForMs: 60_000, connected: true };
  const both = () => [liveness(30_000, freshnessConfig.drone, true), videoFreshness(frozen)];

  it('frozen_live and stale_looks_live: off tells the truth, on says live', () => {
    expect(both()).toEqual(['disconnected', 'disconnected']);
    config.bugs = 'stale_looks_live';
    expect(both()).toEqual(['live', 'disconnected']);
    config.bugs = 'frozen_live';
    expect(both()).toEqual(['disconnected', 'live']);
    // A freeze in the real app also makes the player retry; the stuck picture must still read live.
    expect(videoFreshness({ ...frozen, reconnecting: true })).toBe('live');
  });

  const switchDrone = () => {
    const drone = (n: number) => ({ id: `drone-${n}`, name: `Drone ${n}`, type: 'drone' as const });
    useTelemetryStore.setState({
      devices: [drone(1), drone(2)] as never,
      data: { 'drone-1': { battery: { percent: 11 } }, 'drone-2': { battery: { percent: 22 } } } as never,
      selectedDeviceId: 'drone-1',
    });
    render(<TelemetryPanel />);
    act(() => useTelemetryStore.setState({ selectedDeviceId: 'drone-2' }));
    const panel = screen.getByTestId(TESTIDS.dronePanel);
    return [panel.dataset.droneId, screen.getByTestId(TESTIDS.telemetryBattery).textContent];
  };

  it('wrong_drone_data off: the panel shows the selected drone', () => {
    expect(switchDrone()).toEqual(['drone-2', '22 %']);
  });

  it('wrong_drone_data on: new heading, previous data', () => {
    config.bugs = 'wrong_drone_data';
    expect(switchDrone()).toEqual(['drone-2', '11 %']);
  });
});

describe('switchable bugs (several users)', () => {
  const at = '2026-01-01T00:00:00Z';
  const event = (seq: number, type: string, payload: object) =>
    ({ id: `e${seq}`, seq, at, actorId: 'p2', actorName: 'Bo', type, payload }) as never;
  const context = { incidentLocation: null, authorLocation: null, dronePosition: null };
  const shared = { droneId: null, createdBy: 'p2', createdByName: 'Bo', createdAt: at, context };
  const pin = { ...shared, id: 'pin-1', lat: 1, lon: 2, note: 'gate', category: null };
  const message = { id: 'm1', from: 'p2', fromName: 'Bo', to: 'everyone', text: 'hi', droneId: null, at, context };
  const snapshot = {
    kind: 'snapshot',
    snapshot: {
      incident: { id: 'i1', title: 'Fire', status: 'active', createdAt: at, endedAt: null, createdByName: 'Bo', location: null },
      participants: [me],
      events: [event(1, 'message_sent', { message })],
      pins: [],
      areas: [],
      messages: [message],
      lastSeq: 1,
    },
  } as never;

  beforeEach(() => {
    store.getState().close();
    store.setState({ session });
  });
  afterEach(() => {
    config.bugs = '';
  });

  const receiveAll = () => {
    store.getState().receive(snapshot);
    store.getState().receive({ kind: 'event', event: event(2, 'pin_added', { pin }) } as never);
    store.getState().receive(snapshot); // older than what we have: ignored
    const replay = JSON.parse(JSON.stringify(snapshot));
    replay.snapshot.lastSeq = 2;
    replay.snapshot.pins = [pin];
    const pinsLive = store.getState().pins.length;
    store.getState().receive(replay); // what a reconnect delivers
    return { pinsLive, messages: store.getState().messages.length };
  };

  it('off: one pin and one message', () => {
    expect(receiveAll()).toEqual({ pinsLive: 1, messages: 1 });
  });

  it('pin_twice on: someone else’s pin is listed twice', () => {
    config.bugs = 'pin_twice';
    expect(receiveAll()).toEqual({ pinsLive: 2, messages: 1 });
  });

  it('reconnect_dupes on: the replayed chat is added again', () => {
    config.bugs = 'reconnect_dupes';
    expect(receiveAll()).toEqual({ pinsLive: 1, messages: 2 });
  });

  it('history_order: off keeps seq order, on files messages last', () => {
    const events = [event(1, 'message_sent', { message }), event(2, 'incident_ended', { endedAt: at })];
    const order = () => timeline(events, (id) => id).map((e) => e.seq);
    expect(order()).toEqual([1, 2]);
    config.bugs = 'history_order';
    expect(order()).toEqual([2, 1]);
  });

  it('old_area_current: off marks a replaced area, on shows it as current', () => {
    const area = { ...shared, id: 'a1', label: 'zone', status: 'replaced' } as never;
    expect(areaStatus(area)).toBe('replaced');
    config.bugs = 'old_area_current';
    expect(areaStatus(area)).toBe('current');
  });
});
