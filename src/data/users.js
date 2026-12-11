// SQL for users, identities and sessions. Nothing here decides anything: it only reads and writes.
const USER = 'id, email, name, password_hash AS "passwordHash", created_at AS "createdAt"';

export const byEmail = (db, email) => db.one(`SELECT ${USER} FROM users WHERE lower(email) = lower($1)`, [email]);
export const byId = (db, id) => db.one(`SELECT ${USER} FROM users WHERE id = $1`, [id]);

export const create = (db, { email, name, passwordHash = null }) =>
  db.one(`INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING ${USER}`, [email, name, passwordHash]);

export const identity = (db, provider, accountId) =>
  db.one('SELECT user_id AS "userId" FROM identities WHERE provider = $1 AND provider_account_id = $2', [provider, accountId]);

export const addIdentity = (db, { userId, provider, accountId, email }) =>
  db.one(
    'INSERT INTO identities (user_id, provider, provider_account_id, email) VALUES ($1, $2, $3, $4) RETURNING id',
    [userId, provider, accountId, email],
  );

export const createSession = (db, { tokenHash, userId, kind, days }) =>
  db.query(
    `INSERT INTO sessions (token_hash, user_id, kind, expires_at) VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
    [tokenHash, userId, kind, days],
  );

export const userForSession = (db, tokenHash) =>
  db.one(
    `SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash],
  );

export const deleteSession = (db, tokenHash) => db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
