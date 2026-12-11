// The only file that talks to Google's sign-in servers. Injected into services/oauth.js,
// so the tests run the whole flow without the network.
import { config, googleRedirectUri } from '../config.js';

export const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

/** Decode the id_token payload and check who issued it, for whom, and that it is still valid. */
export function readIdToken(idToken, clientId, now = Date.now()) {
  const part = String(idToken ?? '').split('.')[1];
  if (!part) throw new Error('Google sent no id_token');
  const claims = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  if (!ISSUERS.has(claims.iss)) throw new Error('id_token has the wrong issuer');
  if (claims.aud !== clientId) throw new Error('id_token was issued for another app');
  if (!claims.exp || claims.exp * 1000 < now) throw new Error('id_token has expired');
  return claims;
}

/**
 * Swap the authorization code for tokens, server to server over TLS, with the client
 * secret and the PKCE verifier. The id_token comes straight from Google on this channel,
 * which is why reading its claims (and checking iss/aud/exp) is enough here.
 */
export async function exchange({ code, verifier }) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.google.clientId,
      client_secret: config.google.clientSecret,
      redirect_uri: googleRedirectUri(),
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google refused the code (${res.status} ${body.error ?? ''})`);
  return readIdToken(body.id_token, config.google.clientId);
}
