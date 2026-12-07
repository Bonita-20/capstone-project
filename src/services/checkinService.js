import { BOOKING_STATES } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { verifyTicketToken } from '../lib/ticketToken.js';

export function createCheckinService({ repo, ticketTokenSecret, clock = systemClock }) {
  return {
    async checkIn({ token, eventId = null, staffUser }) {
      // If a specific door event is selected, verify staff assignment before touching tickets
      if (eventId) {
        const assignedToDoor = await repo.isStaffAssignedToEvent({
          eventId,
          staffUserId: staffUser.id,
        });
        if (!assignedToDoor) {
          throw new DomainError(
            'FORBIDDEN',
            'You are not assigned to check in tickets for this event',
          );
        }
      }

      const { reference } = verifyTicketToken(token, { secret: ticketTokenSecret });
      const existing = await repo.findBookingByReference(reference);
      if (!existing) {
        throw new DomainError('INVALID', 'Ticket code is invalid');
      }

      if (eventId && existing.eventId !== eventId) {
        throw new DomainError('WRONG_EVENT', 'This ticket belongs to a different event');
      }

      // Enforce staff assignment to the ticket's event (even when no eventId filter was passed)
      const assignedToTicketEvent = await repo.isStaffAssignedToEvent({
        eventId: existing.eventId,
        staffUserId: staffUser.id,
      });
      if (!assignedToTicketEvent) {
        throw new DomainError(
          'FORBIDDEN',
          'You are not assigned to check in tickets for this event',
        );
      }

      const checkedInAt = clock.now().toISOString();

      // Single atomic UPDATE prevents two simultaneous scans from both succeeding
      const { changed, booking } = await repo.checkInBookingAtomic({
        reference,
        eventId: eventId || existing.eventId,
        checkedInAt,
        staffUserId: staffUser.id,
      });

      if (changed) {
        const [event, tier] = await Promise.all([
          repo.findEventById(booking.eventId),
          repo.findTierById(booking.tierId),
        ]);
        return {
          booking: {
            ...booking,
            eventTitle: event?.title ?? null,
            tierName: tier?.name ?? null,
          },
          checkedInAt,
        };
      }

      if (!booking) {
        throw new DomainError('INVALID', 'Ticket code is invalid');
      }

      if (booking.status === BOOKING_STATES.CHECKED_IN) {
        throw new DomainError(
          'DUPLICATE_SCAN',
          `Ticket was already checked in at ${booking.checkedInAt}`,
          { checkedInAt: booking.checkedInAt },
        );
      }

      throw new DomainError(
        'INVALID_TRANSITION',
        `Ticket cannot be checked in because booking status is "${booking.status}"`,
      );
    },
  };
}
