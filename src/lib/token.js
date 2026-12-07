import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64url');
}

function base64UrlDecodeToJson(segment) {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf8');
    return JSON.parse(json);
  } catch {
    throw new DomainError('UNAUTHENTICATED', 'Invalid authentication token');
  }
}

function assertSecret(secret) {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('Auth token secret is required');
  }
}

export function signToken(
  payload,
  { secret, expiresInSeconds = 86400, now = new Date() } = {},
) {
  assertSecret(secret);
  const header = { alg: 'HS256', typ: 'JWT' };
  const iat = Math.floor((now instanceof Date ? now.getTime() : Date.parse(now)) / 1000);
  const body = {
    ...payload,
    iat,
    exp: iat + expiresInSeconds,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(body));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = createHmac('sha256', secret).update(signingInput).digest();

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

export function verifyToken(token, { secret, now = new Date() } = {}) {
  assertSecret(secret);

  if (typeof token !== 'string' || token.trim() === '') {
    throw new DomainError('UNAUTHENTICATED', 'Authentication token is required');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new DomainError('UNAUTHENTICATED', 'Malformed authentication token');
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = base64UrlDecodeToJson(encodedHeader);

  // Reject any algorithm other than HS256 (e.g. alg: "none")
  if (!header || header.alg !== 'HS256') {
    throw new DomainError('UNAUTHENTICATED', 'Unsupported token algorithm');
  }

  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const expectedSig = createHmac('sha256', secret).update(signingInput).digest();

  let actualSig;
  try {
    actualSig = Buffer.from(encodedSignature, 'base64url');
  } catch {
    throw new DomainError('UNAUTHENTICATED', 'Invalid token signature');
  }

  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    throw new DomainError('UNAUTHENTICATED', 'Invalid token signature');
  }

  const payload = base64UrlDecodeToJson(encodedPayload);
  const nowSec = Math.floor((now instanceof Date ? now.getTime() : Date.parse(now)) / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new DomainError('UNAUTHENTICATED', 'Authentication token has expired');
  }

  return payload;
}
