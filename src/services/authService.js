import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { systemClock } from '../lib/clock.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signToken } from '../lib/token.js';

const VALID_ROLES = new Set(['attendee', 'organizer', 'staff']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeUser(user) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export function createAuthService({
  repo,
  tokenSecret,
  tokenTtlSeconds = 86400,
  clock = systemClock,
}) {
  return {
    async signup({ email, password, role = 'attendee' }) {
      if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) {
        throw new DomainError('VALIDATION', 'A valid email address is required');
      }
      if (typeof password !== 'string' || password.length < 8) {
        throw new DomainError('VALIDATION', 'Password must be at least 8 characters');
      }
      if (!VALID_ROLES.has(role)) {
        throw new DomainError('VALIDATION', 'Role must be attendee, organizer, or staff');
      }

      const normalizedEmail = email.trim().toLowerCase();
      const existing = await repo.findUserByEmail(normalizedEmail);
      if (existing) {
        throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      }

      const passwordHash = await hashPassword(password);
      const user = await repo.createUser({
        id: newId(),
        email: normalizedEmail,
        passwordHash,
        role,
        createdAt: clock.now().toISOString(),
      });

      const token = signToken(
        { sub: user.id, email: user.email, role: user.role },
        { secret: tokenSecret, expiresInSeconds: tokenTtlSeconds, now: clock.now() },
      );

      return { user: sanitizeUser(user), token };
    },

    async login({ email, password }) {
      if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
        throw new DomainError('INVALID_CREDENTIALS', 'Invalid email or password');
      }

      const normalizedEmail = email.trim().toLowerCase();
      const user = await repo.findUserByEmail(normalizedEmail);

      if (!user) {
        throw new DomainError('INVALID_CREDENTIALS', 'Invalid email or password');
      }

      const valid = await verifyPassword(password, user.passwordHash);
      if (!valid) {
        throw new DomainError('INVALID_CREDENTIALS', 'Invalid email or password');
      }

      const token = signToken(
        { sub: user.id, email: user.email, role: user.role },
        { secret: tokenSecret, expiresInSeconds: tokenTtlSeconds, now: clock.now() },
      );

      return { user: sanitizeUser(user), token };
    },

    async getMe(userId) {
      const user = await repo.findUserById(userId);
      if (!user) {
        throw new DomainError('UNAUTHENTICATED', 'User account not found');
      }
      return sanitizeUser(user);
    },
  };
}
