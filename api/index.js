// The course preview uses the same Express app as the local server.
// Migrations run once during the deployment build, never on a cold start.
import { connect } from '../src/db.js';
import { createApp } from '../src/http/app.js';

if (!process.env.DATABASE_URL) throw new Error('The deployment needs a PostgreSQL database.');
export default createApp(await connect(process.env.DATABASE_URL));
