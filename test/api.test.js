// The HTTP API end to end: a real Express server on a random port, a real (in-memory) Postgres.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, parseCookies } from '../src/http/app.js';
import { freshDb, inDays, fakeModel } from './helpers.js';

let db; let server; let base;
before(async () => {
  db = await freshDb();
  server = createApp(db, { modelClient: fakeModel({ title: 'Chess night', tags: ['sports'] }), signInLimit: 1000 }).listen(0);
  base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await db.close(); });

async function call(path, { method = 'GET', body, cookie, headers = {} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    redirect: 'manual',
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text, cookie: res.headers.get('set-cookie')?.split(';')[0] };
}

let counter = 0;
async function signUp(name = 'Api User') {
  counter += 1;
  const res = await call('/api/auth/register', { method: 'POST', body: { email: `api${counter}@test.dev`, name, password: 'password-123' } });
  return { ...res.json.user, cookie: res.cookie };
}

test('AC-21 the empty list is an empty array the UI explains', async () => {
  const res = await call('/api/events');
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.events, []);
});

test('AC-1 sign-up signs the visitor in and stores a scrypt hash', async () => {
  const res = await call('/api/auth/register', { method: 'POST', body: { email: 'new@test.dev', name: 'New Person', password: 'password-123' } });
  assert.equal(res.status, 201);
  assert.match(res.cookie, /^sid=/);
  const me = await call('/api/me', { cookie: res.cookie });
  assert.equal(me.json.user.email, 'new@test.dev');
  const row = await db.one("SELECT password_hash FROM users WHERE email = 'new@test.dev'");
  assert.match(row.password_hash, /^scrypt\$/);
});

test('AC-2 a wrong password is 401 and creates no session', async () => {
  await call('/api/auth/register', { method: 'POST', body: { email: 'pw@test.dev', name: 'Pw', password: 'password-123' } });
  const before = (await db.one('SELECT count(*)::int AS n FROM sessions')).n;
  const res = await call('/api/auth/login', { method: 'POST', body: { email: 'pw@test.dev', password: 'nope-nope' } });
  assert.equal(res.status, 401);
  assert.equal(res.json.error, 'Email or password is incorrect.');
  assert.equal(res.cookie, undefined);
  assert.equal((await db.one('SELECT count(*)::int AS n FROM sessions')).n, before);
  const ok = await call('/api/auth/login', { method: 'POST', body: { email: 'pw@test.dev', password: 'password-123' } });
  assert.equal(ok.status, 200);
});

test('AC-18 a member endpoint without a session is 401 with a sentence', async () => {
  for (const [method, path] of [['GET', '/api/me'], ['GET', '/api/me/registrations'], ['POST', '/api/events/1/registrations'], ['GET', '/api/events/managed']]) {
    const res = await call(path, { method });
    assert.equal(res.status, 401, path);
    assert.equal(res.json.error, 'Please sign in first.');
    assert.ok(!/at .*\.js/.test(res.text), 'no stack trace');
  }
  const unknown = await call('/api/nothing-here');
  assert.equal(unknown.status, 404);
  assert.match(unknown.json.error, /no such API endpoint/);
});

