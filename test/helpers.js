// Shared test setup: a fresh in-memory Postgres (PGlite) per file, with every migration applied,
// and small factories so each test says only what matters to it.
import { open } from '../src/db.js';
import * as auth from '../src/services/auth.js';
import * as clubs from '../src/services/clubs.js';
import * as events from '../src/services/events.js';

export const freshDb = () => open('memory://');

let n = 0;
export async function makeUser(db, name = 'Test User') {
  n += 1;
  const { user, token } = await auth.register(db, { email: `user${n}@test.dev`, name, password: 'password-123' });
  return { ...user, token };
}

export const inDays = (d) => new Date(Date.now() + d * 86_400_000).toISOString();

export async function makeClubWithEvent(db, organiser, event = {}) {
  n += 1;
  const club = await clubs.create(db, organiser, { name: `Club ${n}`, description: '' });
  const created = await events.create(db, organiser, club.id, {
    title: 'Blitz chess night', location: 'Room 1407', startsAt: inDays(2), capacity: 3, tags: ['sports'], ...event,
  });
  return { club, event: created };
}

/** A fake model client: returns `answer`, or throws it if it is an Error. Records every prompt. */
export function fakeModel(answer) {
  const prompts = [];
  return {
    prompts,
    async generateJson(prompt) {
      prompts.push(prompt);
      if (answer instanceof Error) throw answer;
      return typeof answer === 'function' ? answer(prompt) : answer;
    },
  };
}
