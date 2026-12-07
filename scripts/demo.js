import {
  addTier,
  bookTickets,
  cancelBooking,
  createEvent,
  createStore,
  findBookingByReference,
  joinWaitlist,
  publishEvent,
} from '../src/domain/inventory.js';

const store = createStore();

console.log('=== Event Ticketing Terminal Demo (Build 1) ===\n');

const event = createEvent(store, {
  title: 'Lagos Indie Concert',
  city: 'Lagos',
  venue: 'Terra Kulture',
  startsAt: '2026-12-20T19:00:00.000Z',
});
console.log(`1. Created draft event: "${event.title}" (${event.id})`);

const tier = addTier(store, event.id, {
  name: 'Front Row',
  priceCents: 500000,
  capacity: 3,
});
publishEvent(store, event.id);
console.log(`2. Added tier "${tier.name}" (₦5,000, capacity ${tier.capacity}) and published event.`);

const adaBooking = bookTickets(store, {
  tierId: tier.id,
  attendeeName: 'Ada',
  quantity: 2,
});
console.log(
  `3. Ada booked 2 of 3 seats -> ref ${adaBooking.reference} (total ${adaBooking.totalCents} kobo, 1 seat left)`,
);

try {
  bookTickets(store, {
    tierId: tier.id,
    attendeeName: 'Bayo',
    quantity: 2,
  });
} catch (err) {
  console.log(`4. Bayo asked for 2 seats when only 1 was left -> refused (${err.code}): ${err.message}`);
}

const tundeBooking = bookTickets(store, {
  tierId: tier.id,
  attendeeName: 'Tunde',
  quantity: 1,
});
console.log(`5. Tunde booked the last seat -> ref ${tundeBooking.reference} (tier is now SOLD OUT)`);

const w1 = joinWaitlist(store, { tierId: tier.id, attendeeName: 'Bayo', quantity: 1 });
const w2 = joinWaitlist(store, { tierId: tier.id, attendeeName: 'Zainab', quantity: 1 });
console.log(`6. Two people joined the waitlist: #${w1.position} ${w1.attendeeName}, #${w2.position} ${w2.attendeeName}`);

const lookedUp = findBookingByReference(store, adaBooking.reference);
console.log(
  `7. O(1) Map lookup for ${adaBooking.reference}: attendee = ${lookedUp.attendeeName}, qty = ${lookedUp.quantity}`,
);

const cancelled = cancelBooking(store, adaBooking.reference);
console.log(`8. Ada cancelled ${cancelled.booking.reference}. Seats freed.`);
console.log(`9. Next person in line from FIFO waitlist: ${cancelled.nextInLine.attendeeName}`);
