import { afterEach, describe, expect, it } from 'vitest';
import { IncidentStore } from '../src/incidents/store.js';

const joinTwice = () => {
  const store = new IncidentStore();
  const { id } = store.create({ title: 'Fire', createdByName: 'Asha' });
  const body = { name: 'Bo', clientId: 'tab-1', idempotencyKey: 'try-1' };
  store.join(id, body);
  store.join(id, body);
  return store.snapshot(id).participants.length;
};

describe('switchable bugs (backend)', () => {
  afterEach(() => delete process.env.BUGS);

  it('double_join off: the repeated request adds nobody', () => {
    expect(joinTwice()).toBe(1);
  });

  it('double_join on: the repeated request adds the same person again', () => {
    process.env.BUGS = 'early_success, double_join';
    expect(joinTwice()).toBe(2);
  });
});
