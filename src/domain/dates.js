import { DomainError } from './errors.js';

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?$/;

function assertValidCalendarDate(year, month, day, fieldName) {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new DomainError('VALIDATION', `${fieldName} is not a real date`);
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    throw new DomainError('VALIDATION', `${fieldName} is not a real date`);
  }
}

export function isDateOnlyString(value) {
  return typeof value === 'string' && DATE_ONLY_RE.test(value.trim());
}

/**
 * Parses an ISO date or datetime string strictly, rejecting rolled-over
 * calendar dates such as 2026-02-30. Returns timestamp in ms.
 */
export function parseStrictDateMs(value, fieldName = 'date', { endOfDayIfDateOnly = false } = {}) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', `${fieldName} must be a valid ISO date string`);
  }

  const trimmed = value.trim();

  const dateOnlyMatch = DATE_ONLY_RE.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    assertValidCalendarDate(year, month, day, fieldName);
    if (endOfDayIfDateOnly) {
      return Date.UTC(year, month - 1, day, 23, 59, 59, 999);
    }
    return Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  }

  const dtMatch = ISO_DATETIME_RE.exec(trimmed);
  if (!dtMatch) {
    throw new DomainError('VALIDATION', `${fieldName} must be a valid ISO date string`);
  }

  const year = Number(dtMatch[1]);
  const month = Number(dtMatch[2]);
  const day = Number(dtMatch[3]);
  const hour = Number(dtMatch[4]);
  const minute = Number(dtMatch[5]);
  const second = dtMatch[6] !== undefined ? Number(dtMatch[6]) : 0;

  assertValidCalendarDate(year, month, day, fieldName);
  if (hour > 23 || minute > 59 || second > 59) {
    throw new DomainError('VALIDATION', `${fieldName} has an invalid time`);
  }

  // If timezone omitted, interpret as UTC for determinism
  const normalized = dtMatch[8] ? trimmed : `${trimmed}Z`;
  const ms = Date.parse(normalized);
  if (Number.isNaN(ms)) {
    throw new DomainError('VALIDATION', `${fieldName} is not a valid date`);
  }
  return ms;
}

export function normalizeIsoDate(value, fieldName = 'startsAt') {
  const ms = parseStrictDateMs(value, fieldName);
  return new Date(ms).toISOString();
}
