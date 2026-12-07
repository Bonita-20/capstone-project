import { parseStrictDateMs } from './dates.js';
import { DomainError } from './errors.js';
import { mergeSort } from './sorting.js';

const VALID_SORTS = new Set(['date', 'price', 'availability']);

export function filterEvents(summaries, criteria = {}) {
  if (!Array.isArray(summaries)) {
    throw new DomainError('VALIDATION', 'summaries must be an array');
  }
  if (criteria === null || typeof criteria !== 'object') {
    throw new DomainError('VALIDATION', 'criteria must be an object');
  }

  const { q, city, from, to, maxPriceCents, onlyAvailable } = criteria;

  let qLower = null;
  if (q !== undefined && q !== null && String(q).trim() !== '') {
    qLower = String(q).trim().toLowerCase();
  }

  let cityLower = null;
  if (city !== undefined && city !== null && String(city).trim() !== '') {
    cityLower = String(city).trim().toLowerCase();
  }

  let fromMs = null;
  if (from !== undefined && from !== null && String(from).trim() !== '') {
    fromMs = parseStrictDateMs(String(from), 'from', { endOfDayIfDateOnly: false });
  }

  let toMs = null;
  if (to !== undefined && to !== null && String(to).trim() !== '') {
    toMs = parseStrictDateMs(String(to), 'to', { endOfDayIfDateOnly: true });
  }

  if (fromMs !== null && toMs !== null && fromMs > toMs) {
    throw new DomainError('VALIDATION', '"from" date cannot be after "to" date');
  }

  let maxPrice = null;
  if (maxPriceCents !== undefined && maxPriceCents !== null && maxPriceCents !== '') {
    const parsed =
      typeof maxPriceCents === 'string' && /^-?\d+$/.test(maxPriceCents.trim())
        ? Number(maxPriceCents.trim())
        : maxPriceCents;
    if (typeof parsed !== 'number' || !Number.isInteger(parsed) || parsed < 0) {
      throw new DomainError('VALIDATION', 'maxPriceCents must be a non-negative whole integer');
    }
    maxPrice = parsed;
  }

  const requireAvailable = onlyAvailable === true || onlyAvailable === 'true';

  const filtered = [];
  for (const event of summaries) {
    if (qLower !== null) {
      const title = String(event.title ?? '').toLowerCase();
      const venue = String(event.venue ?? '').toLowerCase();
      if (!title.includes(qLower) && !venue.includes(qLower)) {
        continue;
      }
    }

    if (cityLower !== null) {
      const eventCity = String(event.city ?? '').trim().toLowerCase();
      if (eventCity !== cityLower) {
        continue;
      }
    }

    if (fromMs !== null || toMs !== null) {
      const eventMs = Date.parse(event.startsAt);
      if (Number.isNaN(eventMs)) {
        continue;
      }
      if (fromMs !== null && eventMs < fromMs) {
        continue;
      }
      if (toMs !== null && eventMs > toMs) {
        continue;
      }
    }

    if (maxPrice !== null) {
      if (event.minPriceCents === null || event.minPriceCents === undefined) {
        continue;
      }
      if (event.minPriceCents > maxPrice) {
        continue;
      }
    }

    if (requireAvailable) {
      const seatsLeft = event.seatsLeft ?? 0;
      if (seatsLeft <= 0) {
        continue;
      }
    }

    filtered.push(event);
  }

  return filtered;
}

function compareTitleThenId(a, b) {
  const titleA = String(a.title ?? '').toLowerCase();
  const titleB = String(b.title ?? '').toLowerCase();
  if (titleA < titleB) return -1;
  if (titleA > titleB) return 1;

  const idA = String(a.id ?? '');
  const idB = String(b.id ?? '');
  if (idA < idB) return -1;
  if (idA > idB) return 1;
  return 0;
}

export function sortEvents(summaries, sortBy = 'date') {
  if (!Array.isArray(summaries)) {
    throw new DomainError('VALIDATION', 'summaries must be an array');
  }

  const mode = sortBy === undefined || sortBy === null || sortBy === '' ? 'date' : sortBy;
  if (!VALID_SORTS.has(mode)) {
    throw new DomainError('VALIDATION', `Unknown sortBy option: "${mode}"`);
  }

  if (mode === 'date') {
    return mergeSort(summaries, (a, b) => {
      const timeA = Date.parse(a.startsAt);
      const timeB = Date.parse(b.startsAt);
      if (timeA !== timeB) {
        return timeA - timeB;
      }
      return compareTitleThenId(a, b);
    });
  }

  if (mode === 'price') {
    return mergeSort(summaries, (a, b) => {
      const hasA = a.minPriceCents !== null && a.minPriceCents !== undefined;
      const hasB = b.minPriceCents !== null && b.minPriceCents !== undefined;
      if (!hasA && !hasB) return compareTitleThenId(a, b);
      if (!hasA) return 1;
      if (!hasB) return -1;
      if (a.minPriceCents !== b.minPriceCents) {
        return a.minPriceCents - b.minPriceCents;
      }
      return compareTitleThenId(a, b);
    });
  }

  // availability: most seats left first
  return mergeSort(summaries, (a, b) => {
    const availA = a.seatsLeft ?? 0;
    const availB = b.seatsLeft ?? 0;
    if (availA !== availB) {
      return availB - availA;
    }
    return compareTitleThenId(a, b);
  });
}

export function searchEvents(summaries, criteria = {}, sortBy = 'date') {
  const filtered = filterEvents(summaries, criteria);
  return sortEvents(filtered, sortBy);
}
