// The Express app: shared middleware, the routes, the static front end, and the one place
// that turns a thrown error into an HTTP answer.
import express from 'express';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { AppError } from '../errors.js';
import { userForToken } from '../services/auth.js';
import { routes } from '../routes/index.js';

const webDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
export const SESSION_COOKIE = 'sid';

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch (error) {
      if (!(error instanceof URIError)) throw error;
      // Ignore only this cookie, retaining other valid entries.
    }
  }
  return out;
}

/**
 * CSRF guard. A write must be JSON (a plain HTML form cannot send that cross-site without a
 * CORS preflight, which we never allow) and, when the browser says where it came from, from us.
 * SameSite=Lax on the cookie is the second layer.
 */
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  const self = `${req.protocol}://${req.get('host')}`;
  if (origin && origin !== self && origin !== config.publicBaseUrl) {
    return res.status(403).json({ error: 'This request came from another site and was refused.' });
  }
  const hasBody = Number(req.get('content-length') ?? 0) > 0 || req.get('transfer-encoding');
  if (hasBody && !req.is('application/json')) {
    return res.status(403).json({ error: 'Send JSON: other request formats are refused.' });
  }
  next();
}

/** A small fixed-window limiter, per IP, for the sign-in endpoints. Enough to slow password guessing. */
export function rateLimit({ windowMs = 10 * 60 * 1000, max = 20 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const entry = hits.get(req.ip);
    if (!entry || entry.reset < now) hits.set(req.ip, { count: 1, reset: now + windowMs });
    else if (++entry.count > max) return res.status(429).json({ error: 'Too many attempts. Wait a few minutes and try again.' });
    next();
  };
}

export function createApp(db, deps = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Render terminates TLS in front of us
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'",
    });
    next();
  });
  app.get('/health', (req, res) => res.json({ ok: true }));
  app.use('/api', csrfGuard, express.json({ limit: '20kb' }));

  app.use('/api', async (req, res, next) => {
    try {
      req.token = parseCookies(req.headers.cookie)[SESSION_COOKIE] || null;
      req.user = await userForToken(db, req.token);
      next();
    } catch (error) {
      next(error);
    }
  });

  app.use('/api', routes(db, deps));
  app.use('/api', (req, res) => res.status(404).json({ error: 'There is no such API endpoint.' }));

  app.use(express.static(webDir, { extensions: ['html'] }));

  // Errors: a service's AppError keeps its status and sentence; anything else is logged
  // here and the client gets a sentence, never a stack trace or a database message.
  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (error instanceof AppError) return res.status(error.status).json({ error: error.message });
    if (error?.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' });
    if (error?.type === 'entity.too.large') return res.status(413).json({ error: 'The request is too large.' });
    console.error('[http] unexpected error:', error);
    res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
  });
  return app;
}
