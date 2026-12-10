import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bug } from './bugs';
import { TelemetryPanel } from './components/TelemetryPanel';
import { config } from './config';
import { freshnessOf, videoStatus } from './incident/freshness';
import { useIncidentStore } from './incident/incident.store';
import { timeline } from './incident/review';
import { useTelemetryStore } from './store/telemetry.store';
import { TESTIDS } from './testids';

const store = useIncidentStore;
const me = { id: 'p1', name: 'Asha', joinedAt: '2026-01-01T00:00:00Z', leftAt: null };
const refuse = () => vi.fn(async () => new Response(JSON.stringify({ error: 'no' }), { status: 409 }));
const send = () => store.getState().sendMessage('m1', { text: 'hello', to: 'everyone', droneId: null });

describe('switchable bugs (frontend)', () => {
  beforeEach(() => {
    store.getState().close();
    store.setState({ session: { incidentId: 'i1', participantId: 'p1', key: 'k' }, participants: [me] });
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
    store.getState().placePin(1, 2);
    await store.getState().savePin({ note: 'gate', category: null, droneId: null });
    expect(store.getState().messages.map((m) => m.text)).toEqual(['hello']);
    expect(store.getState().pins.map((p) => p.note)).toEqual(['gate']);
    expect(store.getState().outbox).toEqual([]);
    expect(store.getState().pinDraft).toBeNull();
  });

  it('double_join on: joining is not marked pending and both clicks reach the server', async () => {
    config.bugs = 'double_join';
    store.getState().close();
    const fetch = refuse();
    vi.stubGlobal('fetch', fetch);
    vi.useFakeTimers();
    const clicks = [store.getState().join('i1', 'Asha'), store.getState().join('i1', 'Asha')];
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

  const frozen = { enabled: true, reconnecting: false, frameAgeMs: 30_000, connected: true };

  it('frozen_live and stale_looks_live: off tells the truth, on says live', () => {
    expect([freshnessOf(30_000, true), videoStatus(frozen)]).toEqual(['lost', 'frozen']);
    config.bugs = 'stale_looks_live';
    expect([freshnessOf(30_000, true), videoStatus(frozen)]).toEqual(['live', 'frozen']);
    config.bugs = 'frozen_live';
    expect([freshnessOf(30_000, true), videoStatus(frozen)]).toEqual(['lost', 'live']);
    // A freeze in the real app also makes the player retry; the stuck picture must still read live.
    expect(videoStatus({ ...frozen, reconnecting: true })).toBe('live');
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
  const pin = { id: 'pin-1', lat: 1, lon: 2, note: 'gate', category: null, droneId: null, createdBy: 'p2', createdByName: 'Bo', createdAt: at };
  const message = { id: 'm1', from: 'p2', fromName: 'Bo', to: 'everyone', text: 'hi', droneId: null, at };
  const snapshot = {
    kind: 'snapshot',
    snapshot: {
      incident: { id: 'i1', title: 'Fire', status: 'active', createdAt: at, endedAt: null, createdByName: 'Bo' },
      participants: [me],
      events: [event(1, 'message_sent', { message })],
      pins: [],
      messages: [message],
      lastSeq: 1,
    },
  } as never;

  beforeEach(() => {
    store.getState().close();
    store.setState({ session: { incidentId: 'i1', participantId: 'p1', key: 'k' } });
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
});
