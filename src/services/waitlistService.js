import { BOOKING_STATES } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import { systemClock } from '../lib/clock.js';

export function createWaitlistService({
  repo,
  seatService,
  clock = systemClock,
  bookingHoldMs = 15 * 60 * 1000,
}) {
  return {
    async joinWaitlist({ userId, tierId, quantity = 1 }) {
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
        throw new DomainError('VALIDATION', 'quantity must be a whole integer between 1 and 10');
      }

      const tier = await repo.findTierById(tierId);
      if (!tier) {
        throw new DomainError('NOT_FOUND', `Ticket tier "${tierId}" not found`);
      }

      const event = await repo.findEventById(tier.eventId);
      if (!event || !event.published) {
        throw new DomainError('INVALID_STATE', 'Cannot join waitlist for an unpublished event');
      }

      if (tier.seatsLeft > 0) {
        throw new DomainError('NOT_SOLD_OUT', 'This tier still has seats available to book');
      }

      return repo.createWaitlistEntry({
        id: newId(),
        tierId: tier.id,
        eventId: event.id,
        userId,
        quantity,
        createdAt: clock.now().toISOString(),
      });
    },

    async listUserWaitlist(userId) {
      const entries = await repo.listWaitlistByUser(userId);
      const enriched = [];
      for (const entry of entries) {
        const [event, tier] = await Promise.all([
          repo.findEventById(entry.eventId),
          repo.findTierById(entry.tierId),
        ]);
        enriched.push({
          ...entry,
          eventTitle: event?.title ?? null,
          eventStartsAt: event?.startsAt ?? null,
          tierName: tier?.name ?? null,
          unitPriceCents: tier?.priceCents ?? 0,
        });
      }
      return enriched;
    },

    async acceptOffer({ entryId, userId }) {
      const entry = await repo.findWaitlistEntryById(entryId);
      if (!entry) {
        throw new DomainError('NOT_FOUND', `Waitlist entry "${entryId}" not found`);
      }
      if (entry.userId !== userId) {
        throw new DomainError('FORBIDDEN', 'You can only accept your own waitlist offer');
      }

      const nowMs = clock.now().getTime();
      const nowIso = new Date(nowMs).toISOString();

      if (entry.status === 'expired') {
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }
      if (entry.status !== 'offered') {
        throw new DomainError('INVALID_STATE', `Waitlist entry is not currently offered (status: ${entry.status})`);
      }

      if (entry.offerExpiresAt <= nowIso) {
        const { changed } = await repo.expireWaitlistOfferAtomic({ entryId: entry.id, nowIso });
        if (changed) {
          await seatService.releaseAndOfferSeats({
            tierId: entry.tierId,
            quantity: entry.quantity,
          });
        }
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }

      const { changed, entry: accepted } = await repo.acceptWaitlistOfferAtomic({
        entryId: entry.id,
        nowIso,
      });
      if (!changed) {
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer is no longer available');
      }

      const tier = await repo.findTierById(entry.tierId);
      const expiresAt = new Date(nowMs + bookingHoldMs).toISOString();

      let reference = newReference();
      while (await repo.findBookingByReference(reference)) {
        reference = newReference();
      }

      const booking = await repo.createBookingFromHeldSeats({
        id: newId(),
        reference,
        eventId: entry.eventId,
        tierId: entry.tierId,
        userId,
        quantity: entry.quantity,
        unitPriceCents: tier.priceCents,
        totalCents: tier.priceCents * entry.quantity,
        status: BOOKING_STATES.PENDING,
        expiresAt,
        createdAt: nowIso,
      });

      return { booking, entry: accepted };
    },

    async expireOffers() {
      const nowIso = clock.now().toISOString();
      const expired = await repo.findExpiredWaitlistOffers(nowIso);
      let expiredCount = 0;
      const createdOffers = [];

      for (const entry of expired) {
        const { changed } = await repo.expireWaitlistOfferAtomic({
          entryId: entry.id,
          nowIso,
        });
        if (changed) {
          expiredCount += 1;
          const result = await seatService.releaseAndOfferSeats({
            tierId: entry.tierId,
            quantity: entry.quantity,
          });
          createdOffers.push(...result.offeredEntries);
        }
      }

      return { expiredCount, createdOffers };
    },
  };
}