test('AC-19 cross-site and form writes are refused', async () => {
  const user = await signUp();
  const form = await call('/api/clubs', { method: 'POST', cookie: user.cookie, body: 'name=Evil', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(form.status, 403);
  const crossSite = await call('/api/clubs', { method: 'POST', cookie: user.cookie, body: { name: 'Evil Club' }, headers: { origin: 'https://evil.example' } });
  assert.equal(crossSite.status, 403);
  assert.match(crossSite.json.error, /another site/);
  assert.equal((await db.query("SELECT 1 FROM clubs WHERE name LIKE 'Evil%'")).length, 0);
  const sameSite = await call('/api/clubs', { method: 'POST', cookie: user.cookie, body: { name: 'Fine Club' }, headers: { origin: base } });
  assert.equal(sameSite.status, 201);
});

test('AC-20 the events list is upcoming only, soonest first', async () => {
  const org = await signUp('Org');
  const club = (await call('/api/clubs', { method: 'POST', cookie: org.cookie, body: { name: 'List Club' } })).json.club;
  const make = (title, days) => call(`/api/clubs/${club.id}/events`, { method: 'POST', cookie: org.cookie, body: { title, location: 'Hall 1', startsAt: inDays(days), capacity: 10, tags: ['social'] } });
  const later = (await make('Later event', 5)).json.event;
  const sooner = (await make('Sooner event', 1)).json.event;
  const past = (await make('Started event', 2)).json.event;
  await db.query("UPDATE events SET starts_at = now() - interval '1 minute' WHERE id = $1", [past.id]);
  const list = (await call('/api/events')).json.events;
  const ids = list.map((e) => e.id);
  assert.ok(ids.indexOf(sooner.id) < ids.indexOf(later.id));
  assert.ok(!ids.includes(past.id));
  assert.equal(list.find((e) => e.id === sooner.id).placesLeft, 10);
  assert.equal(list.find((e) => e.id === sooner.id).clubName, 'List Club');
  assert.equal((await call('/api/events?tag=music')).json.events.length, 0);
  assert.equal((await call('/api/events?tag=bogus')).status, 400);
});

test('AC-11 a member who is not an organiser gets 403 from the API', async () => {
  const org = await signUp('Owner'); const member = await signUp('Member');
  const club = (await call('/api/clubs', { method: 'POST', cookie: org.cookie, body: { name: 'Owned Club' } })).json.club;
  await call(`/api/clubs/${club.id}/members`, { method: 'POST', cookie: member.cookie });
  const event = (await call(`/api/clubs/${club.id}/events`, { method: 'POST', cookie: org.cookie, body: { title: 'Owned event', location: 'Hall', startsAt: inDays(3), capacity: 5 } })).json.event;
  const tries = [
    ['POST', `/api/clubs/${club.id}/events`, { title: 'Hijack', location: 'Hall', startsAt: inDays(3), capacity: 5 }],
    ['PATCH', `/api/events/${event.id}`, { title: 'Hijacked' }],
    ['DELETE', `/api/events/${event.id}`, undefined],
  ];
  for (const [method, path, body] of tries) {
    const res = await call(path, { method, body, cookie: member.cookie });
    assert.equal(res.status, 403, `${method} ${path}`);
    assert.equal(res.json.error, 'Only organisers of this club can do that.');
  }
  assert.equal((await call(`/api/events/${event.id}`)).json.event.title, 'Owned event');
  assert.equal((await call(`/api/events/${event.id}`, { method: 'PATCH', cookie: org.cookie, body: { title: 'Renamed event' } })).json.event.title, 'Renamed event');
  assert.equal((await call(`/api/events/managed`, { cookie: org.cookie })).json.events.length, 1);
  assert.equal((await call(`/api/events/${event.id}`, { method: 'DELETE', cookie: org.cookie })).status, 204);
});

test('AC-6 AC-7 AC-10 register, full, and cancel over HTTP', async () => {
  const org = await signUp('Host'); const a = await signUp('Ann'); const b = await signUp('Ben');
  const club = (await call('/api/clubs', { method: 'POST', cookie: org.cookie, body: { name: 'Tiny Club' } })).json.club;
  const event = (await call(`/api/clubs/${club.id}/events`, { method: 'POST', cookie: org.cookie, body: { title: 'Tiny event', location: 'Room', startsAt: inDays(1), capacity: 1 } })).json.event;
  const ok = await call(`/api/events/${event.id}/registrations`, { method: 'POST', cookie: a.cookie });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.message, "You're registered.");
  const full = await call(`/api/events/${event.id}/registrations`, { method: 'POST', cookie: b.cookie });
  assert.equal(full.status, 409);
  assert.equal(full.json.error, 'This event is full.');
  assert.equal((await call('/api/me/registrations', { cookie: a.cookie })).json.events.length, 1);
  assert.equal((await call(`/api/events/${event.id}/registrations/me`, { method: 'DELETE', cookie: b.cookie })).status, 404);
  assert.equal((await call(`/api/events/${event.id}/registrations/me`, { method: 'DELETE', cookie: a.cookie })).status, 204);
  assert.equal((await call('/api/me/registrations', { cookie: a.cookie })).json.events.length, 0);
});

test('clubs: list, join, leave over HTTP', async () => {
  const org = await signUp(); const member = await signUp();
  const club = (await call('/api/clubs', { method: 'POST', cookie: org.cookie, body: { name: 'Join Club' } })).json.club;
  assert.equal((await call(`/api/clubs/${club.id}/members`, { method: 'POST', cookie: member.cookie })).status, 201);
  assert.equal((await call('/api/clubs', { cookie: member.cookie })).json.clubs.find((c) => c.id === club.id).myRole, 'member');
  assert.equal((await call(`/api/clubs/${club.id}/members/me`, { method: 'DELETE', cookie: member.cookie })).status, 204);
});

test('AC-13 the suggestion endpoint answers without saving an event', async () => {
  const org = await signUp();
  await call('/api/clubs', { method: 'POST', cookie: org.cookie, body: { name: 'Suggest Club' } });
  const before = (await db.one('SELECT count(*)::int AS n FROM events')).n;
  const res = await call('/api/suggestions/event-details', { method: 'POST', cookie: org.cookie, body: { description: 'A friendly chess tournament on Friday.' } });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.suggestion, { title: 'Chess night', tags: ['sports'], source: 'model', reason: null });
  assert.equal((await db.one('SELECT count(*)::int AS n FROM events')).n, before);
});

