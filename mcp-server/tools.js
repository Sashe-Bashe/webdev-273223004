// The tool table: what this MCP server offers and what each tool runs.
//
// One set of rules, two front doors:
//
//   HTTP route ─┐
//               ├─> the same function in src/services/ ─> src/data/ ─> Postgres
//   MCP tool   ─┘
//
// No tool here writes a query or imports src/data/. A registration made by an agent goes
// through registrations.register(), the very function the website calls, so it meets the
// same capacity lock and the same "already started" rule.
//
// Every project tool runs as somebody: MCP_TOKEN is an ordinary session token that the user
// created on the Account screen. It is not an admin key, and an organiser-only service still
// refuses a member's token.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from '../src/errors.js';
import * as authService from '../src/services/auth.js';
import * as eventsService from '../src/services/events.js';
import * as registrationsService from '../src/services/registrations.js';
import * as suggestService from '../src/services/suggest.js';
import { TAGS } from '../src/services/tags.js';

const here = dirname(fileURLToPath(import.meta.url));
const lectures = JSON.parse(readFileSync(join(here, 'lectures.json'), 'utf8'));

const text = (body, isError = false) => ({ content: [{ type: 'text', text: body }], isError });

const when = (iso) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Sofia' });
const line = (e) => `#${e.id} ${e.title} (${e.clubName}) · ${when(e.startsAt)} · ${e.location} · ${e.full ? 'full' : `${e.placesLeft} of ${e.capacity} places left`}`;

export const tools = [
  {
    name: 'find_lecture',
    description: `Look up one lecture of the Web Development course by its number (1 to ${lectures.length}). Returns its title and the topics it covers.`,
    inputSchema: {
      type: 'object',
      properties: { number: { type: 'integer', minimum: 1, maximum: lectures.length, description: `Lecture number, 1 to ${lectures.length}` } },
      required: ['number'],
    },
    signedIn: false,
    run: (ctx, args) => {
      const found = lectures.find((l) => l.number === args.number);
      if (!found) return text(`There is no lecture ${args.number}. Lectures are numbered 1 to ${lectures.length}.`, true);
      return text(`Lecture ${found.number}: ${found.title}. Topics: ${found.topics}`);
    },
  },
  {
    name: 'search_lectures',
    description: 'Search the course lectures for a keyword (for example "OAuth" or "testing") and list every lecture whose title or topics mention it. Use it when you know the subject but not the lecture number.',
    inputSchema: {
      type: 'object',
      properties: { keyword: { type: 'string', minLength: 2, description: 'Word or phrase to look for, case-insensitive' } },
      required: ['keyword'],
    },
    signedIn: false,
    run: (ctx, args) => {
      const keyword = String(args.keyword ?? '').trim().toLowerCase();
      if (keyword.length < 2) return text('Give a keyword of at least two characters.', true);
      const hits = lectures.filter((l) => `${l.title} ${l.topics}`.toLowerCase().includes(keyword));
      if (!hits.length) return text(`No lecture mentions "${keyword}".`);
      return text(hits.map((l) => `Lecture ${l.number}: ${l.title} (${l.topics})`).join('\n'));
    },
  },

  // From here on: the Campus Events app itself.
  {
    name: 'upcoming_events',
    description: `List upcoming student club events, soonest first, with the club, start time, place and how many places are left. Optionally filter by one tag: ${TAGS.join(', ')}.`,
    inputSchema: { type: 'object', properties: { tag: { type: 'string', enum: TAGS } } },
    signedIn: true,
    run: async ({ db }, args) => {
      const list = await eventsService.upcoming(db, { tag: args.tag });
      return text(list.length ? list.map(line).join('\n') : 'No upcoming events yet.');
    },
  },
  {
    name: 'my_registrations',
    description: 'List the events the signed-in user has registered for, soonest first, including ones that are now full.',
    inputSchema: { type: 'object', properties: {} },
    signedIn: true,
    run: async ({ db, user }) => {
      const list = await registrationsService.mine(db, user);
      return text(list.length ? list.map(line).join('\n') : 'You have not registered for any events.');
    },
  },
  {
    name: 'register',
    description: 'Register the signed-in user for one event by its id (from upcoming_events). Refuses a full event, a second registration, or an event that has already started.',
    inputSchema: { type: 'object', properties: { eventId: { type: 'integer', minimum: 1 } }, required: ['eventId'] },
    signedIn: true,
    run: async ({ db, user }, args) => {
      const event = await registrationsService.register(db, user, args.eventId);
      return text(`You're registered. ${line(event)}`);
    },
  },
  {
    name: 'cancel_registration',
    description: "Cancel the signed-in user's own registration for an event by its id, giving the place back. It cannot touch anybody else's registration.",
    inputSchema: { type: 'object', properties: { eventId: { type: 'integer', minimum: 1 } }, required: ['eventId'] },
    signedIn: true,
    run: async ({ db, user }, args) => {
      await registrationsService.cancel(db, user, args.eventId);
      return text(`Your registration for event #${args.eventId} is cancelled.`);
    },
  },
  {
    name: 'suggest_event_details',
    description: 'For a club organiser: suggest an event title and up to four tags from the fixed list, from a free-text event description. Saves nothing; falls back to a basic suggestion when the model is unavailable.',
    inputSchema: {
      type: 'object',
      properties: { description: { type: 'string', minLength: 10, maxLength: 2000 } },
      required: ['description'],
    },
    signedIn: true,
    run: async ({ db, user, modelClient }, args) => {
      const s = await suggestService.suggest(db, user, args, modelClient ? { client: modelClient } : undefined);
      const note = s.source === 'model' ? 'AI suggestion' : `Basic suggestion (the AI was unavailable: ${s.reason})`;
      return text(`${note}. Nothing was saved.\nTitle: ${s.title}\nTags: ${s.tags.join(', ')}`);
    },
  },
];

/**
 * The context a project tool runs with: the database and the user behind MCP_TOKEN.
 * Opened lazily, so the lecture tools (and the Exercise 1 check in CI) need no database.
 */
let shared;
async function defaultContext() {
  if (!shared) {
    const { config } = await import('../src/config.js');
    const { open } = await import('../src/db.js');
    shared = open(config.databaseUrl).then(async (db) => ({ db, user: await authService.userForToken(db, config.mcpToken) }));
  }
  return shared;
}

export async function callTool(name, args, context) {
  const tool = tools.find((t) => t.name === name);
  try {
    const ctx = tool.signedIn ? (context ?? (await defaultContext())) : {};
    if (tool.signedIn && !ctx.user) return text('Not signed in: set MCP_TOKEN to a token from the Account screen of Campus Events.', true);
    return await tool.run(ctx, args ?? {});
  } catch (error) {
    // A rule said no (full, forbidden, not found): a tool error the model can read and act on.
    if (error instanceof AppError) return text(error.message, true);
    console.error('[mcp] tool failed:', error);
    return text('The tool failed unexpectedly. Try again later.', true);
  }
}
