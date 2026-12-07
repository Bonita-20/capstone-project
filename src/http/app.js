import { readFile, stat } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError, statusForErrorCode } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { createMockPaymentGateway } from '../lib/mockPaymentGateway.js';
import { createRateLimiter } from '../lib/rateLimit.js';
import { registerAuthRoutes } from '../routes/auth.js';
import { registerBookingRoutes } from '../routes/bookings.js';
import { registerCheckinRoutes } from '../routes/checkin.js';
import { registerEventRoutes } from '../routes/events.js';
import { registerWaitlistRoutes } from '../routes/waitlist.js';
import { createAuthService } from '../services/authService.js';
import { createBookingService } from '../services/bookingService.js';
import { createCheckinService } from '../services/checkinService.js';
import { createEventService } from '../services/eventService.js';
import { createSeatService } from '../services/seatService.js';
import { createWaitlistService } from '../services/waitlistService.js';
import { createRouter } from './router.js';
import { applySecurityHeaders } from './securityHeaders.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PUBLIC_DIR = path.resolve(__dirname, '..', '..', 'public');
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
});

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req, { allowEmpty = false } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(new DomainError('VALIDATION', 'Request body is too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (raw === '') {
        if (allowEmpty) {
          resolve({});
          return;
        }
        reject(new DomainError('VALIDATION', 'Request body must be valid JSON'));
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new DomainError('VALIDATION', 'Request body must be a JSON object'));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new DomainError('VALIDATION', 'Invalid JSON body'));
      }
    });

    req.on('error', () => {
      reject(new DomainError('VALIDATION', 'Failed to read request body'));
    });
  });
}

async function serveStatic(res, pathname, publicDir) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    sendJson(res, 400, { error: { code: 'VALIDATION', message: 'Invalid path encoding' } });
    return;
  }

  if (decoded.includes('\0')) {
    sendJson(res, 400, { error: { code: 'VALIDATION', message: 'Invalid path' } });
    return;
  }

  const relativePath = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const rootDir = path.resolve(publicDir);
  const fullPath = path.resolve(rootDir, relativePath);

  // Prevent directory traversal outside public/
  if (fullPath !== rootDir && !fullPath.startsWith(rootDir + path.sep)) {
    sendJson(res, 403, { error: { code: 'FORBIDDEN', message: 'Access denied' } });
    return;
  }

  try {
    const info = await stat(fullPath);
    if (!info.isFile()) {
      sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'File not found' } });
      return;
    }
    const content = await readFile(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': content.length,
    });
    res.end(content);
  } catch {
    sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'File not found' } });
  }
}

export function createApp({
  repo,
  authTokenSecret,
  ticketTokenSecret,
  clock = systemClock,
  paymentGateway = createMockPaymentGateway(),
  bookingHoldMs = 15 * 60 * 1000,
  waitlistOfferMs = 10 * 60 * 1000,
  authTokenTtlSeconds = 86400,
  publicDir = DEFAULT_PUBLIC_DIR,
  loginRateLimit = { windowMs: 60_000, maxRequests: 100 },
  checkinRateLimit = { windowMs: 60_000, maxRequests: 120 },
}) {
  const authService = createAuthService({
    repo,
    tokenSecret: authTokenSecret,
    tokenTtlSeconds: authTokenTtlSeconds,
    clock,
  });

  const eventService = createEventService({ repo, clock });

  const seatService = createSeatService({
    repo,
    clock,
    waitlistOfferMs,
  });

  const waitlistService = createWaitlistService({
    repo,
    seatService,
    clock,
    bookingHoldMs,
  });

  const bookingService = createBookingService({
    repo,
    paymentGateway,
    seatService,
    ticketTokenSecret,
    clock,
    bookingHoldMs,
  });

  const checkinService = createCheckinService({
    repo,
    ticketTokenSecret,
    clock,
  });

  const loginRateLimiter = createRateLimiter({ ...loginRateLimit, clock });
  const checkinRateLimiter = createRateLimiter({ ...checkinRateLimit, clock });
  const authGuardOptions = { tokenSecret: authTokenSecret, clock };

  const router = createRouter();

  router.get('/health', async (ctx) => {
    ctx.sendJson(200, { status: 'ok' });
  });

  registerAuthRoutes(router, { authService, authGuardOptions, loginRateLimiter });
  registerEventRoutes(router, { eventService, authGuardOptions });
  registerBookingRoutes(router, { bookingService, authGuardOptions });
  registerWaitlistRoutes(router, { waitlistService, authGuardOptions });
  registerCheckinRoutes(router, { checkinService, authGuardOptions, checkinRateLimiter });

  const server = http.createServer(async (req, res) => {
    applySecurityHeaders(res);

    try {
      const host = req.headers.host || 'localhost';
      const url = new URL(req.url || '/', `http://${host}`);
      const method = (req.method || 'GET').toUpperCase();
      const pathname = url.pathname;

      const matched = router.match(method, pathname);
      if (matched) {
        const clientIp = req.socket?.remoteAddress || 'unknown';
        await matched.handler({
          req,
          res,
          url,
          params: matched.params,
          clientIp,
          readJson: (opts) => readJsonBody(req, opts),
          sendJson: (statusCode, payload) => sendJson(res, statusCode, payload),
        });
        return;
      }

      if (pathname === '/api' || pathname.startsWith('/api/')) {
        sendJson(res, 404, {
          error: {
            code: 'NOT_FOUND',
            message: `No route for ${method} ${pathname}`,
          },
        });
        return;
      }

      if (method === 'GET' || method === 'HEAD') {
        await serveStatic(res, pathname, publicDir);
        return;
      }

      sendJson(res, 405, {
        error: {
          code: 'VALIDATION',
          message: `Method ${method} not allowed`,
        },
      });
    } catch (err) {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (err instanceof DomainError) {
        const status = statusForErrorCode(err.code);
        if (err.code === 'RATE_LIMITED' && err.details?.retryAfterSeconds) {
          res.setHeader('Retry-After', String(err.details.retryAfterSeconds));
        }
        sendJson(res, status, {
          error: {
            code: err.code,
            message: err.message,
          },
        });
        return;
      }

      // Never expose stack traces or internal errors to clients
      sendJson(res, 500, {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected error occurred',
        },
      });
    }
  });

  return {
    server,
    services: {
      authService,
      eventService,
      seatService,
      waitlistService,
      bookingService,
      checkinService,
    },
    paymentGateway,
  };
}