test('AC-22 signing out deletes the session', async () => {
  const user = await signUp();
  assert.equal((await call('/api/me', { cookie: user.cookie })).status, 200);
  assert.equal((await call('/api/auth/logout', { method: 'POST', cookie: user.cookie })).status, 204);
  assert.equal((await call('/api/me', { cookie: user.cookie })).status, 401);
});

test('an MCP token is a session that works like the cookie', async () => {
  const user = await signUp();
  const res = await call('/api/me/mcp-token', { method: 'POST', cookie: user.cookie });
  assert.equal(res.status, 201);
  const me = await call('/api/me', { cookie: `sid=${res.json.token}` });
  assert.equal(me.json.user.id, user.id);
});

test('bad JSON, oversized bodies and server faults answer with a sentence', async () => {
  const bad = await call('/api/auth/login', { method: 'POST', body: '{nope' });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /not valid JSON/);
  const big = await call('/api/auth/login', { method: 'POST', body: { email: 'x'.repeat(30_000) } });
  assert.equal(big.status, 413);
  const notAnId = await call('/api/events/not-a-number');
  assert.equal(notAnId.status, 404);
  assert.equal(notAnId.json.error, 'That event does not exist.');
});

test('AC-23 an id that is not a number is 404, not 500', async () => {
  for (const path of ['/api/events/abc', '/api/events/1.5', '/api/events/-3', '/api/events/99999999999']) {
    const res = await call(path);
    assert.equal(res.status, 404, path);
    assert.equal(res.json.error, 'That event does not exist.');
  }
});

test('health, the page and the security headers', async () => {
  assert.deepEqual((await call('/health')).json, { ok: true });
  const page = await fetch(base + '/');
  const html = await page.text();
  assert.match(html, /<title>Campus Events/);
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await call('/api/tags')).json.tags.length, 10);
  assert.deepEqual(parseCookies('a=1; b=x%20y; junk'), { a: '1', b: 'x y' });
  assert.deepEqual(parseCookies(), {});
});

test('sign-in is rate-limited per address', async () => {
  const strict = createApp(db, { signInLimit: 3 }).listen(0);
  const url = `http://localhost:${strict.address().port}/api/auth/login`;
  const statuses = [];
  for (let i = 0; i < 4; i += 1) {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"email":"x@y.z","password":"nope"}' });
    statuses.push(res.status);
  }
  strict.close();
  assert.deepEqual(statuses, [401, 401, 401, 429]);
});

test('an unexpected fault is a 500 with a sentence, never a stack trace', async () => {
  const broken = createApp({ one: async () => { throw new Error('database exploded'); }, query: async () => { throw new Error('database exploded'); } }).listen(0);
  const res = await fetch(`http://localhost:${broken.address().port}/api/events`, { headers: { cookie: 'sid=abc' } });
  const body = await res.json();
  broken.close();
  assert.equal(res.status, 500);
  assert.equal(body.error, 'Something went wrong on our side. Please try again.');
});

test('R6 origin checks precede JSON parsing and session resolution', async () => {
  const response = await call('/api/auth/login', {
    method: 'POST', headers: { origin: 'https://other.example' }, body: '{invalid',
  });
  assert.equal(response.status, 403);
});

test('R9 malformed cookie values are ignored independently', async () => {
  assert.deepEqual(parseCookies('other=%; theme=dark'), { theme: 'dark' });
  assert.equal((await call('/api/me', { cookie: 'sid=%' })).status, 401);
  assert.equal((await call('/health', { cookie: 'sid=%' })).status, 200);
});
