import { BOOKING_STATES, assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { systemClock } from '../lib/clock.js';
import { signTicketToken } from '../lib/ticketToken.js';

export function createBookingService({
  repo,
  paymentGateway,
  seatService,
  ticketTokenSecret,
  clock = systemClock,
  bookingHoldMs = 15 * 60 * 1000,
}) {
  async function enrichBooking(booking) {
    if (!booking) return null;
    const [event, tier] = await Promise.all([
      repo.findEventById(booking.eventId),
      repo.findTierById(booking.tierId),
    ]);

    let ticketToken = null;
    if (
      ticketTokenSecret &&
      (booking.status === BOOKING_STATES.PAID || booking.status === BOOKING_STATES.CHECKED_IN)
    ) {
      ticketToken = signTicketToken(
        { reference: booking.reference, issuedAt: booking.paidAt ?? booking.createdAt },
        { secret: ticketTokenSecret },
      );
    }

    return {
      ...booking,
      eventTitle: event?.title ?? null,
      eventCity: event?.city ?? null,
      eventVenue: event?.venue ?? null,
      eventStartsAt: event?.startsAt ?? null,
      tierName: tier?.name ?? null,
      ticketToken,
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
      const nowIso = clock.now().toISOString();

      // Check expiry before paying a pending booking
      if (booking.status === BOOKING_STATES.PENDING && booking.expiresAt <= nowIso) {
        const { changed } = await repo.transitionBookingCancelledOrRefundedAtomic({
          reference: booking.reference,
          expectedStatus: BOOKING_STATES.PENDING,
          newStatus: BOOKING_STATES.CANCELLED,
          timestamp: nowIso,
          refundCents: 0,
        });
        if (changed) {
          await seatService.releaseAndOfferSeats({
            tierId: booking.tierId,
            quantity: booking.quantity,
          });
        }
        throw new DomainError('BOOKING_EXPIRED', 'This booking hold has expired');
      }

      // Check state transition BEFORE charging card so paid/cancelled bookings are never charged
      assertTransition(booking.status, BOOKING_STATES.PAID);

      // Charge mock gateway; if declined, booking remains pending and caller can retry
      const charge = await paymentGateway.charge({
        amountCents: booking.totalCents,
        bookingReference: booking.reference,
        cardToken,
        shouldDecline,
      });

      const { changed, booking: updated } = await repo.markBookingPaidAtomic({
        reference: booking.reference,
        paidAt: nowIso,
        paymentId: charge.paymentId,
      });

      if (!changed) {
        // Guard against simultaneous double-pay race
        await paymentGateway.refund({
          paymentId: charge.paymentId,
          amountCents: booking.totalCents,
          bookingReference: booking.reference,
        });
        throw new DomainError(
          'INVALID_TRANSITION',
          `Booking "${booking.reference}" is no longer pending`,
        );
      }

      return enrichBooking(updated);
    },

    async previewRefund({ reference, userId }) {
      const booking = await requireOwnedBooking(reference, userId);

      if (booking.status === BOOKING_STATES.PENDING) {
        return {
          status: booking.status,
          totalCents: booking.totalCents,
          refundCents: 0,
          percent: 0,
        };
      }

      if (booking.status === BOOKING_STATES.PAID) {
        const event = await repo.findEventById(booking.eventId);
        const { refundCents, percent } = calculateRefund({
          amountCents: booking.totalCents,
          startsAt: event.startsAt,
          now: clock.now(),
        });
        return {
          status: booking.status,
          totalCents: booking.totalCents,
          refundCents,
          percent,
        };
      }

      throw new DomainError(
        'INVALID_TRANSITION',
        `Booking with status "${booking.status}" cannot be cancelled`,
      );
    },

    async cancelBooking({ reference, userId }) {
      const booking = await requireOwnedBooking(reference, userId);
      const nowIso = clock.now().toISOString();

      if (booking.status === BOOKING_STATES.PENDING) {
        assertTransition(booking.status, BOOKING_STATES.CANCELLED);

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

        await seatService.releaseAndOfferSeats({
          tierId: booking.tierId,
          quantity: booking.quantity,
        });

        return { booking: await enrichBooking(updated), refundCents: 0 };
      }

      if (booking.status === BOOKING_STATES.PAID) {
        const event = await repo.findEventById(booking.eventId);
        const { refundCents } = calculateRefund({
          amountCents: booking.totalCents,
          startsAt: event.startsAt,
          now: clock.now(),
        });

        const nextStatus =
          refundCents > 0 ? BOOKING_STATES.REFUNDED : BOOKING_STATES.CANCELLED;
        assertTransition(booking.status, nextStatus);

        // Compare-and-set status FIRST so cancelling twice never refunds or releases seats twice
        const { changed, booking: updated } = await repo.transitionBookingCancelledOrRefundedAtomic({
          reference: booking.reference,
          expectedStatus: BOOKING_STATES.PAID,
          newStatus: nextStatus,
          timestamp: nowIso,
          refundCents,
        });
        if (!changed) {
          throw new DomainError('INVALID_TRANSITION', 'Booking was already cancelled or updated');
        }

        if (refundCents > 0) {
          await paymentGateway.refund({
            paymentId: booking.paymentId,
            amountCents: refundCents,
            bookingReference: booking.reference,
          });
        }

        await seatService.releaseAndOfferSeats({
          tierId: booking.tierId,
          quantity: booking.quantity,
        });

        return { booking: await enrichBooking(updated), refundCents };
      }

      // Already cancelled, refunded, or checked_in
      assertTransition(booking.status, BOOKING_STATES.CANCELLED);
      throw new DomainError('INVALID_TRANSITION', 'Booking cannot be cancelled');
    },

    async expirePendingBookings() {
      const nowIso = clock.now().toISOString();
      const expired = await repo.findExpiredPendingBookings(nowIso);
      let expiredCount = 0;
      const createdOffers = [];

      for (const booking of expired) {
        const { changed } = await repo.transitionBookingCancelledOrRefundedAtomic({
          reference: booking.reference,
          expectedStatus: BOOKING_STATES.PENDING,
          newStatus: BOOKING_STATES.CANCELLED,
          timestamp: nowIso,
          refundCents: 0,
        });
        if (changed) {
          expiredCount += 1;
          const result = await seatService.releaseAndOfferSeats({
            tierId: booking.tierId,
            quantity: booking.quantity,
          });
          createdOffers.push(...result.offeredEntries);
        }
      }

      return { expiredCount, createdOffers };
    },
  };
}
