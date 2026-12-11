export const count = async (db, eventId) =>
  (await db.one('SELECT count(*)::int AS n FROM registrations WHERE event_id = $1', [eventId])).n;

export const exists = async (db, eventId, userId) =>
  Boolean(await db.one('SELECT 1 AS yes FROM registrations WHERE event_id = $1 AND user_id = $2', [eventId, userId]));

export const create = (db, eventId, userId) =>
  db.query('INSERT INTO registrations (event_id, user_id) VALUES ($1, $2)', [eventId, userId]);

/** Deletes only the row of this user for this event; returns how many rows went. */
export const remove = async (db, eventId, userId) =>
  (await db.query('DELETE FROM registrations WHERE event_id = $1 AND user_id = $2 RETURNING event_id', [eventId, userId])).length;

export const eventIdsOf = async (db, userId) =>
  (await db.query('SELECT event_id AS id FROM registrations WHERE user_id = $1', [userId])).map((r) => r.id);
