import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('TICKET_TOKEN_SECRET must be provided with no default value');
  }
}

/**
 * Signs a compact ticket token containing ONLY booking reference and issued-at timestamp.
 * Never includes personal data (name, email, userId).
 */
export function signTicketToken({ reference, issuedAt }, { secret } = {}) {
  requireSecret(secret);
  if (typeof reference !== 'string' || reference.trim() === '') {
    throw new DomainError('VALIDATION', 'Booking reference is required to sign ticket');
  }
  const iat =
    typeof issuedAt === 'number'
      ? Math.floor(issuedAt)
      : Math.floor((issuedAt instanceof Date ? issuedAt.getTime() : Date.parse(issuedAt)) / 1000);
  if (!Number.isFinite(iat)) {
    throw new DomainError('VALIDATION', 'issuedAt must be a valid timestamp');
  }

  // Strictly whitelist only ref and iat — no personal data ever enters the payload
  const payloadJson = JSON.stringify({ ref: reference.trim(), iat });
  const encodedPayload = Buffer.from(payloadJson, 'utf8').toString('base64url');
  const signature = createHmac('sha256', secret).update(encodedPayload).digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifyTicketToken(token, { secret } = {}) {
  requireSecret(secret);
  if (typeof token !== 'string' || token.trim() === '') {
    throw new DomainError('INVALID', 'Ticket code is invalid');
  }

  const parts = token.trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new DomainError('INVALID', 'Ticket code is invalid');
  }

  const [encodedPayload, encodedSig] = parts;
  const expectedSig = createHmac('sha256', secret).update(encodedPayload).digest();

  let actualSig;
  try {
    actualSig = Buffer.from(encodedSig, 'base64url');
  } catch {
    throw new DomainError('INVALID', 'Ticket code is invalid');
  }

  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    throw new DomainError('INVALID', 'Ticket code is invalid');
  }

  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    throw new DomainError('INVALID', 'Ticket code is invalid');
  }

  if (
    !parsed ||
    typeof parsed.ref !== 'string' ||
    parsed.ref.trim() === '' ||
    typeof parsed.iat !== 'number'
  ) {
    throw new DomainError('INVALID', 'Ticket code is invalid');
  }

  return {
    reference: parsed.ref,
    issuedAt: parsed.iat,
  };
}
