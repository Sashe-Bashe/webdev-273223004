// Booking a place. Every rule about registering is in register(), and it runs in one
// transaction with the event row locked: two people pressing "Register" for the last place
// at the same moment queue on the lock, and the second one sees "This event is full".
import { conflict, notFound, toId } from '../errors.js';
import * as events from '../data/events.js';
import * as registrations from '../data/registrations.js';
import { requireUser } from './auth.js';
import { get } from './events.js';

export async function register(db, user, eventId, now) {
  requireUser(user);
  const id = toId(eventId, 'That event');
  await db.tx(async (t) => {
    const event = await events.lockForUpdate(t, id);
    if (!event) throw notFound('That event does not exist.');
    if (new Date(event.startsAt) <= (now ?? new Date())) throw conflict('This event has already started.');
    if (await registrations.exists(t, id, user.id)) throw conflict('You are already registered for this event.');
    if ((await registrations.count(t, id)) >= event.capacity) throw conflict('This event is full.');
    await registrations.create(t, id, user.id);
  });
  return get(db, user, id);
}

export async function cancel(db, user, eventId) {
  requireUser(user);
  const removed = await registrations.remove(db, toId(eventId, 'That event'), user.id);
  if (removed === 0) throw notFound('You are not registered for this event.');
}

export async function mine(db, user) {
  requireUser(user);
  const ids = await registrations.eventIdsOf(db, user.id);
  const list = [];
  for (const id of ids) list.push(await get(db, user, id));
  return list.sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
}
