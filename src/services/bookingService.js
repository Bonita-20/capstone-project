import { BOOKING_STATES, assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import { systemClock } from '../lib/clock.js';

export function createBookingService({
  repo,
  paymentGateway,
  clock = systemClock,
  bookingHoldMs = 15 * 60 * 1000,
}) {
  async function enrichBooking(booking) {
    if (!booking) return null;
    const [event, tier] = await Promise.all([
      repo.findEventById(booking.eventId),
      repo.findTierById(booking.tierId),
    ]);
    return {
      ...booking,
      eventTitle: event?.title ?? null,
      eventCity: event?.city ?? null,
      eventVenue: event?.venue ?? null,
      eventStartsAt: event?.startsAt ?? null,
      tierName: tier?.name ?? null,
    };
  }

  async function requireOwnedBooking(reference, userId) {
    if (typeof reference !== 'string' || reference.trim() === '') {
      throw new DomainError('VALIDATION', 'Booking reference is required');
    }
    const booking = await repo.findBookingByReference(reference.trim());
    if (!booking) {
      throw new DomainError('NOT_FOUND', `Booking "${reference}" not found`);
    }
    if (booking.userId !== userId) {
      throw new DomainError('FORBIDDEN', 'You do not have access to this booking');
    }
    return booking;
  }

  return {
    async createBooking({ userId, tierId, quantity }) {
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
        throw new DomainError('VALIDATION', 'quantity must be a whole integer between 1 and 10');
      }

      const tier = await repo.findTierById(tierId);
      if (!tier) {
        throw new DomainError('NOT_FOUND', `Ticket tier "${tierId}" not found`);
      }

      const event = await repo.findEventById(tier.eventId);
      if (!event || !event.published) {
        throw new DomainError('INVALID_STATE', 'Cannot book tickets for an unpublished event');
      }

      const nowMs = clock.now().getTime();
      const createdAt = new Date(nowMs).toISOString();
      const expiresAt = new Date(nowMs + bookingHoldMs).toISOString();

      let reference = newReference();
      while (await repo.findBookingByReference(reference)) {
        reference = newReference();
      }

      const booking = await repo.createBookingAtomic({
        id: newId(),
        reference,
        eventId: event.id,
        tierId: tier.id,
        userId,
        quantity,
        unitPriceCents: tier.priceCents,
        totalCents: tier.priceCents * quantity,
        status: BOOKING_STATES.PENDING,
        expiresAt,
        createdAt,
      });

      return enrichBooking(booking);
    },

    async getBooking({ reference, userId }) {
      const booking = await requireOwnedBooking(reference, userId);
      return enrichBooking(booking);
    },

    async listUserBookings(userId) {
      const bookings = await repo.listBookingsByUser(userId);
      return Promise.all(bookings.map(enrichBooking));
    },

    async payBooking({ reference, userId, cardToken = 'tok_visa_ok', shouldDecline = false }) {
      const booking = await requireOwnedBooking(reference, userId);
      assertTransition(booking.status, BOOKING_STATES.PAID);

      const charge = await paymentGateway.charge({
        amountCents: booking.totalCents,
        bookingReference: booking.reference,
        cardToken,
        shouldDecline,
      });

      const nowIso = clock.now().toISOString();
      const { changed, booking: updated } = await repo.markBookingPaidAtomic({
        reference: booking.reference,
        paidAt: nowIso,
        paymentId: charge.paymentId,
      });

      if (!changed) {
        throw new DomainError('INVALID_TRANSITION', `Booking "${booking.reference}" is no longer pending`);
      }

      return enrichBooking(updated);
    },

    async cancelBooking({ reference, userId }) {
      const booking = await requireOwnedBooking(reference, userId);
      if (booking.status !== BOOKING_STATES.PENDING) {
        throw new DomainError('INVALID_TRANSITION', 'Only unpaid pending bookings can be cancelled in Build 4');
      }
      assertTransition(booking.status, BOOKING_STATES.CANCELLED);

      const nowIso = clock.now().toISOString();
      const { changed, booking: updated } = await repo.transitionBookingCancelledOrRefundedAtomic({
        reference: booking.reference,
        expectedStatus: BOOKING_STATES.PENDING,
        newStatus: BOOKING_STATES.CANCELLED,
        timestamp: nowIso,
        refundCents: 0,
      });
      if (!changed) {
        throw new DomainError('INVALID_TRANSITION', 'Booking could not be cancelled');
      }

      await repo.releaseTierSeats(booking.tierId, booking.quantity);
      return { booking: await enrichBooking(updated), refundCents: 0 };
    },
  };
}
