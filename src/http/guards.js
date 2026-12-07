import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { verifyToken } from '../lib/token.js';

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (typeof header !== 'string') {
    return null;
  }
  const [scheme, token] = header.trim().split(/\s+/);
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) {
    return null;
  }
  return token;
}

export function getOptionalUser(req, { tokenSecret, clock = systemClock }) {
  const token = extractBearerToken(req);
  if (!token) {
    return null;
  }
  const payload = verifyToken(token, { secret: tokenSecret, now: clock.now() });
  return {
    id: payload.sub,
    email: payload.email,
    role: payload.role,
  };
}

export function requireUser(req, { tokenSecret, clock = systemClock }) {
  const token = extractBearerToken(req);
  if (!token) {
    throw new DomainError('UNAUTHENTICATED', 'Authorization bearer token is required');
  }
  const payload = verifyToken(token, { secret: tokenSecret, now: clock.now() });
  return {
    id: payload.sub,
    email: payload.email,
    role: payload.role,
  };
}

export function requireRole(user, allowedRoles) {
  const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
  if (!user || !roles.includes(user.role)) {
    throw new DomainError('FORBIDDEN', 'You do not have permission to perform this action');
  }
}
