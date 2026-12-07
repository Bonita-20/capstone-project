import { DomainError } from '../domain/errors.js';
import { systemClock } from './clock.js';

export function createRateLimiter({
  windowMs = 60_000,
  maxRequests = 30,
  clock = systemClock,
} = {}) {
  const buckets = new Map();

  function prune(timestamps, cutoff) {
    let start = 0;
    while (start < timestamps.length && timestamps[start] <= cutoff) {
      start += 1;
    }
    return start > 0 ? timestamps.slice(start) : timestamps;
  }

  return {
    check(key) {
      const nowMs = clock.now().getTime();
      const cutoff = nowMs - windowMs;
      const existing = buckets.get(key) ?? [];
      const active = prune(existing, cutoff);

      if (active.length >= maxRequests) {
        const oldest = active[0];
        const retryAfterMs = Math.max(1000, oldest + windowMs - nowMs);
        buckets.set(key, active);
        throw new DomainError(
          'RATE_LIMITED',
          'Too many requests. Please wait a moment and try again.',
          { retryAfterSeconds: Math.ceil(retryAfterMs / 1000) },
        );
      }

      active.push(nowMs);
      buckets.set(key, active);
      return { remaining: maxRequests - active.length };
    },

    reset() {
      buckets.clear();
    },
  };
}
