// Sign-up, sign-in, sign-out, the current user, the MCP token, and Sign in with Google.
import { Router } from 'express';
import { config } from '../config.js';
import * as auth from '../services/auth.js';
import * as oauth from '../services/oauth.js';
import { rateLimit, SESSION_COOKIE } from '../http/app.js';
import { handle } from './index.js';

const FLOW_COOKIE = 'google_flow';

export function authRoutes(db, { googleExchange, signInLimit = 20 } = {}) {
  const router = Router();
  const limited = rateLimit({ max: signInLimit });
  const signIn = (res, { user, token }, status = 200) => {
    res.cookie(SESSION_COOKIE, token, auth.cookieOptions());
    res.status(status).json({ user });
  };

  router.post('/auth/register', limited, handle(async (req, res) => signIn(res, await auth.register(db, req.body ?? {}), 201)));
  router.post('/auth/login', limited, handle(async (req, res) => signIn(res, await auth.login(db, req.body ?? {}))));

  router.post('/auth/logout', handle(async (req, res) => {
    await auth.logout(db, req.token);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.status(204).end();
  }));

  router.get('/me', handle(async (req, res) => {
    const user = auth.requireUser(req.user);
    res.json({ user: auth.publicUser(user), google: oauth.isConfigured() });
  }));

  router.post('/me/mcp-token', handle(async (req, res) => {
    res.status(201).json({ token: await auth.createMcpToken(db, req.user) });
  }));

  router.get('/auth/providers', (req, res) => res.json({ google: oauth.isConfigured() }));

  // Step 1: remember state + PKCE verifier in a short-lived HttpOnly cookie, send the browser to Google.
  router.get('/auth/google', handle(async (req, res) => {
    const { url, state, verifier } = oauth.begin();
    res.cookie(FLOW_COOKIE, `${state}.${verifier}`, { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/api/auth/google', maxAge: 10 * 60 * 1000 });
    res.redirect(url);
  }));

  // Step 3: Google sends the browser back here with ?code&state.
  router.get('/auth/google/callback', async (req, res) => {
    const [expectedState, verifier] = String(req.headers.cookie ?? '').split(';').map((c) => c.trim())
      .find((c) => c.startsWith(`${FLOW_COOKIE}=`))?.slice(FLOW_COOKIE.length + 1).split('.') ?? [];
    res.clearCookie(FLOW_COOKIE, { path: '/api/auth/google' });
    try {
      const result = await oauth.complete(db, { code: req.query.code, state: req.query.state, expectedState, verifier }, googleExchange);
      res.cookie(SESSION_COOKIE, result.token, auth.cookieOptions());
      res.redirect('/#/events');
    } catch (error) {
      const message = error.status && error.status < 500 ? error.message : 'Google sign-in failed. Please try again.';
      res.redirect(`/#/signin?error=${encodeURIComponent(message)}`);
    }
  });
  return router;
}
