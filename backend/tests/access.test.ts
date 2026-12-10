import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OWNER_KEY_HEADER, PARTICIPANT_KEY_HEADER } from '@cockpit/protocol';
import { harness, type Harness } from './helpers';

let h: Harness;
beforeAll(async () => (h = await harness()));
afterAll(() => h.close());

describe('invite link and access', () => {
  it('starting returns a long random invite token and an owner key; a retry returns the same', async () => {
    const key = h.unique();
    const a = await h.start('Fire', key);
    const b = await h.start('Fire', key);
    expect(b).toEqual(a);
    expect(a.inviteToken.length).toBeGreaterThanOrEqual(32);
    expect(a.ownerKey).not.toBe(a.inviteToken);
  });

  it('a wrong token gives a generic error, and there is no list of incidents', async () => {
    await h.start();
    const res = await h.api().get('/api/invites/wrong-token');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'this invite link is not valid' });
    expect((await h.api().get('/api/incidents')).status).toBe(404);
  });

  it('a retried join returns the same person and key', async () => {
    const inc = await h.start();
    const extra = { clientId: 'tab-1', idempotencyKey: 'k-1' };
    const a = await h.join(inc, 'Chief', 'field', extra);
    const b = await h.join(inc, 'Chief', 'field', extra);
    expect(b.key).toBe(a.key);
    expect(b.participant.id).toBe(a.participant.id);
    expect((await h.read(a)).body.participants).toHaveLength(1);
  });

  it('someone who is not a member cannot read or post anything', async () => {
    const inc = await h.start();
    const chief = await h.join(inc, 'Chief');
    const other = await h.join(await h.start(), 'Outsider');
    const id = inc.incident.id;
    for (const path of ['', '/events?afterSeq=0']) {
      expect((await h.api().get(`/api/incidents/${id}${path}`)).status).toBe(404);
      expect((await h.api().get(`/api/incidents/${id}${path}`).set(PARTICIPANT_KEY_HEADER, other.key)).status).toBe(404);
    }
    const asOther = { ...other, incidentId: id };
    expect((await h.post(asOther, 'messages', { id: h.unique(), to: 'everyone', text: 'hi' })).status).toBe(401);
    expect((await h.post(asOther, 'pins', { id: h.unique(), lat: 1, lon: 1, note: 'x' })).status).toBe(401);
    expect((await h.post(asOther, 'location', { lat: 1, lon: 1 })).status).toBe(401);
    expect((await h.read(chief)).status).toBe(200);
  });

  it('only the owner can end', async () => {
    const inc = await h.start();
    const owner = await h.join(inc, 'Ravi', 'owner');
    const chief = await h.join(inc, 'Chief');
    expect((await h.post(chief, 'end')).status).toBe(403);
    expect((await h.api().post(`/api/incidents/${inc.incident.id}/end`)).status).toBe(404);
    expect((await h.post(owner, 'end')).body.incident.status).toBe('ended');
  });

  it('declaring yourself owner without the owner key is refused', async () => {
    const inc = await h.start();
    const res = await h.api().post(`/api/invites/${inc.inviteToken}/join`).send({ name: 'X', role: 'owner', clientId: 'c', idempotencyKey: 'k' });
    expect(res.status).toBe(403);
  });

  it('after the end the link, joining, reading and posting are all refused', async () => {
    const inc = await h.start();
    const chief = await h.join(inc, 'Chief');
    await h.end(inc);
    expect((await h.api().get(`/api/invites/${inc.inviteToken}`)).status).toBe(404);
    expect((await h.join(inc, 'Late')).status).toBe(404);
    expect((await h.read(chief)).status).toBe(404);
    expect((await h.post(chief, 'messages', { id: h.unique(), to: 'everyone', text: 'hi' })).status).toBe(409);
    expect((await h.post(chief, 'pins', { id: h.unique(), lat: 1, lon: 1, note: 'x' })).status).toBe(409);
    expect((await h.post(chief, 'location', { lat: 1, lon: 1 })).status).toBe(409);
    expect((await h.listen(chief)).received[0]).toEqual({ kind: 'refused', reason: 'ended' });
  });

  it('the closed record is readable by the owner and by a review token, and cannot be changed', async () => {
    const inc = await h.start();
    const chief = await h.join(inc, 'Chief');
    await h.post(chief, 'pins', { id: 'pin-1', lat: 1, lon: 2, note: 'gas' });
    const link = await h.api().post(`/api/incidents/${inc.incident.id}/review-token`).set(OWNER_KEY_HEADER, inc.ownerKey);
    const token = link.body.reviewToken as string;
    expect((await h.api().get(`/api/review/${token}`)).status).toBe(404); // not ended yet
    await h.end(inc);
    const before = (await h.record(inc, '/events?afterSeq=0')).body;
    const reviewed = await h.api().get(`/api/review/${token}`);
    expect(reviewed.body.events).toEqual(before.events);
    expect((await h.api().get('/api/review/nope')).status).toBe(404);

    const id = inc.incident.id;
    const targets = [`/api/incidents/${id}`, `/api/incidents/${id}/events/${before.events[0].id}`, `/api/incidents/${id}/pins/pin-1`, `/api/review/${token}`];
    for (const url of targets) {
      for (const verb of ['put', 'patch', 'delete'] as const) {
        expect((await h.api()[verb](url).set(OWNER_KEY_HEADER, inc.ownerKey).send({ note: 'edited' })).status).toBe(405);
      }
    }
    expect((await h.record(inc, '/events?afterSeq=0')).body).toEqual(before);
  });

  it('only the owner can make a review link', async () => {
    const inc = await h.start();
    const chief = await h.join(inc, 'Chief');
    expect((await h.post(chief, 'review-token')).status).toBe(404);
  });

  it('serves the freshness thresholds', async () => {
    const res = await h.api().get('/api/config/freshness');
    expect(res.body.drone.liveMaxMs).toBeGreaterThan(0);
    expect(res.body.participant.staleMaxMs).toBeGreaterThan(res.body.participant.delayedMaxMs);
  });
});
