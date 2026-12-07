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
  const parsedDate = new Date(startsAt);
  if (typeof startsAt !== 'string' || Number.isNaN(parsedDate.getTime())) {
    throw new DomainError('VALIDATION', 'startsAt must be a valid ISO date string');
  }

  const event = {
    id: newId(),
    organizerId,
    title: cleanTitle,
    city: cleanCity,
    venue: cleanVenue,
    startsAt: parsedDate.toISOString(),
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
    status: 'pending',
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
  if (booking.status === 'cancelled') {
    throw new DomainError('INVALID_STATE', `Booking "${key}" is already cancelled`);
  }

  const tier = store.tiers.get(booking.tierId);
  booking.status = 'cancelled';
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
