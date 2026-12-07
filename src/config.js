import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

function loadDotEnvFile(envPath = path.resolve(process.cwd(), '.env')) {
  if (!existsSync(envPath)) {
    return;
  }
  const content = readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

export function loadConfig(env = process.env, { loadEnvFile = true } = {}) {
  if (loadEnvFile && env === process.env) {
    loadDotEnvFile();
  }

  const nodeEnv = env.NODE_ENV ?? 'development';
  const port = env.PORT !== undefined && env.PORT !== '' ? Number(env.PORT) : 3000;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid PORT: ${env.PORT}`);
  }

  const dbPath = env.DB_PATH || path.resolve(process.cwd(), 'data', 'ticketing.db');

  let authTokenSecret = env.AUTH_TOKEN_SECRET;
  let ticketTokenSecret = env.TICKET_TOKEN_SECRET;

  if (nodeEnv === 'production') {
    if (!authTokenSecret || authTokenSecret.length < 16) {
      throw new Error('AUTH_TOKEN_SECRET must be set (at least 16 chars) in production');
    }
    if (!ticketTokenSecret || ticketTokenSecret.length < 16) {
      throw new Error('TICKET_TOKEN_SECRET must be set (at least 16 chars) in production');
    }
    if (authTokenSecret === ticketTokenSecret) {
      throw new Error('AUTH_TOKEN_SECRET and TICKET_TOKEN_SECRET must be different');
    }
  } else {
    // Ephemeral per-process random secrets when env vars are unset in dev (never hardcoded)
    if (!authTokenSecret) {
      authTokenSecret = randomBytes(32).toString('hex');
    }
    if (!ticketTokenSecret) {
      ticketTokenSecret = randomBytes(32).toString('hex');
    }
    if (authTokenSecret === ticketTokenSecret) {
      throw new Error('AUTH_TOKEN_SECRET and TICKET_TOKEN_SECRET must be different');
    }
  }

  const bookingHoldMs = Number(env.BOOKING_HOLD_MS ?? 15 * 60 * 1000);
  const waitlistOfferMs = Number(env.WAITLIST_OFFER_MS ?? 10 * 60 * 1000);
  const maintenanceIntervalMs = Number(env.MAINTENANCE_INTERVAL_MS ?? 30 * 1000);

  return Object.freeze({
    nodeEnv,
    port,
    dbPath,
    authTokenSecret,
    ticketTokenSecret,
    authTokenTtlSeconds: Number(env.AUTH_TOKEN_TTL_SECONDS ?? 60 * 60 * 24),
    bookingHoldMs,
    waitlistOfferMs,
    maintenanceIntervalMs,
  });
}
