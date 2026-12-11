// Start-up: connect, run pending migrations, listen.
import { config } from './config.js';
import { open } from './db.js';
import { createApp } from './http/app.js';

const db = await open(config.databaseUrl);
const server = createApp(db).listen(config.port, () => console.error(`[http] Campus Events on ${config.publicBaseUrl} (port ${config.port})`));

const stop = async () => {
  server.close();
  await db.close();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
