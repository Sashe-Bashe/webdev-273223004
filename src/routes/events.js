import { Router } from 'express';
import * as events from '../services/events.js';
import * as registrations from '../services/registrations.js';
import { TAGS } from '../services/tags.js';
import { handle } from './index.js';

export function eventRoutes(db) {
  const router = Router();
  router.get('/tags', (req, res) => res.json({ tags: TAGS }));
  router.get('/events', handle(async (req, res) => res.json({ events: await events.upcoming(db, { tag: req.query.tag }) })));
  router.get('/events/managed', handle(async (req, res) => res.json({ events: await events.managed(db, req.user) })));
  router.get('/events/:id', handle(async (req, res) => res.json({ event: await events.get(db, req.user, req.params.id) })));
  router.patch('/events/:id', handle(async (req, res) => res.json({ event: await events.update(db, req.user, req.params.id, req.body ?? {}) })));
  router.delete('/events/:id', handle(async (req, res) => {
    await events.remove(db, req.user, req.params.id);
    res.status(204).end();
  }));

  router.post('/events/:id/registrations', handle(async (req, res) => {
    res.status(201).json({ event: await registrations.register(db, req.user, req.params.id), message: "You're registered." });
  }));
  router.delete('/events/:id/registrations/me', handle(async (req, res) => {
    await registrations.cancel(db, req.user, req.params.id);
    res.status(204).end();
  }));
  router.get('/me/registrations', handle(async (req, res) => res.json({ events: await registrations.mine(db, req.user) })));
  return router;
}
