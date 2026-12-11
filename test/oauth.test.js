// Sign in with Google, without Google: the code exchange is injected, so these tests run the
// whole flow (state, PKCE, account matching) with no network.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { config } from '../src/config.js';
import { createApp } from '../src/http/app.js';
import * as oauth from '../src/services/oauth.js';
import { readIdToken } from '../src/providers/google.js';
import { freshDb } from './helpers.js';
import * as auth from '../src/services/auth.js';

let db;
before(async () => {
  db = await freshDb();
  config.google.clientId = 'test-client.apps.googleusercontent.com';
  config.google.clientSecret = 'test-secret';
});
after(async () => {
  config.google.clientId = '';
  config.google.clientSecret = '';
  await db.close();
});

const claims = (over = {}) => ({ sub: `g-${Math.random()}`, email: 'someone@gmail.com', email_verified: true, name: 'Some One', ...over });
const exchangeWith = (c) => async () => c;
const count = async (table) => (await db.one(`SELECT count(*)::int AS n FROM ${table}`)).n;

test('begin sends Google a state and an S256 PKCE challenge of the verifier', () => {
  const { url, state, verifier } = oauth.begin();
  const params = new URL(url).searchParams;
  assert.equal(params.get('state'), state);
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.equal(params.get('code_challenge'), createHash('sha256').update(verifier).digest('base64url'));
  assert.equal(params.get('client_id'), config.google.clientId);
  assert.ok(!url.includes(config.google.clientSecret), 'the secret never goes to the browser');
});

test('AC-3 a verified Google email links to the existing account', async () => {
  const { user } = await auth.register(db, { email: 'linked@test.dev', name: 'Linked', password: 'password-123' });
  const usersBefore = await count('users');
  const result = await oauth.complete(db, { code: 'c', state: 's', expectedState: 's', verifier: 'v' }, exchangeWith(claims({ email: 'LINKED@test.dev' })));
  assert.equal(result.user.id, user.id);
  assert.equal(await count('users'), usersBefore);
  assert.equal((await db.query('SELECT * FROM identities WHERE user_id = $1', [user.id])).length, 1);
  assert.equal((await auth.userForToken(db, result.token)).id, user.id);
});

test('AC-3 the same Google account signs into the same user next time, by sub', async () => {
  const c = claims({ email: 'repeat@gmail.com' });
  const first = await oauth.complete(db, { code: 'c', state: 's', expectedState: 's' }, exchangeWith(c));
  const second = await oauth.complete(db, { code: 'c', state: 's', expectedState: 's' }, exchangeWith({ ...c, email: 'changed@gmail.com' }));
  assert.equal(second.user.id, first.user.id);
});

test('a new Google user gets a new account with no password', async () => {
  const result = await oauth.complete(db, { code: 'c', state: 's', expectedState: 's' }, exchangeWith(claims({ email: 'fresh@gmail.com', name: '' })));
  const row = await db.one('SELECT name, password_hash FROM users WHERE id = $1', [result.user.id]);
  assert.equal(row.password_hash, null);
  assert.equal(row.name, 'fresh');
});

test('AC-4 an unverified Google email that matches an account is refused', async () => {
  await auth.register(db, { email: 'victim@test.dev', name: 'Victim', password: 'password-123' });
  const identitiesBefore = await count('identities');
  await assert.rejects(
    oauth.complete(db, { code: 'c', state: 's', expectedState: 's' }, exchangeWith(claims({ email: 'victim@test.dev', email_verified: false }))),
    (e) => e.status === 409 && /Sign in with your password first/.test(e.message),
  );
  assert.equal(await count('identities'), identitiesBefore);
});

test('AC-5 a callback with the wrong state is refused', async () => {
  const sessionsBefore = await count('sessions');
  for (const [state, expectedState] of [['a', 'b'], [undefined, 'b'], ['a', undefined]]) {
    await assert.rejects(oauth.complete(db, { code: 'c', state, expectedState }, exchangeWith(claims())), (e) => e.status === 401);
  }
  assert.equal(await count('sessions'), sessionsBefore);
});

test('a missing code, a failed exchange or a missing email are refused', async () => {
  await assert.rejects(oauth.complete(db, { state: 's', expectedState: 's' }, exchangeWith(claims())), /did not send a sign-in code/);
  await assert.rejects(oauth.complete(db, { code: 'c', state: 's', expectedState: 's' }, async () => { throw new Error('boom'); }), /Google sign-in failed/);
  await assert.rejects(oauth.complete(db, { code: 'c', state: 's', expectedState: 's' }, exchangeWith(claims({ email: '' }))), /did not share an email/);
});

test('without a client id and secret, Google sign-in says it is not set up', () => {
  const saved = config.google.clientId;
  config.google.clientId = '';
  assert.equal(oauth.isConfigured(), false);
  assert.throws(() => oauth.begin(), (e) => e.status === 503);
  config.google.clientId = saved;
});

test('the id_token is checked for issuer, audience and expiry', () => {
  const token = (payload) => `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;
  const good = { iss: 'https://accounts.google.com', aud: 'me', exp: Date.now() / 1000 + 60, sub: '1' };
  assert.equal(readIdToken(token(good), 'me').sub, '1');
  assert.throws(() => readIdToken(token({ ...good, iss: 'https://evil.example' }), 'me'), /issuer/);
  assert.throws(() => readIdToken(token({ ...good, aud: 'someone-else' }), 'me'), /another app/);
  assert.throws(() => readIdToken(token({ ...good, exp: 1 }), 'me'), /expired/);
  assert.throws(() => readIdToken(undefined, 'me'), /no id_token/);
});

test('AC-5 the HTTP callback: right state signs in, wrong state does not', async () => {
  const server = createApp(db, { googleExchange: exchangeWith(claims({ email: 'route@gmail.com' })) }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  const start = await fetch(`${base}/api/auth/google`, { redirect: 'manual' });
  assert.equal(start.status, 302);
  const flow = start.headers.get('set-cookie').split(';')[0];
  const state = new URL(start.headers.get('location')).searchParams.get('state');

  const wrong = await fetch(`${base}/api/auth/google/callback?code=c&state=forged`, { redirect: 'manual', headers: { cookie: flow } });
  assert.match(wrong.headers.get('location'), /#\/signin\?error=/);
  assert.ok(!/sid=/.test(wrong.headers.get('set-cookie') ?? ''));

  const right = await fetch(`${base}/api/auth/google/callback?code=c&state=${state}`, { redirect: 'manual', headers: { cookie: flow } });
  assert.equal(right.headers.get('location'), '/#/events');
  assert.match(right.headers.get('set-cookie'), /sid=/);
  const providers = await (await fetch(`${base}/api/auth/providers`)).json();
  assert.equal(providers.google, true);
  server.close();
});
