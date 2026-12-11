import { Router } from 'express';
import { authRoutes } from './auth.js';
import { clubRoutes } from './clubs.js';
import { eventRoutes } from './events.js';
import { suggestRoutes } from './suggest.js';

/** Wrap an async handler so a thrown AppError reaches the error middleware. */
export const handle = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

export function routes(db, deps) {
  const router = Router();
  router.use(authRoutes(db, deps));
  router.use(clubRoutes(db));
  router.use(eventRoutes(db));
  router.use(suggestRoutes(db, deps));
  return router;
}
