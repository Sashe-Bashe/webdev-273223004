// Demo data for the defence: two accounts, three clubs, upcoming events, a few registrations.
//   DEMO_PASSWORD=<choose one> npm run seed
// The password comes from the environment so no password is ever committed. Safe to re-run:
// it skips anything that already exists.
import { config } from '../src/config.js';
import { open } from '../src/db.js';
import * as auth from '../src/services/auth.js';
import * as clubs from '../src/services/clubs.js';
import * as events from '../src/services/events.js';
import * as registrations from '../src/services/registrations.js';
import * as usersData from '../src/data/users.js';

const password = process.env.DEMO_PASSWORD;
if (!password || password.length < 8) {
  console.error('Set DEMO_PASSWORD (8+ characters) first: DEMO_PASSWORD=... npm run seed');
  process.exit(1);
}

const db = await open(config.databaseUrl);
const account = async (email, name) =>
  (await usersData.byEmail(db, email)) ?? (await auth.register(db, { email, name, password })).user;

const org = await account('organiser@campus-events.test', 'Ivana Organiser');
const member = await account('member@campus-events.test', 'Martin Member');

const day = (d, h) => { const t = new Date(); t.setDate(t.getDate() + d); t.setHours(h, 0, 0, 0); return t.toISOString(); };
const existing = await clubs.list(db, org);
const club = async (name, description) => existing.find((c) => c.name === name) ?? clubs.create(db, org, { name, description });

const tech = await club('TU Sofia Tech Club', 'Hackathons, talks and coding nights for every faculty.');
const hike = await club('Vitosha Hikers', 'Weekend hikes around Sofia, all levels welcome.');
await club('Campus Music Society', 'Jam sessions, open mics and the spring concert.');

if ((await events.managed(db, org)).length === 0) {
  const a = await events.create(db, org, tech.id, { title: 'Intro to MCP: build your first server', location: 'Block 1, room 1407', startsAt: day(3, 18), capacity: 25, tags: ['tech', 'workshop'], description: 'Hands-on evening: write an MCP server by hand, no SDK.' });
  await events.create(db, org, tech.id, { title: 'Winter Hackathon 2026', location: 'Block 12, hall 12.1', startsAt: day(9, 10), capacity: 60, tags: ['tech', 'social'], description: '24 hours, teams of four, pizza included.' });
  const small = await events.create(db, org, hike.id, { title: 'Sunrise hike to Cherni Vrah', location: 'Aleko hut, Vitosha', startsAt: day(5, 6), capacity: 2, tags: ['outdoors', 'sports'], description: 'Early start, warm clothes, head torch.' });
  await registrations.register(db, member, a.id);
  await registrations.register(db, member, small.id);
  await registrations.register(db, org, small.id); // this one is now full, for the demo
}
console.error('Seeded. Accounts: organiser@campus-events.test and member@campus-events.test, password from DEMO_PASSWORD.');
await db.close();
