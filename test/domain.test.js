import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DomainError } from '../src/domain/errors.js';
import { filterEvents, searchEvents, sortEvents } from '../src/domain/eventSearch.js';
import { newId, newReference } from '../src/domain/ids.js';
import {
  addTier,
  bookTickets,
  cancelBooking,
  createEvent,
  createStore,
  findBookingByReference,
  joinWaitlist,
  listEventSummaries,
  publishEvent,
  unpublishEvent,
} from '../src/domain/inventory.js';
import { mergeSort } from '../src/domain/sorting.js';
import { Queue } from '../src/domain/waitlistQueue.js';

describe('Build 1: Queue, IDs, and Inventory core', () => {
  it('Queue operates in FIFO order with O(1) linked-list operations', () => {
    const q = new Queue();
    assert.equal(q.size, 0);
    assert.equal(q.peek(), undefined);
    assert.equal(q.dequeue(), undefined);

    q.enqueue('A');
    q.enqueue('B');
    q.enqueue('C');
    assert.equal(q.size, 3);
    assert.equal(q.peek(), 'A');
    assert.equal(q.dequeue(), 'A');
    assert.equal(q.dequeue(), 'B');
    assert.equal(q.size, 1);
    assert.equal(q.dequeue(), 'C');
    assert.equal(q.size, 0);
    assert.equal(q.dequeue(), undefined);
  });

  it('newId and newReference generate safe, unique identifiers', () => {
    const id1 = newId();
    const id2 = newId();
    assert.notEqual(id1, id2);

    const ref = newReference();
    assert.match(ref, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.doesNotMatch(ref, /[01OIL]/);
  });

  it('S02: creates draft event hidden from public list and rejects invalid inputs', () => {
    const store = createStore();
    const evt = createEvent(store, {
      title: 'Lagos Tech Meetup',
      city: 'Lagos',
      venue: 'Zone Tech Park',
      startsAt: '2026-12-15T16:00:00.000Z',
    });

    assert.ok(evt.id);
    assert.equal(evt.published, false);
    assert.equal(listEventSummaries(store, { publishedOnly: true }).length, 0);
    assert.equal(listEventSummaries(store, { publishedOnly: false }).length, 1);

    assert.throws(
      () => createEvent(store, { title: '', city: 'Lagos', venue: 'Hub', startsAt: '2026-12-15T10:00:00Z' }),
      (err) => err instanceof DomainError && err.code === 'VALIDATION',
    );
    assert.throws(
      () => createEvent(store, { title: 'Test', city: '', venue: 'Hub', startsAt: '2026-12-15T10:00:00Z' }),
      (err) => err instanceof DomainError && err.code === 'VALIDATION',
    );
    assert.throws(
      () => createEvent(store, { title: 'Test', city: 'Lagos', venue: 'Hub', startsAt: '2026-02-30' }),
      (err) => err instanceof DomainError && err.code === 'VALIDATION',
    );
    assert.equal(listEventSummaries(store, { publishedOnly: false }).length, 1);
  });

  it('S03: adds ticket tier with whole cents and validates capacity/price/eventId', () => {
    const store = createStore();
    const evt = createEvent(store, {
      title: 'Concert',
      city: 'Lagos',
      venue: 'Arena',
      startsAt: '2026-12-20T18:00:00.000Z',
    });

    const tier = addTier(store, evt.id, { name: 'General', priceCents: 500000, capacity: 100 });
    assert.equal(tier.sold, 0);
    assert.equal(tier.seatsLeft, 100);
    assert.equal(tier.priceCents, 500000);

    assert.throws(
      () => addTier(store, evt.id, { name: 'BadPrice', priceCents: 50.5, capacity: 10 }),
      (err) => err instanceof DomainError && err.code === 'VALIDATION',
    );
    assert.throws(
      () => addTier(store, evt.id, { name: 'BadCap', priceCents: 1000, capacity: 0 }),
      (err) => err instanceof DomainError && err.code === 'VALIDATION',
    );
    assert.throws(
      () => addTier(store, 'missing-id', { name: 'General', priceCents: 1000, capacity: 10 }),
      (err) => err instanceof DomainError && err.code === 'NOT_FOUND',
    );
  });

  it('S04: publishes event with tiers, refuses publishing without tiers, and supports unpublish', () => {
    const store = createStore();
    const evt = createEvent(store, {
      title: 'Design Day',
      city: 'Abuja',
      venue: 'Civic Hall',
      startsAt: '2026-12-18T10:00:00.000Z',
    });

    assert.throws(
      () => publishEvent(store, evt.id),
      (err) => err instanceof DomainError && err.code === 'INVALID_STATE',
    );

    addTier(store, evt.id, { name: 'Standard', priceCents: 200000, capacity: 20 });
    const pub = publishEvent(store, evt.id);
    assert.equal(pub.published, true);
    assert.equal(listEventSummaries(store, { publishedOnly: true }).length, 1);

    const unpub = unpublishEvent(store, evt.id);
    assert.equal(unpub.published, false);
    assert.equal(listEventSummaries(store, { publishedOnly: true }).length, 0);
  });

  it('S06: books tickets, rejects overselling without mutating, validates qty, cancels once, and notifies waitlist', () => {
    const store = createStore();
    const evt = createEvent(store, {
      title: 'Small Show',
      city: 'Lagos',
      venue: 'Studio',
      startsAt: '2026-12-21T19:00:00.000Z',
    });
    const tier = addTier(store, evt.id, { name: 'General', priceCents: 100000, capacity: 3 });
    publishEvent(store, evt.id);

    const b1 = bookTickets(store, { tierId: tier.id, attendeeName: 'Ada', quantity: 2 });
    assert.equal(b1.status, 'pending');
    assert.equal(b1.totalCents, 200000);
    assert.equal(store.tiers.get(tier.id).sold, 2);
    assert.equal(findBookingByReference(store, b1.reference).id, b1.id);

    // Only 1 seat left, booking 2 throws SOLD_OUT and changes nothing
    assert.throws(
      () => bookTickets(store, { tierId: tier.id, attendeeName: 'Tunde', quantity: 2 }),
      (err) => err instanceof DomainError && err.code === 'SOLD_OUT',
    );
    assert.equal(store.tiers.get(tier.id).sold, 2);

    // Invalid quantities: 0, negative, fractional, > 10
    for (const badQty of [0, -1, 1.5, 11]) {
      assert.throws(
        () => bookTickets(store, { tierId: tier.id, attendeeName: 'Tunde', quantity: badQty }),
        (err) => err instanceof DomainError && err.code === 'VALIDATION',
      );
    }

    // Fill last seat and test waitlist + cancel
    const b2 = bookTickets(store, { tierId: tier.id, attendeeName: 'Tunde', quantity: 1 });
    joinWaitlist(store, { tierId: tier.id, attendeeName: 'Chidi', quantity: 1 });
    joinWaitlist(store, { tierId: tier.id, attendeeName: 'Zainab', quantity: 1 });

    const cancelled = cancelBooking(store, b2.reference);
    assert.equal(cancelled.booking.status, 'cancelled');
    assert.equal(cancelled.nextInLine.attendeeName, 'Chidi');
    assert.equal(store.tiers.get(tier.id).sold, 2);

    // Cancelling twice throws INVALID_TRANSITION and does not release seats again
    assert.throws(
      () => cancelBooking(store, b2.reference),
      (err) => err instanceof DomainError && err.code === 'INVALID_TRANSITION',
    );
    assert.equal(store.tiers.get(tier.id).sold, 2);
  });
});

describe('Build 2: mergeSort and S05 event search/filter/sort', () => {
  it('mergeSort is stable, returns a new array, handles empty list, and never mutates input', () => {
    assert.deepEqual(mergeSort([], (a, b) => a - b), []);

    const input = [
      { key: 2, tag: 'first-2' },
      { key: 1, tag: 'first-1' },
      { key: 2, tag: 'second-2' },
      { key: 1, tag: 'second-1' },
      { key: 2, tag: 'third-2' },
    ];
    const snapshot = input.map((x) => ({ ...x }));
    const sorted = mergeSort(input, (a, b) => a.key - b.key);

    assert.notEqual(sorted, input);
    assert.deepEqual(input, snapshot);
    assert.deepEqual(
      sorted.map((x) => x.tag),
      ['first-1', 'second-1', 'first-2', 'second-2', 'third-2'],
    );
  });

  const sampleEvents = [
    {
      id: 'e1',
      title: 'Lagos Tech Meetup',
      city: 'Lagos',
      venue: 'Zone Tech Park',
      startsAt: '2026-12-05T17:00:00.000Z',
      published: true,
      minPriceCents: 300000,
      seatsLeft: 20,
    },
    {
      id: 'e2',
      title: 'Abuja Jazz Night',
      city: 'Abuja',
      venue: 'Hilton Gardens',
      startsAt: '2026-12-05T17:00:00.000Z',
      published: true,
      minPriceCents: 150000,
      seatsLeft: 50,
    },
    {
      id: 'e3',
      title: 'Lagos Art Expo',
      city: 'Lagos',
      venue: 'Civic Centre',
      startsAt: '2026-12-03T10:00:00.000Z',
      published: true,
      minPriceCents: null,
      seatsLeft: 0,
    },
    {
      id: 'e4',
      title: 'Lagos Acoustic Session',
      city: 'Lagos',
      venue: 'Freedom Park',
      startsAt: '2026-12-05T14:00:00.000Z',
      published: true,
      minPriceCents: 500000,
      seatsLeft: 5,
    },
  ];

  it('S05: searches case-insensitively by text and filters by city', () => {
    const jazz = filterEvents(sampleEvents, { q: 'JAZZ' });
    assert.deepEqual(jazz.map((e) => e.id), ['e2']);

    const lagos = filterEvents(sampleEvents, { city: 'lagos' });
    assert.deepEqual(lagos.map((e) => e.id), ['e1', 'e3', 'e4']);
  });

  it('S05: filters by maxPriceCents excluding tierless events and sorts cheapest first', () => {
    const res = searchEvents(sampleEvents, { maxPriceCents: 350000 }, 'price');
    assert.deepEqual(res.map((e) => e.id), ['e2', 'e1']);
  });

  it('S05: sorts by date earliest first and breaks ties by title, then id', () => {
    const sorted = sortEvents(sampleEvents, 'date');
    assert.deepEqual(sorted.map((e) => e.id), ['e3', 'e4', 'e2', 'e1']);
  });

  it('S05: date-only "to" filter includes events later that same day (e.g. 5 PM)', () => {
    const res = filterEvents(sampleEvents, { to: '2026-12-05' });
    assert.ok(res.some((e) => e.id === 'e1'));
    assert.equal(res.length, 4);
  });

  it('S05: sorts by availability (most seats left first)', () => {
    const sorted = sortEvents(sampleEvents, 'availability');
    assert.deepEqual(sorted.map((e) => e.id), ['e2', 'e1', 'e4', 'e3']);
  });

  it('S05: rejects bad date, fractional price, and unknown sortBy with VALIDATION', () => {
    assert.throws(
      () => filterEvents(sampleEvents, { from: '2026-02-30' }),
      (err) => err instanceof DomainError && err.code === 'VALIDATION',
    );
    assert.throws(
      () => filterEvents(sampleEvents, { maxPriceCents: 12.5 }),
      (err) => err instanceof DomainError && err.code === 'VALIDATION',
    );
    assert.throws(
      () => sortEvents(sampleEvents, 'popularity'),
      (err) => err instanceof DomainError && err.code === 'VALIDATION',
    );
  });

  it('S05: never mutates the original event list', () => {
    const copy = sampleEvents.map((e) => ({ ...e }));
    searchEvents(sampleEvents, { city: 'lagos' }, 'price');
    sortEvents(sampleEvents, 'availability');
    assert.deepEqual(sampleEvents, copy);
  });
});
