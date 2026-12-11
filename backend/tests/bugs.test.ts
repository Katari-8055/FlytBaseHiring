/** Each server-side defect does its one thing only when its flag is on. */
import { afterEach, describe, expect, it } from 'vitest';
import { OWNER_KEY_HEADER } from '@cockpit/protocol';
import { harness, type Harness } from './helpers';

let h: Harness;
const withBug = async (name: string) => {
  process.env.BUGS = name;
  h = await harness();
  return h;
};
afterEach(() => {
  delete process.env.BUGS;
  h.close();
});

describe('server defects', () => {
  it('double_join: a retried join adds the same person twice', async () => {
    await withBug('double_join');
    const inc = await h.start();
    const extra = { clientId: 'c', idempotencyKey: 'k' };
    const a = await h.join(inc, 'Chief', 'field', extra);
    await h.join(inc, 'Chief', 'field', extra);
    expect((await h.read(a)).body.participants).toHaveLength(2);
  });

  it('ended_still_open: link, join and posting work after the end', async () => {
    await withBug('ended_still_open');
    const inc = await h.start();
    const a = await h.join(inc, 'A');
    await h.end(inc);
    expect((await h.api().get(`/api/invites/${inc.inviteToken}`)).status).toBe(200);
    expect((await h.post(a, 'messages', { id: 'm', to: 'everyone', text: 'x' })).status).toBe(200);
  });

  it('record_editable: an entry can be removed from the closed record', async () => {
    await withBug('record_editable');
    const inc = await h.start();
    await h.end(inc);
    const events = (await h.record(inc, '/events')).body.events;
    const res = await h.api().delete(`/api/incidents/${inc.incident.id}/events/${events[0].id}`).set(OWNER_KEY_HEADER, inc.ownerKey);
    expect(res.status).toBe(200);
    expect((await h.record(inc, '/events')).body.events).toHaveLength(events.length - 1);
  });

  it('history_missing: pins are left out of the record', async () => {
    await withBug('history_missing');
    const inc = await h.start();
    const a = await h.join(inc, 'A');
    await h.post(a, 'pins', { id: 'p', lat: 1, lon: 1, note: 'x' });
    await h.end(inc);
    const body = (await h.record(inc)).body;
    expect(body.pins).toEqual([]);
    expect(body.events.some((e: { type: string }) => e.type === 'pin_added')).toBe(false);
  });

  it('ghost_presence: a closed socket stays connected', async () => {
    await withBug('ghost_presence');
    const inc = await h.start();
    const a = await h.join(inc, 'A');
    const l = await h.listen(a);
    l.socket.close();
    await new Promise((r) => setTimeout(r, 2600));
    expect((await h.read(a)).body.participants[0].presence).toBe('connected');
  }, 10000);

  it('non_owner_end: a self-declared owner can end', async () => {
    await withBug('non_owner_end');
    const inc = await h.start();
    const res = await h.api().post(`/api/invites/${inc.inviteToken}/join`).send({ name: 'X', role: 'owner', clientId: 'c', idempotencyKey: 'k' });
    expect(res.status).toBe(200);
    const end = await h.post({ status: 200, ...res.body }, 'end');
    expect(end.body.incident.status).toBe('ended');
  });

  it('dm_leak: a third person receives a private message', async () => {
    await withBug('dm_leak');
    const inc = await h.start();
    const [a, b, c] = [await h.join(inc, 'A'), await h.join(inc, 'B'), await h.join(inc, 'C')];
    const third = await h.listen(c);
    await h.post(a, 'messages', { id: 'm', to: [b.participant.id], text: 'private-text' });
    await expect.poll(() => JSON.stringify(third.received)).toContain('private-text');
  });
});
