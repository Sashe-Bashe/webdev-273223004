// The business rules, tested at the service layer: the same functions the HTTP routes and
// the MCP tools call.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, inDays, makeClubWithEvent, makeUser } from './helpers.js';
import * as auth from '../src/services/auth.js';
import * as clubs from '../src/services/clubs.js';
import * as events from '../src/services/events.js';
import * as registrations from '../src/services/registrations.js';

let db;
before(async () => { db = await freshDb(); });
after(() => db.close());

const rejects = (promise, status, message) =>
  assert.rejects(promise, (e) => e.status === status && (message === undefined || message.test(e.message)));

describe('registrations', () => {
  test('AC-6 registering takes one place', async () => {
    const org = await makeUser(db); const member = await makeUser(db);
    const { event } = await makeClubWithEvent(db, org, { capacity: 3 });
    const after1 = await registrations.register(db, member, event.id);
    assert.equal(after1.registered, 1);
    assert.equal(after1.placesLeft, 2);
    assert.equal(after1.registeredByMe, true);
    const rows = await db.query('SELECT * FROM registrations WHERE event_id = $1', [event.id]);
    assert.equal(rows.length, 1);
  });

  test('AC-7 a full event refuses the registration and adds no row', async () => {
    const org = await makeUser(db); const a = await makeUser(db); const b = await makeUser(db);
    const { event } = await makeClubWithEvent(db, org, { capacity: 1 });
    await registrations.register(db, a, event.id);
    await rejects(registrations.register(db, b, event.id), 409, /This event is full/);
    const rows = await db.query('SELECT * FROM registrations WHERE event_id = $1', [event.id]);
    assert.equal(rows.length, 1);
    const shown = await events.get(db, null, event.id);
    assert.equal(shown.full, true);
    assert.equal(shown.placesLeft, 0);
  });

  test('AC-7 two requests for the last place: exactly one wins', async () => {
    const org = await makeUser(db); const a = await makeUser(db); const b = await makeUser(db);
    const { event } = await makeClubWithEvent(db, org, { capacity: 1 });
    const results = await Promise.allSettled([registrations.register(db, a, event.id), registrations.register(db, b, event.id)]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.match(results.find((r) => r.status === 'rejected').reason.message, /full/);
  });

  test('AC-8 registering twice is refused', async () => {
    const org = await makeUser(db); const member = await makeUser(db);
    const { event } = await makeClubWithEvent(db, org);
    await registrations.register(db, member, event.id);
    await rejects(registrations.register(db, member, event.id), 409, /already registered/);
  });

  test('AC-9 an event that started cannot be joined', async () => {
    const org = await makeUser(db); const member = await makeUser(db);
    const { event } = await makeClubWithEvent(db, org);
    const later = new Date(Date.now() + 3 * 86_400_000);
    await rejects(registrations.register(db, member, event.id, later), 409, /already started/);
  });

  test('registering for an event that does not exist is 404', async () => {
    const member = await makeUser(db);
    await rejects(registrations.register(db, member, 999999), 404);
  });

  test('AC-10 cancelling removes only your own registration', async () => {
    const org = await makeUser(db); const a = await makeUser(db); const b = await makeUser(db);
    const { event } = await makeClubWithEvent(db, org);
    await registrations.register(db, a, event.id);
    await registrations.register(db, b, event.id);
    await registrations.cancel(db, a, event.id);
    assert.deepEqual((await registrations.mine(db, a)).map((e) => e.id), []);
    assert.deepEqual((await registrations.mine(db, b)).map((e) => e.id), [event.id]);
    await rejects(registrations.cancel(db, a, event.id), 404, /not registered/);
  });

  test('My events lists registrations soonest first', async () => {
    const org = await makeUser(db); const member = await makeUser(db);
    const late = await makeClubWithEvent(db, org, { startsAt: inDays(9) });
    const soon = await makeClubWithEvent(db, org, { startsAt: inDays(1) });
    await registrations.register(db, member, late.event.id);
    await registrations.register(db, member, soon.event.id);
    assert.deepEqual((await registrations.mine(db, member)).map((e) => e.id), [soon.event.id, late.event.id]);
  });

  test('AC-18 every member action without a user is 401', async () => {
    await rejects(registrations.register(db, null, 1), 401);
    await rejects(registrations.cancel(db, null, 1), 401);
    await rejects(registrations.mine(db, null), 401);
    await rejects(clubs.create(db, null, { name: 'x' }), 401);
    await rejects(events.managed(db, null), 401);
    await rejects(auth.createMcpToken(db, null), 401);
  });
});

describe('events and who may change them', () => {
  test('AC-11 only an organiser of the event\'s own club may create, edit or delete it', async () => {
    const org = await makeUser(db); const otherOrg = await makeUser(db); const member = await makeUser(db);
    const { club, event } = await makeClubWithEvent(db, org);
    await makeClubWithEvent(db, otherOrg); // organiser of a different club
    await clubs.join(db, member, club.id); // a member of this club, not an organiser
    for (const who of [otherOrg, member]) {
      await rejects(events.create(db, who, club.id, { title: 'Nope', location: 'X1', startsAt: inDays(3), capacity: 5 }), 403, /Only organisers of this club/);
      await rejects(events.update(db, who, event.id, { title: 'Changed' }), 403, /Only organisers of this club/);
      await rejects(events.remove(db, who, event.id), 403, /Only organisers of this club/);
    }
    assert.equal((await events.get(db, null, event.id)).title, 'Blitz chess night');
    const edited = await events.update(db, org, event.id, { title: 'Rapid chess night' });
    assert.equal(edited.title, 'Rapid chess night');
    await events.remove(db, org, event.id);
    await rejects(events.get(db, null, event.id), 404);
  });

  test('AC-12 capacity cannot drop below registrations', async () => {
    const org = await makeUser(db);
    const { event } = await makeClubWithEvent(db, org, { capacity: 5 });
    for (let i = 0; i < 3; i += 1) await registrations.register(db, await makeUser(db), event.id);
    await rejects(events.update(db, org, event.id, { capacity: 2 }), 409, /lower than the 3 people already registered/);
    assert.equal((await events.get(db, null, event.id)).capacity, 5);
    assert.equal((await events.update(db, org, event.id, { capacity: 3 })).capacity, 3);
  });

  test('editing or deleting an event that does not exist is 404', async () => {
    const org = await makeUser(db);
    await rejects(events.update(db, org, 999999, {}), 404);
    await rejects(events.remove(db, org, 999999), 404);
  });

  test('an event is checked before it is saved', () => {
    const ok = { title: 'Talk', location: 'Hall', startsAt: inDays(1), capacity: 10, tags: ['tech', 'tech'] };
    assert.deepEqual(events.checkEvent(ok).tags, ['tech']);
    assert.deepEqual(events.checkEvent({ ...ok, tags: undefined }).tags, []);
    const bad = [
      [{ title: 'x' }, /title/], [{ location: '' }, /where/], [{ description: 'x'.repeat(2001) }, /description/],
      [{ capacity: 0 }, /Capacity/], [{ capacity: 2.5 }, /Capacity/], [{ startsAt: 'soon' }, /date/],
      [{ startsAt: inDays(-1) }, /future/], [{ tags: ['cooking'] }, /not one of the tags/],
      [{ tags: ['tech', 'music', 'social', 'career', 'culture'] }, /at most 4/],
    ];
    for (const [change, message] of bad) assert.throws(() => events.checkEvent({ ...ok, ...change }), message);
  });

  test('AC-20 upcoming lists future events soonest first, and filters by tag', async () => {
    const org = await makeUser(db);
    const far = await makeClubWithEvent(db, org, { startsAt: inDays(30), tags: ['music'] });
    const near = await makeClubWithEvent(db, org, { startsAt: inDays(0.5), tags: ['music'] });
    const ids = (await events.upcoming(db, { tag: 'music' })).map((e) => e.id);
    assert.deepEqual(ids, [near.event.id, far.event.id]);
    await db.query("UPDATE events SET starts_at = now() - interval '1 hour' WHERE id = $1", [near.event.id]);
    assert.ok(!(await events.upcoming(db)).some((e) => e.id === near.event.id));
    await assert.rejects(events.upcoming(db, { tag: 'cooking' }), /Unknown tag/);
  });

  test('an organiser sees attendees, everybody else does not', async () => {
    const org = await makeUser(db); const member = await makeUser(db);
    const { event } = await makeClubWithEvent(db, org);
    await registrations.register(db, member, event.id);
    const forOrg = await events.get(db, org, event.id);
    assert.equal(forOrg.canManage, true);
    assert.equal(forOrg.attendees[0].name, member.name);
    const forMember = await events.get(db, member, event.id);
    assert.equal(forMember.canManage, false);
    assert.equal(forMember.attendees, undefined);
    assert.equal((await events.get(db, null, event.id)).attendees, undefined);
  });

  test('the Organise screen lists only events of clubs I organise', async () => {
    const org = await makeUser(db); const other = await makeUser(db);
    const { event } = await makeClubWithEvent(db, org);
    await makeClubWithEvent(db, other);
    assert.deepEqual((await events.managed(db, org)).map((e) => e.id), [event.id]);
    assert.deepEqual(await events.managed(db, await makeUser(db)), []);
  });
});

describe('clubs', () => {
  test('whoever creates a club organises it; others join and leave as members', async () => {
    const org = await makeUser(db); const member = await makeUser(db);
    const club = await clubs.create(db, org, { name: '  Robotics Club  ', description: 'Robots.' });
    assert.equal(club.name, 'Robotics Club');
    assert.equal(club.myRole, 'organiser');
    await assert.rejects(clubs.create(db, member, { name: 'robotics club' }), /already exists/);
    await clubs.join(db, member, club.id);
    await assert.rejects(clubs.join(db, member, club.id), /already in this club/);
    const listed = (await clubs.list(db, member)).find((c) => c.id === club.id);
    assert.equal(listed.myRole, 'member');
    assert.equal(listed.memberCount, 2);
    assert.equal((await clubs.list(db, null)).find((c) => c.id === club.id).myRole, null);
    await clubs.leave(db, member, club.id);
    await assert.rejects(clubs.leave(db, member, club.id), /not in this club/);
    assert.deepEqual((await clubs.organisedBy(db, org)).map((c) => c.id), [club.id]);
  });

  test('the only organiser cannot leave; a second organiser can', async () => {
    const org = await makeUser(db); const second = await makeUser(db);
    const club = await clubs.create(db, org, { name: 'Debate Society' });
    await assert.rejects(clubs.leave(db, org, club.id), /only organiser/);
    await db.query("INSERT INTO club_members (club_id, user_id, role) VALUES ($1, $2, 'organiser')", [club.id, second.id]);
    await clubs.leave(db, org, club.id);
  });

  test('club names and descriptions are checked, and unknown clubs are 404', async () => {
    const u = await makeUser(db);
    await assert.rejects(clubs.create(db, u, { name: 'ab' }), /3 to 60/);
    await assert.rejects(clubs.create(db, u, { name: 'Long description club', description: 'x'.repeat(501) }), /500/);
    await assert.rejects(clubs.create(db, u, {}), /3 to 60/);
    await assert.rejects(clubs.join(db, u, 999999), /does not exist/);
  });
});

describe('local accounts', () => {
  test('AC-1 the password is stored as a salted scrypt hash', async () => {
    const { user } = await auth.register(db, { email: 'Ana@Test.dev', name: 'Ana', password: 'correct horse' });
    const row = await db.one('SELECT password_hash FROM users WHERE id = $1', [user.id]);
    assert.match(row.password_hash, /^scrypt\$/);
    assert.ok(!row.password_hash.includes('correct horse'));
    assert.notEqual(await auth.hashPassword('same'), await auth.hashPassword('same'));
    assert.equal(await auth.verifyPassword('x', 'md5$abc'), false);
    assert.equal(await auth.verifyPassword('x', null), false);
  });

  test('AC-2 a wrong password or unknown email is refused with the same sentence', async () => {
    await auth.register(db, { email: 'bob@test.dev', name: 'Bob', password: 'password-123' });
    await rejects(auth.login(db, { email: 'bob@test.dev', password: 'wrong-pass' }), 401, /Email or password is incorrect/);
    await rejects(auth.login(db, { email: 'nobody@test.dev', password: 'password-123' }), 401, /Email or password is incorrect/);
    await rejects(auth.login(db, {}), 401);
    const ok = await auth.login(db, { email: 'BOB@test.dev', password: 'password-123' });
    assert.equal(ok.user.name, 'Bob');
  });

  test('sign-up input is checked and one email is one account', async () => {
    await rejects(auth.register(db, { email: 'nope', name: 'Al', password: 'password-123' }), 400, /valid email/);
    await rejects(auth.register(db, { email: 'al@test.dev', name: 'A', password: 'password-123' }), 400, /name/);
    await rejects(auth.register(db, { email: 'al@test.dev', name: 'Al', password: 'short' }), 400, /8 characters/);
    await rejects(auth.register(db, { email: 'al@test.dev', name: 'Al', password: 'x'.repeat(201) }), 400, /too long/);
    await rejects(auth.register(db, {}), 400);
    await auth.register(db, { email: 'al@test.dev', name: 'Al', password: 'password-123' });
    await rejects(auth.register(db, { email: 'AL@test.dev', name: 'Al', password: 'password-123' }), 409, /Sign in instead/);
    await db.query("INSERT INTO users (email, name) VALUES ('googleonly@test.dev', 'G')");
    await rejects(auth.register(db, { email: 'googleonly@test.dev', name: 'Gee', password: 'password-123' }), 409, /Continue with Google/);
  });

  test('AC-22 a session ends at logout, and an expired session is not a user', async () => {
    const { token, user } = await auth.register(db, { email: 'sess@test.dev', name: 'Sess', password: 'password-123' });
    assert.equal((await auth.userForToken(db, token)).id, user.id);
    assert.equal(await auth.userForToken(db, null), null);
    assert.equal(await auth.userForToken(db, 'made-up'), null);
    await auth.logout(db, token);
    await auth.logout(db, null);
    assert.equal(await auth.userForToken(db, token), null);
    const mcp = await auth.createMcpToken(db, user);
    await db.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token_hash = $1", [auth.hashToken(mcp)]);
    assert.equal(await auth.userForToken(db, mcp), null);
    assert.equal(auth.cookieOptions().httpOnly, true);
  });
});
