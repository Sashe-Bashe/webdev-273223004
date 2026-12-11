// Every event read returns the same shape, with places left worked out in SQL.
const EVENT = `e.id, e.club_id AS "clubId", c.name AS "clubName", e.title, e.description, e.location,
  e.starts_at AS "startsAt", e.capacity, e.tags,
  (SELECT count(*)::int FROM registrations r WHERE r.event_id = e.id) AS "registered"`;
const FROM = 'FROM events e JOIN clubs c ON c.id = e.club_id';

export const upcoming = (db, { tag = null } = {}) =>
  db.query(`SELECT ${EVENT} ${FROM} WHERE e.starts_at > now() AND ($1::text IS NULL OR $1 = ANY(e.tags)) ORDER BY e.starts_at, e.id`, [tag]);

export const byId = (db, id) => db.one(`SELECT ${EVENT} ${FROM} WHERE e.id = $1`, [id]);

export const ofClubs = (db, clubIds) =>
  db.query(`SELECT ${EVENT} ${FROM} WHERE e.club_id = ANY($1::int[]) ORDER BY e.starts_at DESC`, [clubIds]);

/** Lock the event row for the rest of the transaction, so two last-place requests queue up. */
export const lockForUpdate = (db, id) =>
  db.one('SELECT id, club_id AS "clubId", capacity, starts_at AS "startsAt" FROM events WHERE id = $1 FOR UPDATE', [id]);

export const create = (db, e) =>
  db.one(
    `INSERT INTO events (club_id, title, description, location, starts_at, capacity, tags, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [e.clubId, e.title, e.description, e.location, e.startsAt, e.capacity, e.tags, e.createdBy],
  );

export const update = (db, id, e) =>
  db.query(
    `UPDATE events SET title = $2, description = $3, location = $4, starts_at = $5, capacity = $6, tags = $7 WHERE id = $1`,
    [id, e.title, e.description, e.location, e.startsAt, e.capacity, e.tags],
  );

export const remove = (db, id) => db.query('DELETE FROM events WHERE id = $1', [id]);

export const attendees = (db, id) =>
  db.query(
    `SELECT u.name, u.email, r.created_at AS "registeredAt" FROM registrations r JOIN users u ON u.id = r.user_id
      WHERE r.event_id = $1 ORDER BY r.created_at`,
    [id],
  );
