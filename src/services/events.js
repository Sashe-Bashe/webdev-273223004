// Events: who may publish and change them, and what a valid event looks like.
// The authorization rule of the whole app lives in requireOrganiser(): only an organiser of
// the event's own club may create, edit or delete it. The HTTP routes and the MCP tools both
// end up here, so there is exactly one copy of that rule.
import { textField, badRequest, conflict, forbidden, notFound, toId } from '../errors.js';
import * as clubs from '../data/clubs.js';
import * as events from '../data/events.js';
import * as registrations from '../data/registrations.js';
import { requireUser } from './auth.js';
import { TAGS } from './tags.js';

const shape = (e) => ({ ...e, placesLeft: Math.max(0, e.capacity - e.registered), full: e.registered >= e.capacity });

export async function requireOrganiser(db, user, clubId) {
  requireUser(user);
  if ((await clubs.role(db, clubId, user.id)) !== 'organiser') throw forbidden('Only organisers of this club can do that.');
}

export function checkEvent(input, now = new Date()) {
  const title = textField(input.title).trim();
  const location = textField(input.location).trim();
  const description = textField(input.description).trim();
  const capacity = input.capacity;
  const startsAt = new Date(input.startsAt instanceof Date ? input.startsAt : textField(input.startsAt));
  const rawTags = input.tags === undefined ? [] : input.tags;
  if (!Array.isArray(rawTags) || rawTags.some(tag => typeof tag !== 'string')) throw badRequest('Choose tags from the list.');
  const tags = [...new Set(rawTags)];

  if (title.length < 3 || title.length > 80) throw badRequest('The title is 3 to 80 characters long.');
  if (location.length < 2 || location.length > 120) throw badRequest('Say where the event happens (2 to 120 characters).');
  if (description.length > 2000) throw badRequest('Keep the description under 2000 characters.');
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000) throw badRequest('Capacity is a whole number from 1 to 1000.');
  if (Number.isNaN(startsAt.getTime())) throw badRequest('Choose a start date and time.');
  if (startsAt <= now) throw badRequest('The event must start in the future.');
  const unknown = tags.find((t) => !TAGS.includes(t));
  if (unknown) throw badRequest(`"${unknown}" is not one of the tags: ${TAGS.join(', ')}.`);
  if (tags.length > 4) throw badRequest('Choose at most 4 tags.');
  return { title, location, description, capacity, startsAt: startsAt.toISOString(), tags };
}

export async function upcoming(db, { tag } = {}) {
  if (tag && !TAGS.includes(tag)) throw badRequest(`Unknown tag "${tag}".`);
  return (await events.upcoming(db, { tag: tag || null })).map(shape);
}

export async function get(db, user, id) {
  const event = await events.byId(db, toId(id, 'That event'));
  if (!event) throw notFound('That event does not exist.');
  const out = shape(event);
  if (user) {
    out.registeredByMe = await registrations.exists(db, event.id, user.id);
    out.canManage = (await clubs.role(db, event.clubId, user.id)) === 'organiser';
    if (out.canManage) out.attendees = await events.attendees(db, event.id);
  }
  return out;
}

export async function create(db, user, clubId, input) {
  await requireOrganiser(db, user, toId(clubId, 'That club'));
  const clean = checkEvent(input);
  const { id } = await events.create(db, { ...clean, clubId: toId(clubId), createdBy: user.id });
  return get(db, user, id);
}

export async function update(db, user, id, input) {
  const eventId = toId(id, 'That event');
  await db.tx(async (t) => {
    const locked = await events.lockForUpdate(t, eventId);
    if (!locked) throw notFound('That event does not exist.');
    await requireOrganiser(t, user, locked.clubId);
    if (new Date(locked.startsAt) <= new Date()) throw conflict('This event has already started.');
    const before = await events.byId(t, eventId);
    const clean = checkEvent({ ...before, ...input });
    const taken = await registrations.count(t, before.id);
    if (clean.capacity < taken) throw conflict(`Capacity cannot be lower than the ${taken} people already registered.`);
    await events.update(t, before.id, clean);
  });
  return get(db, user, eventId);
}

export async function remove(db, user, id) {
  const event = await events.byId(db, toId(id, 'That event'));
  if (!event) throw notFound('That event does not exist.');
  await requireOrganiser(db, user, event.clubId);
  await events.remove(db, event.id);
}

/** Events of every club the user organises, newest first, for the Organise screen. */
export async function managed(db, user) {
  requireUser(user);
  const mine = await clubs.organisedBy(db, user.id);
  if (!mine.length) return [];
  return (await events.ofClubs(db, mine.map((c) => c.id))).map(shape);
}
