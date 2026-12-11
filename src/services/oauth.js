// Sign in with Google: the OpenID Connect authorization-code flow, run on the server.
//   begin()    -> the URL to send the browser to, plus `state` and the PKCE `verifier` to remember in a cookie
//   complete() -> checks state, swaps the code for an id_token (injected `exchange`), finds or links the account
//
// `state` stops login CSRF: a callback that did not start in this browser is refused.
// PKCE (S256) binds the code to whoever began the flow, so a code stolen in transit is useless.
import { createHash, randomBytes } from 'node:crypto';
import { config, googleRedirectUri } from '../config.js';
import { AppError, badRequest, conflict, unauthorized } from '../errors.js';
import * as users from '../data/users.js';
import { publicUser, startSession } from './auth.js';
import { AUTH_URL, exchange as googleExchange } from '../providers/google.js';

const PROVIDER = 'google';

export const isConfigured = () => Boolean(config.google.clientId && config.google.clientSecret);

export function begin() {
  if (!isConfigured()) throw new AppError(503, 'Signing in with Google is not set up on this server yet.');
  const state = randomBytes(16).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: googleRedirectUri(),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return { url: url.toString(), state, verifier };
}

/** Find the account for these Google claims, linking or creating as the rules allow. */
export async function accountFor(db, claims) {
  const known = await users.identity(db, PROVIDER, claims.sub);
  if (known) return users.byId(db, known.userId);

  const email = String(claims.email ?? '').trim();
  if (!email) throw badRequest('Google did not share an email address.');
  const existing = await users.byEmail(db, email);
  if (existing) {
    // Linking by email is only safe when Google vouches for the email. Otherwise anyone could
    // create a Google account with somebody else's address and walk into their account.
    if (claims.email_verified !== true) {
      throw conflict('Sign in with your password first: Google has not verified this email address.');
    }
    await users.addIdentity(db, { userId: existing.id, provider: PROVIDER, accountId: claims.sub, email });
    return existing;
  }
  const user = await users.create(db, { email, name: String(claims.name || email.split('@')[0]).slice(0, 60) });
  await users.addIdentity(db, { userId: user.id, provider: PROVIDER, accountId: claims.sub, email });
  return user;
}

export async function complete(db, { code, state, expectedState, verifier }, exchange = googleExchange) {
  if (!state || !expectedState || state !== expectedState) throw unauthorized('That sign-in did not start in this browser. Please try again.');
  if (!code) throw badRequest('Google did not send a sign-in code.');
  let claims;
  try {
    claims = await exchange({ code, verifier });
  } catch (error) {
    console.error('[oauth] exchange failed:', error.message);
    throw unauthorized('Google sign-in failed. Please try again.');
  }
  const user = await db.tx((t) => accountFor(t, claims));
  return { user: publicUser(user), token: await startSession(db, user.id) };
}
