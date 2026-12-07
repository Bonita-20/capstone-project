import { systemClock } from '../lib/clock.js';

export function createSeatService({ repo, clock = systemClock, waitlistOfferMs = 10 * 60 * 1000 }) {
  return {
    /**
     * Takes `quantity` seats that are currently still counted in ticket_tiers.sold
     * (from a just-cancelled/expired booking or an expired waitlist offer) and
     * offers them in FIFO order to waiting waitlist entries.
     * Any seats claimed by a waitlist offer stay counted in `sold` so nobody else
     * can buy them. Any leftover seats are returned to general availability.
     */
    async releaseAndOfferSeats({ tierId, quantity }) {
      let remaining = quantity;
      const offeredEntries = [];

      if (remaining > 0) {
        const waiting = await repo.listWaitingEntriesByTier(tierId);
        const nowMs = clock.now().getTime();
        const offeredAt = new Date(nowMs).toISOString();
        const offerExpiresAt = new Date(nowMs + waitlistOfferMs).toISOString();

        for (const entry of waiting) {
          if (remaining <= 0) break;
          if (entry.quantity <= remaining) {
            const { changed, entry: updated } = await repo.offerWaitlistEntryAtomic({
              entryId: entry.id,
              offeredAt,
              offerExpiresAt,
            });
            if (changed) {
              remaining -= entry.quantity;
              offeredEntries.push(updated);
            }
          }
        }
      }

      if (remaining > 0) {
        await repo.releaseTierSeats(tierId, remaining);
      }

      return {
        offeredEntries,
        releasedToPool: remaining,
      };
    },
  };
}
