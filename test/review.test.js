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
