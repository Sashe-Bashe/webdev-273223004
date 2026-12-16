const CLUB = 'c.id, c.name, c.description';

export const list = (db, userId) =>
  db.query(
    `SELECT ${CLUB},
            (SELECT count(*)::int FROM club_members m WHERE m.club_id = c.id) AS "memberCount",
            (SELECT m.role FROM club_members m WHERE m.club_id = c.id AND m.user_id = $1) AS "myRole"
       FROM clubs c ORDER BY lower(c.name)`,
    [userId ?? null],
  );

export const byId = (db, id) => db.one(`SELECT ${CLUB} FROM clubs c WHERE c.id = $1`, [id]);
export const lockForUpdate = (db, id) => db.one('SELECT id FROM clubs WHERE id = $1 FOR UPDATE', [id]);
export const byName = (db, name) => db.one(`SELECT ${CLUB} FROM clubs c WHERE lower(c.name) = lower($1)`, [name]);

export const create = (db, { name, description }) =>
  db.one('INSERT INTO clubs (name, description) VALUES ($1, $2) RETURNING id, name, description', [name, description]);

export const role = async (db, clubId, userId) =>
  (await db.one('SELECT role FROM club_members WHERE club_id = $1 AND user_id = $2', [clubId, userId]))?.role;

export const addMember = (db, { clubId, userId, role }) =>
  db.query('INSERT INTO club_members (club_id, user_id, role) VALUES ($1, $2, $3)', [clubId, userId, role]);

export const removeMember = (db, clubId, userId) =>
  db.query('DELETE FROM club_members WHERE club_id = $1 AND user_id = $2', [clubId, userId]);

export const organiserCount = async (db, clubId) =>
  (await db.one("SELECT count(*)::int AS n FROM club_members WHERE club_id = $1 AND role = 'organiser'", [clubId])).n;

export const organisedBy = (db, userId) =>
  db.query(
    `SELECT ${CLUB} FROM clubs c JOIN club_members m ON m.club_id = c.id
      WHERE m.user_id = $1 AND m.role = 'organiser' ORDER BY lower(c.name)`,
    [userId],
  );
