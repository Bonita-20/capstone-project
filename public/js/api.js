import { MOCK_EVENTS } from './mockData.js';

const eventsState = structuredClone(MOCK_EVENTS);
const bookingsState = new Map();

function summarize(evt) {
  const minPriceCents =
    evt.tiers.length > 0 ? Math.min(...evt.tiers.map((t) => t.priceCents)) : null;
  const seatsLeft = evt.tiers.reduce((sum, t) => sum + t.seatsLeft, 0);
  return {
    id: evt.id,
    title: evt.title,
    city: evt.city,
    venue: evt.venue,
    startsAt: evt.startsAt,
    published: evt.published,
    minPriceCents,
    seatsLeft,
  };
}

export async function listEvents(filters = {}) {
  let list = eventsState.map(summarize);
  if (filters.q) {
    const q = filters.q.toLowerCase();
    list = list.filter(
      (e) => e.title.toLowerCase().includes(q) || e.venue.toLowerCase().includes(q),
    );
  }
  if (filters.city) {
    const c = filters.city.toLowerCase();
    list = list.filter((e) => e.city.toLowerCase() === c);
  }
  if (filters.maxPriceCents !== undefined) {
    list = list.filter((e) => e.minPriceCents !== null && e.minPriceCents <= Number(filters.maxPriceCents));
  }
  if (filters.onlyAvailable === 'true') {
    list = list.filter((e) => e.seatsLeft > 0);
  }
  const sortBy = filters.sortBy || 'date';
  if (sortBy === 'price') {
    list.sort((a, b) => (a.minPriceCents ?? Infinity) - (b.minPriceCents ?? Infinity));
  } else if (sortBy === 'availability') {
    list.sort((a, b) => b.seatsLeft - a.seatsLeft);
  } else {
    list.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  }
  return list;
}

export async function getEvent(eventId) {
  const found = eventsState.find((e) => e.id === eventId);
  if (!found) throw new Error('Event not found');
  return structuredClone(found);
}

export async function createBooking({ tierId, quantity }) {
  for (const evt of eventsState) {
    const tier = evt.tiers.find((t) => t.id === tierId);
    if (!tier) continue;
    if (quantity < 1 || quantity > 10 || quantity > tier.seatsLeft) {
      throw new Error('Not enough seats left');
    }
    tier.sold += quantity;
    tier.seatsLeft -= quantity;
    const ref = `MOCK-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const booking = {
      reference: ref,
      eventId: evt.id,
      tierId: tier.id,
      tierName: tier.name,
      quantity,
      totalCents: tier.priceCents * quantity,
      status: 'pending',
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    };
    bookingsState.set(ref, booking);
    return structuredClone(booking);
  }
  throw new Error('Tier not found');
}

export async function pay(reference, { shouldDecline = false } = {}) {
  const booking = bookingsState.get(reference);
  if (!booking) throw new Error('Booking not found');
  if (shouldDecline) {
    throw new Error('Payment was declined by the card issuer.');
  }
  booking.status = 'paid';
  return structuredClone(booking);
}
