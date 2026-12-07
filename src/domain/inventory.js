import { BOOKING_STATES, assertTransition } from './bookingStateMachine.js';
import { normalizeIsoDate } from './dates.js';
import { DomainError } from './errors.js';
import { newId, newReference } from './ids.js';
import { Queue } from './waitlistQueue.js';

export function createStore() {
  return {
    events: new Map(),
    tiers: new Map(),
    bookingsById: new Map(),
    bookingsByReference: new Map(),
    waitlists: new Map(),
  };
}

function requireNonEmptyString(value, fieldName) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', `${fieldName} is required`);
  }
  return value.trim();
}

export function createEvent(store, { title, city, venue, startsAt, organizerId = null }) {
  const cleanTitle = requireNonEmptyString(title, 'title');
  const cleanCity = requireNonEmptyString(city, 'city');
  const cleanVenue = requireNonEmptyString(venue, 'venue');
  const cleanStartsAt = normalizeIsoDate(startsAt, 'startsAt');

  const event = {
    id: newId(),
    organizerId,
    title: cleanTitle,
    city: cleanCity,
    venue: cleanVenue,
    startsAt: cleanStartsAt,
    published: false,
    tierIds: [],
    createdAt: new Date().toISOString(),
  };

  store.events.set(event.id, event);
  return { ...event, tierIds: [...event.tierIds] };
}

export function addTier(store, eventId, { name, priceCents, capacity }) {
  const event = store.events.get(eventId);
  if (!event) {
    throw new DomainError('NOT_FOUND', `Event "${eventId}" not found`);
  }

  const cleanName = requireNonEmptyString(name, 'name');
  if (!Number.isInteger(priceCents) || priceCents < 0) {
    throw new DomainError('VALIDATION', 'priceCents must be a non-negative whole integer');
  }
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new DomainError('VALIDATION', 'capacity must be a whole integer of at least 1');
  }

  for (const existingTierId of event.tierIds) {
    const existing = store.tiers.get(existingTierId);
    if (existing && existing.name.toLowerCase() === cleanName.toLowerCase()) {
      throw new DomainError('VALIDATION', `Tier "${cleanName}" already exists for this event`);
    }
  }

  const tier = {
    id: newId(),
    eventId: event.id,
    name: cleanName,
    priceCents,
    capacity,
    sold: 0,
  };

  store.tiers.set(tier.id, tier);
  store.waitlists.set(tier.id, new Queue());
  event.tierIds.push(tier.id);

  return { ...tier, seatsLeft: tier.capacity - tier.sold };
}

export function publishEvent(store, eventId) {
  const event = store.events.get(eventId);
  if (!event) {
    throw new DomainError('NOT_FOUND', `Event "${eventId}" not found`);
  }
  if (event.tierIds.length === 0) {
    throw new DomainError('INVALID_STATE', 'Cannot publish an event with no ticket tiers');
  }
  event.published = true;
  return { ...event, tierIds: [...event.tierIds] };
}

export function unpublishEvent(store, eventId) {
  const event = store.events.get(eventId);
  if (!event) {
    throw new DomainError('NOT_FOUND', `Event "${eventId}" not found`);
  }
  event.published = false;
  return { ...event, tierIds: [...event.tierIds] };
}

export function summarizeEvent(event, tiers) {
  let minPriceCents = null;
  let totalCapacity = 0;
  let totalSold = 0;

  for (const tier of tiers) {
    if (minPriceCents === null || tier.priceCents < minPriceCents) {
      minPriceCents = tier.priceCents;
    }
    totalCapacity += tier.capacity;
    totalSold += tier.sold;
  }

  return {
    id: event.id,
    organizerId: event.organizerId ?? null,
    title: event.title,
    city: event.city,
    venue: event.venue,
    startsAt: event.startsAt,
    published: Boolean(event.published),
    minPriceCents,
    totalCapacity,
    totalSold,
    seatsLeft: totalCapacity - totalSold,
    tierCount: tiers.length,
  };
}

