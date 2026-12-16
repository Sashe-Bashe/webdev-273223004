import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHook } from 'node:async_hooks';
import { freshDb, makeUser, makeClubWithEvent, inDays } from './helpers.js';
import * as auth from '../src/services/auth.js';
import * as clubs from '../src/services/clubs.js';
import * as events from '../src/services/events.js';
import { register } from '../src/services/registrations.js';

let db, owner, member;
before(async () => {
  db = await freshDb();
  owner = await makeUser(db);
  member = await makeUser(db);
});
after(() => db.close());

test('R1 rejected logins each run one password derivation', async () => {
  // Count operations directly, avoiding wall-clock thresholds.
  for (const email of [owner.email, 'absent@example.test']) {
    let count = 0;
    const hook = createHook({ init(_, type) { if (type === 'SCRYPTREQUEST') count++; } });
    hook.enable();
    try {
      await assert.rejects(auth.login(db, { email, password: 'incorrect' }), { status: 401 });
    } finally { hook.disable(); }
    assert.equal(count, 1);
  }
});

test('R2 AC-9 check the clock after the event lock is acquired', async (t) => {
  const { event } = await makeClubWithEvent(db, owner);
  const start = new Date(event.startsAt).getTime();
  t.mock.timers.enable({ apis: ['Date'], now: start - 1000 });
  const queued = { ...db, tx: fn => db.tx(tx => fn({ ...tx, async one(sql, args) {
    const row = await tx.one(sql, args);
    if (/FOR UPDATE/i.test(sql)) t.mock.timers.tick(1000);
    return row;
  } })) };
  await assert.rejects(register(queued, member, event.id), { status: 409 });
  assert.equal((await events.get(db, member, event.id)).registeredByMe, false);
});

test('R3 two simultaneous departures leave exactly one organiser', async () => {
  const club = await clubs.create(db, owner, { name: 'Drama society' });
  await db.query("INSERT INTO club_members (club_id,user_id,role) VALUES ($1,$2,'organiser')", [club.id, member.id]);
  const results = await Promise.allSettled([owner, member].map(u => clubs.leave(db, u, club.id)));
  assert.deepEqual(results.map(r => r.reason?.status ?? 204).sort(), [204,409]);
  assert.equal((await clubs.list(db, owner)).find(c => c.id === club.id).memberCount, 1);
});

test('R4 a started event cannot be moved back into upcoming events', async () => {
  const { event } = await makeClubWithEvent(db, owner);
  await db.query('UPDATE events SET starts_at=$1 WHERE id=$2', [inDays(-1), event.id]);
  await assert.rejects(events.update(db, owner, event.id, { startsAt: inDays(1) }), { status: 409 });
});

test('R5 invalid types are rejected before conversion', async () => {
  const valid = { title: 'Chess', location: 'Hall', capacity: 5, startsAt: inDays(2) };
  for (const patch of [{ title: ['Chess'] }, { capacity: true }, { tags: 'tech' }, { tags: [['tech']] }, { startsAt: [valid.startsAt] }]) {
    assert.throws(() => events.checkEvent({ ...valid, ...patch }), { status: 400 });
  }
  await assert.rejects(clubs.create(db, owner, { name: ['Drama'] }), { status: 400 });
  assert.throws(() => auth.checkSignUp({ name: 'Tester', email: 'test@example.test', password: ['long enough'] }), { status: 400 });
});

test('R10 a failed session insert rolls back sign-up and permits retry', async () => {
  const input = { name: 'Retry', email: 'retry@example.test', password: 'demo-only-123' };
  const failSession = connection => ({ ...connection, query(sql, params) {
    if (/INSERT INTO sessions/i.test(sql)) throw new Error('test session failure');
    return connection.query(sql, params);
  } });
  const broken = { ...failSession(db), tx: fn => db.tx(tx => fn(failSession(tx))) };
  await assert.rejects(auth.register(broken, input), /test session failure/);
  assert.equal((await auth.register(db, input)).user.email, input.email);
});
