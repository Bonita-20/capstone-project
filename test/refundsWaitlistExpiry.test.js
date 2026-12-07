import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, it } from 'node:test';
import { openDatabase } from '../src/db/connection.js';
import { DomainError } from '../src/domain/errors.js';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { runMaintenance } from '../src/jobs/maintenance.js';
import { createFakeClock } from '../src/lib/clock.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createAuthService } from '../src/services/authService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';
import { createSeatService } from '../src/services/seatService.js';
import { createWaitlistService } from '../src/services/waitlistService.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function setupServices(initialIso = '2026-12-01T12:00:00.000Z') {
  const db = openDatabase(':memory:');
  const repo = createSqliteRepository(db);
  const clock = createFakeClock(initialIso);
  const paymentGateway = createMockPaymentGateway();
  const authSecret = randomBytes(32).toString('hex');
  const ticketSecret = randomBytes(32).toString('hex');

  const authService = createAuthService({ repo, tokenSecret: authSecret, clock });
  const eventService = createEventService({ repo, clock });
  const seatService = createSeatService({ repo, clock, waitlistOfferMs: 10 * 60 * 1000 });
  const waitlistService = createWaitlistService({
    repo,
    seatService,
    clock,
    bookingHoldMs: 15 * 60 * 1000,
  });
  const bookingService = createBookingService({
    repo,
    paymentGateway,
    seatService,
    ticketTokenSecret: ticketSecret,
    clock,
    bookingHoldMs: 15 * 60 * 1000,
  });

  return {
    repo,
    clock,
    paymentGateway,
    authService,
    eventService,
    seatService,
    waitlistService,
    bookingService,
    close: () => repo.close(),
  };
}

describe('Build 8: Pure refund policy boundary tests', () => {
  const startsAt = '2026-12-20T12:00:00.000Z';
  const startMs = Date.parse(startsAt);

  it('gives 100% at >= 7 days (including exact 7-day boundary)', () => {
    assert.deepEqual(
      calculateRefund({ amountCents: 100000, startsAt, now: new Date(startMs - 10 * DAY) }),
      { refundCents: 100000, percent: 100 },
    );
    assert.deepEqual(
      calculateRefund({ amountCents: 100000, startsAt, now: new Date(startMs - 7 * DAY) }),
      { refundCents: 100000, percent: 100 },
    );
  });

  it('gives 50% (floored) from 6 days 23 hours down to exact 2-day boundary', () => {
    assert.deepEqual(
      calculateRefund({ amountCents: 100001, startsAt, now: new Date(startMs - (6 * DAY + 23 * HOUR)) }),
      { refundCents: 50000, percent: 50 },
    );
    assert.deepEqual(
      calculateRefund({ amountCents: 100000, startsAt, now: new Date(startMs - 2 * DAY) }),
      { refundCents: 50000, percent: 50 },
    );
  });

  it('gives 0% below 2 days (e.g. 1 day 23 hours) and throws EVENT_STARTED at/after start', () => {
    assert.deepEqual(
      calculateRefund({ amountCents: 100000, startsAt, now: new Date(startMs - (1 * DAY + 23 * HOUR)) }),
      { refundCents: 0, percent: 0 },
    );
    assert.throws(
      () => calculateRefund({ amountCents: 100000, startsAt, now: new Date(startMs) }),
      (err) => err instanceof DomainError && err.code === 'EVENT_STARTED',
    );
    assert.throws(
      () => calculateRefund({ amountCents: 100000, startsAt, now: new Date(startMs + 1000) }),
      (err) => err instanceof DomainError && err.code === 'EVENT_STARTED',
    );
  });
});

