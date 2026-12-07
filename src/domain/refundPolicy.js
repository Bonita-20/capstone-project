import { DomainError } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Pure refund calculation based on time remaining before event start.
 * - >= 7 days before start: 100%
 * - >= 2 days before start: 50% (floored to whole cents)
 * - < 2 days before start: 0%
 * - At or after event start: throws EVENT_STARTED
 */
export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new DomainError('VALIDATION', 'amountCents must be a non-negative whole integer');
  }

  const startMs = toTimestamp(startsAt, 'startsAt');
  const nowMs = toTimestamp(now, 'now');
  const diffMs = startMs - nowMs;

  if (diffMs <= 0) {
    throw new DomainError('EVENT_STARTED', 'Cannot refund a booking after the event has started');
  }

  if (diffMs >= 7 * DAY_MS) {
    return { refundCents: amountCents, percent: 100 };
  }

  if (diffMs >= 2 * DAY_MS) {
    return { refundCents: Math.floor(amountCents * 0.5), percent: 50 };
  }

  return { refundCents: 0, percent: 0 };
}

function toTimestamp(value, fieldName) {
  const date = value instanceof Date ? value : new Date(value);
  const ms = date.getTime();
  if (Number.isNaN(ms)) {
    throw new DomainError('VALIDATION', `${fieldName} must be a valid date`);
  }
  return ms;
}
