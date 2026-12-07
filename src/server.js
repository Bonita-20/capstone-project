import { loadConfig } from './config.js';
import { openDatabase } from './db/connection.js';
import { createApp } from './http/app.js';
import { createSqliteRepository } from './repositories/sqlite.js';

const config = loadConfig();
const db = openDatabase(config.dbPath);
const repo = createSqliteRepository(db);
const { server } = createApp({
  repo,
  authTokenSecret: config.authTokenSecret,
  authTokenTtlSeconds: config.authTokenTtlSeconds,
  bookingHoldMs: config.bookingHoldMs,
});

server.listen(config.port, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : config.port;
  console.log(`Event Ticketing server running at http://localhost:${port}`);
});

function shutdown() {
  server.close(() => {
    repo.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
