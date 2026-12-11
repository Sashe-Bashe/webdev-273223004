// The only module that knows which Postgres we talk to.
//   postgres://...  -> node-postgres pool (production, Neon)
//   anything else   -> PGlite, real Postgres compiled to WebAssembly (local dev, tests)
// Both get the same tiny interface, so src/data/ never knows the difference:
//   query(sql, params) -> rows      one(sql, params) -> first row or undefined
//   tx(async (t) => ...)            t has query/one too, and everything rolls back on throw
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

const wrap = (run) => ({
  query: async (sql, params = []) => (await run(sql, params)).rows,
  one: async (sql, params = []) => (await run(sql, params)).rows[0],
});

export async function connect(url) {
  if (/^postgres(ql)?:\/\//.test(url)) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({
      connectionString: url,
      ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: true },
      max: 5,
    });
    return {
      ...wrap((sql, params) => pool.query(sql, params)),
      exec: (sql) => pool.query(sql),
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const out = await fn(wrap((sql, params) => client.query(sql, params)));
          await client.query('COMMIT');
          return out;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  }

  const { PGlite } = await import('@electric-sql/pglite');
  if (!url.startsWith('memory://')) mkdirSync(url, { recursive: true });
  const lite = new PGlite(url);
  return {
    ...wrap((sql, params) => lite.query(sql, params)),
    exec: (sql) => lite.exec(sql),
    tx: (fn) => lite.transaction((t) => fn(wrap((sql, params) => t.query(sql, params)))),
    close: () => lite.close(),
  };
}

/** Apply every numbered migration that has not run yet. Safe on every boot. */
export async function migrate(db) {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const done = new Set((await db.query('SELECT name FROM schema_migrations')).map((r) => r.name));
  const files = readdirSync(migrationsDir).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort();
  for (const name of files) {
    if (done.has(name)) continue;
    const sql = readFileSync(join(migrationsDir, name), 'utf8');
    await db.tx(async (t) => {
      for (const statement of sql.split(/;\s*(?:\n|$)/).map((s) => s.trim()).filter(Boolean)) await t.query(statement);
      await t.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    });
    console.error(`[db] applied ${name}`);
  }
}

/** Connect and migrate: what the server, the MCP server and the tests all start with. */
export async function open(url) {
  const db = await connect(url);
  await migrate(db);
  return db;
}
