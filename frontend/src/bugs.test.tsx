import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bug } from './bugs';
import { config } from './config';
import { useIncidentStore } from './incident/incident.store';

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