export function listEventSummaries(store, { publishedOnly = true } = {}) {
  const summaries = [];
  for (const event of store.events.values()) {
    if (publishedOnly && !event.published) {
      continue;
    }
    const tiers = event.tierIds.map((id) => store.tiers.get(id)).filter(Boolean);
    summaries.push(summarizeEvent(event, tiers));
  }
  return summaries;
}

export function bookTickets(store, { tierId, attendeeName, userId = null, quantity }) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    throw new DomainError('VALIDATION', 'quantity must be a whole integer between 1 and 10');
  }

  const tier = store.tiers.get(tierId);
  if (!tier) {
    throw new DomainError('NOT_FOUND', `Ticket tier "${tierId}" not found`);
  }

  const event = store.events.get(tier.eventId);
  if (!event || !event.published) {
    throw new DomainError('INVALID_STATE', 'Cannot book tickets for an unpublished event');
  }

  const buyer = userId ?? attendeeName;
  requireNonEmptyString(buyer, 'attendeeName');

  const seatsLeft = tier.capacity - tier.sold;
  if (quantity > seatsLeft) {
    throw new DomainError('SOLD_OUT', `Only ${seatsLeft} seat(s) left in tier "${tier.name}"`);
  }

  let reference = newReference();
  while (store.bookingsByReference.has(reference)) {
    reference = newReference();
  }

  const booking = {
    id: newId(),
    reference,
    eventId: event.id,
    tierId: tier.id,
    userId: userId ?? null,
    attendeeName: attendeeName ?? buyer,
    quantity,
    unitPriceCents: tier.priceCents,
    totalCents: tier.priceCents * quantity,
    status: BOOKING_STATES.PENDING,
    createdAt: new Date().toISOString(),
  };

  tier.sold += quantity;
  store.bookingsById.set(booking.id, booking);
  store.bookingsByReference.set(booking.reference, booking);

  return { ...booking };
}

export function findBookingByReference(store, reference) {
  if (typeof reference !== 'string' || reference.trim() === '') {
    throw new DomainError('VALIDATION', 'reference is required');
  }
  const booking = store.bookingsByReference.get(reference.trim());
  return booking ? { ...booking } : null;
}

export function cancelBooking(store, reference) {
  const key = requireNonEmptyString(reference, 'reference');
  const booking = store.bookingsByReference.get(key);
  if (!booking) {
    throw new DomainError('NOT_FOUND', `Booking "${key}" not found`);
  }

  assertTransition(booking.status, BOOKING_STATES.CANCELLED);

  const tier = store.tiers.get(booking.tierId);
  booking.status = BOOKING_STATES.CANCELLED;
  booking.cancelledAt = new Date().toISOString();
  tier.sold -= booking.quantity;

  const waitlist = store.waitlists.get(tier.id);
  const nextInLine = waitlist && !waitlist.isEmpty() ? waitlist.dequeue() : null;

  return {
    booking: { ...booking },
    nextInLine,
  };
}

export function joinWaitlist(store, { tierId, attendeeName, quantity = 1 }) {
  const cleanName = requireNonEmptyString(attendeeName, 'attendeeName');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    throw new DomainError('VALIDATION', 'quantity must be a whole integer between 1 and 10');
  }

  const tier = store.tiers.get(tierId);
  if (!tier) {
    throw new DomainError('NOT_FOUND', `Ticket tier "${tierId}" not found`);
  }

  const seatsLeft = tier.capacity - tier.sold;
  if (seatsLeft > 0) {
    throw new DomainError('NOT_SOLD_OUT', `Tier "${tier.name}" still has ${seatsLeft} seat(s) left`);
  }

  let waitlist = store.waitlists.get(tier.id);
  if (!waitlist) {
    waitlist = new Queue();
    store.waitlists.set(tier.id, waitlist);
  }

  const existing = waitlist
    .toArray()
    .find((entry) => entry.attendeeName.toLowerCase() === cleanName.toLowerCase());
  if (existing) {
    throw new DomainError('ALREADY_ON_WAITLIST', `${cleanName} is already on the waitlist`);
  }

  const entry = {
    id: newId(),
    tierId: tier.id,
    attendeeName: cleanName,
    quantity,
    joinedAt: new Date().toISOString(),
  };

  const position = waitlist.enqueue(entry);
  return { ...entry, position };
}
