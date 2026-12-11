import { Router } from 'express';
import { suggest } from '../services/suggest.js';
import { handle } from './index.js';

/** The route only passes the request through; the model call and every rule live in the service. */
export function suggestRoutes(db, { modelClient } = {}) {
  const router = Router();
  router.post('/suggestions/event-details', handle(async (req, res) => {
    res.json({ suggestion: await suggest(db, req.user, req.body ?? {}, modelClient ? { client: modelClient } : undefined) });
  }));
  return router;
}
