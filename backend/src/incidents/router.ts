import { Router, type ErrorRequestHandler, type Request, type Response } from 'express';
import { PARTICIPANT_KEY_HEADER } from '@cockpit/protocol';
import { IncidentError, type IncidentStore } from './store.js';

export function incidentRouter(store: IncidentStore): Router {
  const r = Router();

  const handle = (fn: (req: Request) => unknown) => (req: Request, res: Response) => {
    try {
      res.json(fn(req));
    } catch (e) {
      if (!(e instanceof IncidentError)) throw e;
      res.status(e.status).json({ error: e.message });
    }
  };

  r.get('/', handle(() => ({ incidents: store.list() })));
  r.post('/', handle((req) => ({ incident: store.create(req.body ?? {}) })));
  r.get(
    '/:id',
    handle((req) => store.snapshot(req.params.id, store.viewerFor(req.params.id, req.get(PARTICIPANT_KEY_HEADER)))),
  );
  r.get(
    '/:id/events',
    handle((req) =>
      store.eventsAfter(
        req.params.id,
        req.query.afterSeq,
        store.viewerFor(req.params.id, req.get(PARTICIPANT_KEY_HEADER)),
      ),
    ),
  );
  r.post(
    '/:id/pins',
    handle((req) => ({ pin: store.addPin(req.params.id, req.body ?? {}, req.get(PARTICIPANT_KEY_HEADER)) })),
  );
  r.post(
    '/:id/messages',
    handle((req) => ({ message: store.sendMessage(req.params.id, req.body ?? {}, req.get(PARTICIPANT_KEY_HEADER)) })),
  );
  r.post('/:id/join', handle((req) => store.join(req.params.id, req.body ?? {})));
  r.post(
    '/:id/leave',
    handle((req) => {
      store.leave(req.params.id, req.body?.participantId, req.get(PARTICIPANT_KEY_HEADER));
      return { ok: true };
    }),
  );
  r.post(
    '/:id/end',
    handle((req) => ({ incident: store.end(req.params.id, req.body?.participantId, req.get(PARTICIPANT_KEY_HEADER)) })),
  );
  r.use((_req, res) => res.status(404).json({ error: 'not found' }));

  return r;
}

/** Keeps errors (such as a broken JSON body) as plain JSON instead of Express's HTML page. */
export const incidentErrors: ErrorRequestHandler = (err, _req, res, _next) => {
  const status = typeof err?.status === 'number' ? err.status : 500;
  res.status(status).json({ error: status === 500 ? 'server error' : 'invalid request' });
};
