import { brokenRules } from '@cockpit/protocol';
import type { Area, ChatMessage, Participant } from '@cockpit/protocol';
import { deliveryOf } from './delivery';
import { networkConfig, noteRoundTrip, useNetwork } from './network';
import { summarise } from './summary';

const person = (id: string, left = false): Participant => ({
  id, name: id, role: 'field', joinedAt: '', leftAt: left ? 'x' : null, presence: 'connected', presenceAt: '', location: null,
});

describe('delivery', () => {
  it('counts only recipients who confirmed, not the sender or people who left', () => {
    const m = { from: 'a', to: 'everyone', deliveredTo: ['b'], acknowledgedBy: [] } as unknown as ChatMessage;
    expect(deliveryOf(m, [person('a'), person('b'), person('c'), person('d', true)])).toEqual({ recipients: 2, delivered: 1, acknowledged: 0 });
  });
});

describe('warning rules', () => {
  it('fire on the configured limits and ignore missing or odd values', () => {
    expect(brokenRules({ battery: { percent: 25 } }).map((r) => r.code)).toEqual(['BATTERY_LOW']);
    expect(brokenRules({ battery: { percent: 10 } }).map((r) => r.code)).toEqual(['BATTERY_LOW', 'BATTERY_CRITICAL']);
    expect(brokenRules({ battery: { percent: 30 } })).toEqual([]);
    expect(brokenRules({ battery: { percent: 'low' } })).toEqual([]);
    expect(brokenRules({})).toEqual([]);
    expect(brokenRules({ gas: { ppm: 90 } }, [{ code: 'GAS', path: 'gas.ppm', above: 50, level: 'critical', message: 'Gas' }])).toHaveLength(1);
  });
});

describe('a slow connection', () => {
  it('is only declared after several slow round trips, and clears on a quick one', () => {
    for (let i = 0; i < networkConfig.slowInARow - 1; i++) noteRoundTrip(networkConfig.slowMs + 1);
    expect(useNetwork.getState().slow).toBe(false);
    noteRoundTrip(networkConfig.slowMs + 1);
    expect(useNetwork.getState().slow).toBe(true);
    noteRoundTrip(100);
    expect(useNetwork.getState().slow).toBe(false);
  });
});

describe('the summary', () => {
  it('reports only the boundaries still in force', () => {
    const areas = [{ id: '1', status: 'replaced' }, { id: '2', status: 'current' }] as unknown as Area[];
    const s = summarise({ participants: [], pins: [], areas, requests: [], messages: [], selfId: 'a' });
    expect(s.areas.map((a) => a.id)).toEqual(['2']);
  });
});
