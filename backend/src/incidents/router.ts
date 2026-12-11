import { Router, type ErrorRequestHandler, type Request, type Response } from 'express';
import { OWNER_KEY_HEADER, PARTICIPANT_KEY_HEADER } from '@cockpit/protocol';
import { bug } from '../bugs.js';
import { IncidentError, type IncidentStore } from './store.js';

const handle = (fn: (req: Request) => unknown) => (req: Request, res: Response) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(fn(req));
  } catch (e) {
    if (!(e instanceof IncidentError)) throw e;
    res.status(e.status).json({ error: e.message });
  }
};

const key = (req: Request) => req.get(PARTICIPANT_KEY_HEADER);
const ownerKey = (req: Request) => req.get(OWNER_KEY_HEADER);

/** /api/invites: what a person with an invite link can do before they are in. */
export function inviteRouter(store: IncidentStore): Router {
  const r = Router();
  r.get('/:token', handle((req) => store.invite(req.params.token)));
  r.post('/:token/join', handle((req) => store.join(req.params.token, req.body ?? {}, ownerKey(req))));
  r.use((_req, res) => res.status(404).json({ error: 'not found' }));
  return r;
}

/** /api/review: the closed record, read only. */
export function reviewRouter(store: IncidentStore): Router {
  const r = Router();
  r.get('/:token', handle((req) => store.review(req.params.token)));
  r.use((req, res) =>
    req.method === 'GET' ? res.status(404).json({ error: 'not found' }) : res.status(405).json({ error: 'the record is read-only' }),
  );
  return r;
}

export function incidentRouter(store: IncidentStore): Router {
  const r = Router();
  const viewer = (req: Request) => store.viewer(req.params.id, { key: key(req), ownerKey: ownerKey(req) });

  // There is deliberately no list of incidents: nobody may discover one they were not invited to.
  r.post('/', handle((req) => store.create(req.body ?? {})));
  r.get('/:id', handle((req) => store.snapshot(req.params.id, viewer(req))));
  r.get('/:id/events', handle((req) => store.eventsAfter(req.params.id, req.query.afterSeq, viewer(req))));
  r.post('/:id/pins', handle((req) => ({ pin: store.addPin(req.params.id, req.body ?? {}, key(req)) })));
  r.post('/:id/areas', handle((req) => ({ area: store.addArea(req.params.id, req.body ?? {}, key(req)) })));
  r.post('/:id/messages', handle((req) => ({ message: store.sendMessage(req.params.id, req.body ?? {}, key(req)) })));
  r.post(
    '/:id/messages/:messageId/receipt',
    handle((req) => ({ message: store.receipt(req.params.id, req.params.messageId, req.body ?? {}, key(req)) })),
  );
  r.post('/:id/requests', handle((req) => ({ request: store.addRequest(req.params.id, req.body ?? {}, key(req)) })));
  r.post(
    '/:id/requests/:requestId',
    handle((req) => ({ request: store.updateRequest(req.params.id, req.params.requestId, req.body ?? {}, key(req)) })),
  );
  r.post(
    '/:id/location',
    handle((req) => {
      store.setLocation(req.params.id, req.body ?? {}, key(req));
      return { ok: true };
    }),
  );
  r.post(
    '/:id/incident-location',
    handle((req) => ({ incident: store.setIncidentLocation(req.params.id, req.body ?? {}, key(req)) })),
  );
  r.post(
    '/:id/leave',
    handle((req) => {
      store.leave(req.params.id, req.body?.participantId, key(req));
      return { ok: true };
    }),
  );
  r.post(
    '/:id/end',
    handle((req) => ({
      incident: store.end(req.params.id, { ownerKey: ownerKey(req), participantId: req.body?.participantId, key: key(req) }),
    })),
  );
  r.post('/:id/review-token', handle((req) => store.createReviewToken(req.params.id, ownerKey(req))));

  // BUG record_editable: the record accepts a request to remove one of its entries.
  if (bug('record_editable')) {
    r.delete(
      '/:id/events/:eventId',
      handle((req) => {
        store.tamper(req.params.id, req.params.eventId);
        return { ok: true };
      }),
    );
  }
  // Nothing that was recorded can be changed or removed.
  r.use((req, res) =>
    ['PUT', 'PATCH', 'DELETE'].includes(req.method)
      ? res.status(405).json({ error: 'the record is read-only' })
      : res.status(404).json({ error: 'not found' }),
  );

  return r;
}

/** Keeps errors (such as a broken JSON body) as plain JSON instead of Express's HTML page. */
export const incidentErrors: ErrorRequestHandler = (err, _req, res, _next) => {
  const status = typeof err?.status === 'number' ? err.status : 500;
  res.status(status).json({ error: status === 500 ? 'server error' : 'invalid request' });
};
