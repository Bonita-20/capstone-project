import { loadConfig } from './config.js';
import { openDatabase } from './db/connection.js';
import { createApp } from './http/app.js';
import { runMaintenance } from './jobs/maintenance.js';
import { createSqliteRepository } from './repositories/sqlite.js';

const config = loadConfig();
const db = openDatabase(config.dbPath);
const repo = createSqliteRepository(db);

const { server, services } = createApp({
  repo,
  authTokenSecret: config.authTokenSecret,
  ticketTokenSecret: config.ticketTokenSecret,
  authTokenTtlSeconds: config.authTokenTtlSeconds,
  bookingHoldMs: config.bookingHoldMs,
  waitlistOfferMs: config.waitlistOfferMs,
});

const maintenanceTimer = setInterval(() => {
  runMaintenance({
    bookingService: services.bookingService,
    waitlistService: services.waitlistService,
  }).catch((err) => {
    console.error('[maintenance] error:', err.message);
  });
}, config.maintenanceIntervalMs);
maintenanceTimer.unref();

server.listen(config.port, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : config.port;
  console.log(`Event Ticketing server running at http://localhost:${port}`);
});

function shutdown() {
  clearInterval(maintenanceTimer);
  server.close(() => {
    repo.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
