import { Router } from 'express';
import * as clubs from '../services/clubs.js';
import * as events from '../services/events.js';
import { handle } from './index.js';

export function clubRoutes(db) {
  const router = Router();
  router.get('/clubs', handle(async (req, res) => res.json({ clubs: await clubs.list(db, req.user) })));
  router.post('/clubs', handle(async (req, res) => res.status(201).json({ club: await clubs.create(db, req.user, req.body ?? {}) })));
  router.post('/clubs/:id/members', handle(async (req, res) => res.status(201).json(await clubs.join(db, req.user, req.params.id))));
  router.delete('/clubs/:id/members/me', handle(async (req, res) => {
    await clubs.leave(db, req.user, req.params.id);
    res.status(204).end();
  }));
  router.post('/clubs/:id/events', handle(async (req, res) => {
    res.status(201).json({ event: await events.create(db, req.user, req.params.id, req.body ?? {}) });
  }));
  return router;
}
