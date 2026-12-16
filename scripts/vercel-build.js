import { open } from '../src/db.js';

if (!process.env.DATABASE_URL) throw new Error('Connect a PostgreSQL database before deploying.');
const db = await open(process.env.DATABASE_URL);
await db.close();