describe('Build 8 (S09, S10, S11, S12): Refunds, expiry, and FIFO timed waitlist', () => {
  it('S09: refunds 100% / 50% / 0% by policy, releases seats once, and rejects double cancel', async () => {
    const s = setupServices('2026-12-10T12:00:00.000Z');
    try {
      const { user: org } = await s.authService.signup({
        email: 'org@r.test',
        password: 'password123',
        role: 'organizer',
      });
      const { user: att } = await s.authService.signup({
        email: 'att@r.test',
        password: 'password123',
        role: 'attendee',
      });

      const evt = await s.eventService.createEvent({
        organizerId: org.id,
        title: 'Refundable Show',
        city: 'Lagos',
        venue: 'Hall',
        startsAt: '2026-12-20T12:00:00.000Z', // 10 days away
      });
      const tier = await s.eventService.addTier({
        eventId: evt.id,
        organizerId: org.id,
        name: 'General',
        priceCents: 200000,
        capacity: 10,
      });
      await s.eventService.publishEvent({ eventId: evt.id, organizerId: org.id });

      // Book & pay 3 separate bookings
      const b1 = await s.bookingService.createBooking({ userId: att.id, tierId: tier.id, quantity: 2 });
      await s.bookingService.payBooking({ reference: b1.reference, userId: att.id });

      const b2 = await s.bookingService.createBooking({ userId: att.id, tierId: tier.id, quantity: 1 });
      await s.bookingService.payBooking({ reference: b2.reference, userId: att.id });

      const b3 = await s.bookingService.createBooking({ userId: att.id, tierId: tier.id, quantity: 1 });
      await s.bookingService.payBooking({ reference: b3.reference, userId: att.id });

      assert.equal((await s.repo.findTierById(tier.id)).sold, 4);

      // 10 days before -> 100% refund
      const c1 = await s.bookingService.cancelBooking({ reference: b1.reference, userId: att.id });
      assert.equal(c1.refundCents, 400000);
      assert.equal(c1.booking.status, 'refunded');
      assert.equal((await s.repo.findTierById(tier.id)).sold, 2);

      // Cancelling b1 twice is rejected and does NOT release seats again
      await assert.rejects(
        () => s.bookingService.cancelBooking({ reference: b1.reference, userId: att.id }),
        (err) => err.code === 'INVALID_TRANSITION',
      );
      assert.equal((await s.repo.findTierById(tier.id)).sold, 2);

      // Advance to 3 days before -> 50% refund
      s.clock.set('2026-12-17T12:00:00.000Z');
      const c2 = await s.bookingService.cancelBooking({ reference: b2.reference, userId: att.id });
      assert.equal(c2.refundCents, 100000);
      assert.equal(c2.booking.status, 'refunded');
      assert.equal((await s.repo.findTierById(tier.id)).sold, 1);

      // Advance to 1 day before -> 0% refund, seats still released
      s.clock.set('2026-12-19T12:00:00.000Z');
      const c3 = await s.bookingService.cancelBooking({ reference: b3.reference, userId: att.id });
      assert.equal(c3.refundCents, 0);
      assert.equal(c3.booking.status, 'cancelled');
      assert.equal((await s.repo.findTierById(tier.id)).sold, 0);
    } finally {
      s.close();
    }
  });

  it('S10: expires unpaid pending bookings, rejects paying expired bookings, leaves paid untouched', async () => {
    const s = setupServices('2026-12-10T12:00:00.000Z');
    try {
      const { user: org } = await s.authService.signup({
        email: 'org@exp.test',
        password: 'password123',
        role: 'organizer',
      });
      const { user: att } = await s.authService.signup({
        email: 'att@exp.test',
        password: 'password123',
        role: 'attendee',
      });

      const evt = await s.eventService.createEvent({
        organizerId: org.id,
        title: 'Expiry Show',
        city: 'Lagos',
        venue: 'Hall',
        startsAt: '2026-12-20T12:00:00.000Z',
      });
      const tier = await s.eventService.addTier({
        eventId: evt.id,
        organizerId: org.id,
        name: 'General',
        priceCents: 100000,
        capacity: 5,
      });
      await s.eventService.publishEvent({ eventId: evt.id, organizerId: org.id });

      const paidBooking = await s.bookingService.createBooking({ userId: att.id, tierId: tier.id, quantity: 1 });
      await s.bookingService.payBooking({ reference: paidBooking.reference, userId: att.id });

      const pending1 = await s.bookingService.createBooking({ userId: att.id, tierId: tier.id, quantity: 2 });
      const pending2 = await s.bookingService.createBooking({ userId: att.id, tierId: tier.id, quantity: 1 });
      assert.equal((await s.repo.findTierById(tier.id)).sold, 4);

      // Advance past 15-minute hold
      s.clock.advance(16 * 60 * 1000);

      // Paying pending2 after hold expiry fails with BOOKING_EXPIRED
      await assert.rejects(
        () => s.bookingService.payBooking({ reference: pending2.reference, userId: att.id }),
        (err) => err.code === 'BOOKING_EXPIRED',
      );

      // Maintenance job expires pending1 and leaves paidBooking untouched
      const result = await runMaintenance({
        bookingService: s.bookingService,
        waitlistService: s.waitlistService,
      });
      assert.equal(result.expiredBookings, 1);

      assert.equal((await s.repo.findBookingByReference(pending1.reference)).status, 'cancelled');
      assert.equal((await s.repo.findBookingByReference(paidBooking.reference)).status, 'paid');
      assert.equal((await s.repo.findTierById(tier.id)).sold, 1);
    } finally {
      s.close();
    }
  });

  it('S11 & S12: FIFO waitlist holds freed seat for A, passes to B on expiry, rejects A late accept', async () => {
    const s = setupServices('2026-12-10T12:00:00.000Z');
    try {
      const { user: org } = await s.authService.signup({
        email: 'org@wl.test',
        password: 'password123',
        role: 'organizer',
      });
      const { user: buyer } = await s.authService.signup({
        email: 'buyer@wl.test',
        password: 'password123',
        role: 'attendee',
      });
      const { user: userA } = await s.authService.signup({
        email: 'a@wl.test',
        password: 'password123',
        role: 'attendee',
      });
      const { user: userB } = await s.authService.signup({
        email: 'b@wl.test',
        password: 'password123',
        role: 'attendee',
      });
      const { user: userC } = await s.authService.signup({
        email: 'c@wl.test',
        password: 'password123',
        role: 'attendee',
      });
      const { user: outsider } = await s.authService.signup({
        email: 'outsider@wl.test',
        password: 'password123',
        role: 'attendee',
      });

      const evt = await s.eventService.createEvent({
        organizerId: org.id,
        title: 'Hot Show',
        city: 'Lagos',
        venue: 'Club',
        startsAt: '2026-12-25T20:00:00.000Z',
      });
      const tier = await s.eventService.addTier({
        eventId: evt.id,
        organizerId: org.id,
        name: 'Only Seat',
        priceCents: 300000,
        capacity: 1,
      });
      await s.eventService.publishEvent({ eventId: evt.id, organizerId: org.id });

      // S11: Joining waitlist while seats remain -> NOT_SOLD_OUT
      await assert.rejects(
        () => s.waitlistService.joinWaitlist({ userId: userA.id, tierId: tier.id, quantity: 1 }),
        (err) => err.code === 'NOT_SOLD_OUT',
      );

      // Sell out the tier
      const initialBooking = await s.bookingService.createBooking({
        userId: buyer.id,
        tierId: tier.id,
        quantity: 1,
      });

      // A, B, C join waitlist in order
      const wlA = await s.waitlistService.joinWaitlist({ userId: userA.id, tierId: tier.id, quantity: 1 });
      const wlB = await s.waitlistService.joinWaitlist({ userId: userB.id, tierId: tier.id, quantity: 1 });
      const wlC = await s.waitlistService.joinWaitlist({ userId: userC.id, tierId: tier.id, quantity: 1 });
      assert.deepEqual([wlA.position, wlB.position, wlC.position], [1, 2, 3]);

      // S11: Joining twice -> ALREADY_ON_WAITLIST
      await assert.rejects(
        () => s.waitlistService.joinWaitlist({ userId: userA.id, tierId: tier.id, quantity: 1 }),
        (err) => err.code === 'ALREADY_ON_WAITLIST',
      );

      // Cancel initial booking -> seat offered to A (not B or C), and seat is REALLY HELD
      await s.bookingService.cancelBooking({ reference: initialBooking.reference, userId: buyer.id });

      assert.equal((await s.repo.findWaitlistEntryById(wlA.id)).status, 'offered');
      assert.equal((await s.repo.findWaitlistEntryById(wlB.id)).status, 'waiting');
      assert.equal((await s.repo.findWaitlistEntryById(wlC.id)).status, 'waiting');

      // Outsider CANNOT steal A's held seat
      await assert.rejects(
        () => s.bookingService.createBooking({ userId: outsider.id, tierId: tier.id, quantity: 1 }),
        (err) => err.code === 'SOLD_OUT',
      );

      // Advance past 10-minute offer expiry -> maintenance passes offer to B
      s.clock.advance(11 * 60 * 1000);
      const maint = await runMaintenance({
        bookingService: s.bookingService,
        waitlistService: s.waitlistService,
      });
      assert.equal(maint.expiredOffers, 1);

      assert.equal((await s.repo.findWaitlistEntryById(wlA.id)).status, 'expired');
      assert.equal((await s.repo.findWaitlistEntryById(wlB.id)).status, 'offered');
      assert.equal((await s.repo.findWaitlistEntryById(wlC.id)).status, 'waiting');

      // A tries to accept expired offer -> OFFER_EXPIRED
      await assert.rejects(
        () => s.waitlistService.acceptOffer({ entryId: wlA.id, userId: userA.id }),
        (err) => err.code === 'OFFER_EXPIRED',
      );

      // B accepts in time -> creates pending booking using held seat (sold stays 1)
      const acceptedB = await s.waitlistService.acceptOffer({ entryId: wlB.id, userId: userB.id });
      assert.equal(acceptedB.booking.status, 'pending');
      assert.equal(acceptedB.entry.status, 'accepted');
      assert.equal((await s.repo.findTierById(tier.id)).sold, 1);

      // B pays -> confirmed!
      const paidB = await s.bookingService.payBooking({
        reference: acceptedB.booking.reference,
        userId: userB.id,
      });
      assert.equal(paidB.status, 'paid');
    } finally {
      s.close();
    }
  });
});
