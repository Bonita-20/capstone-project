import { DomainError } from '../domain/errors.js';

function clone(obj) {
  return obj ? { ...obj } : null;
}

export function createMemoryRepository() {
  const usersById = new Map();
  const usersByEmail = new Map();
  const eventsById = new Map();
  const tiersById = new Map();
  const bookingsById = new Map();
  const bookingsByRef = new Map();
  const waitlistById = new Map();
  const waitlistSeqByTier = new Map();
  const eventStaffByKey = new Map();

  function tiersForEvent(eventId) {
    const list = [];
    for (const tier of tiersById.values()) {
      if (tier.eventId === eventId) {
        list.push({ ...tier, seatsLeft: tier.capacity - tier.sold });
      }
    }
    return list;
  }

  return {
    async createUser({ id, email, passwordHash, role, createdAt }) {
      const key = email.toLowerCase();
      if (usersByEmail.has(key)) {
        throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      }
      const user = { id, email: key, passwordHash, role, createdAt };
      usersById.set(id, user);
      usersByEmail.set(key, user);
      return clone(user);
    },

    async findUserByEmail(email) {
      return clone(usersByEmail.get(String(email).toLowerCase()));
    },

    async findUserById(id) {
      return clone(usersById.get(id));
    },

    async createEvent({ id, organizerId, title, city, venue, startsAt, published = false, createdAt }) {
      const event = {
        id,
        organizerId,
        title,
        city,
        venue,
        startsAt,
        published: Boolean(published),
        createdAt,
      };
      eventsById.set(id, event);
      return { ...event, tiers: [] };
    },

    async findEventById(id) {
      const event = eventsById.get(id);
      if (!event) return null;
      return { ...event, tiers: tiersForEvent(id) };
    },

    async updateEvent(id, fields) {
      const event = eventsById.get(id);
      if (!event) return null;
      if (fields.title !== undefined) event.title = fields.title;
      if (fields.city !== undefined) event.city = fields.city;
      if (fields.venue !== undefined) event.venue = fields.venue;
      if (fields.startsAt !== undefined) event.startsAt = fields.startsAt;
      if (fields.published !== undefined) event.published = Boolean(fields.published);
      return { ...event, tiers: tiersForEvent(id) };
    },

    async listEvents({ publishedOnly = false, organizerId = null } = {}) {
      const results = [];
      for (const event of eventsById.values()) {
        if (publishedOnly && !event.published) continue;
        if (organizerId !== null && event.organizerId !== organizerId) continue;
        results.push({ ...event, tiers: tiersForEvent(event.id) });
      }
      return results;
    },

    async createTier({ id, eventId, name, priceCents, capacity }) {
      if (!eventsById.has(eventId)) {
        throw new DomainError('NOT_FOUND', `Event "${eventId}" not found`);
      }
      for (const existing of tiersById.values()) {
        if (existing.eventId === eventId && existing.name.toLowerCase() === name.toLowerCase()) {
          throw new DomainError('VALIDATION', `Tier "${name}" already exists for this event`);
        }
      }
      const tier = { id, eventId, name, priceCents, capacity, sold: 0 };
      tiersById.set(id, tier);
      return { ...tier, seatsLeft: tier.capacity - tier.sold };
    },

    async findTierById(id) {
      const tier = tiersById.get(id);
      if (!tier) return null;
      return { ...tier, seatsLeft: tier.capacity - tier.sold };
    },

    async listTiersByEvent(eventId) {
      return tiersForEvent(eventId);
    },

    async createBookingAtomic(bookingInput) {
      const tier = tiersById.get(bookingInput.tierId);
      if (!tier) {
        throw new DomainError('NOT_FOUND', `Ticket tier "${bookingInput.tierId}" not found`);
      }
      if (tier.sold + bookingInput.quantity > tier.capacity) {
        throw new DomainError(
          'SOLD_OUT',
          `Only ${tier.capacity - tier.sold} seat(s) left in tier "${tier.name}"`,
        );
      }
      tier.sold += bookingInput.quantity;
      const booking = {
        ...bookingInput,
        paidAt: null,
        cancelledAt: null,
        refundedAt: null,
        refundCents: 0,
        paymentId: null,
        checkedInAt: null,
        checkedInBy: null,
      };
      bookingsById.set(booking.id, booking);
      bookingsByRef.set(booking.reference, booking);
      return clone(booking);
    },

    async createBookingFromHeldSeats(bookingInput) {
      const booking = {
        ...bookingInput,
        paidAt: null,
        cancelledAt: null,
        refundedAt: null,
        refundCents: 0,
        paymentId: null,
        checkedInAt: null,
        checkedInBy: null,
      };
      bookingsById.set(booking.id, booking);
      bookingsByRef.set(booking.reference, booking);
      return clone(booking);
    },

    async findBookingByReference(reference) {
      return clone(bookingsByRef.get(reference));
    },

    async findBookingById(id) {
      return clone(bookingsById.get(id));
    },

    async listBookingsByUser(userId) {
      const list = [];
      for (const booking of bookingsById.values()) {
        if (booking.userId === userId) {
          list.push(clone(booking));
        }
      }
      list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return list;
    },

    async listBookingsByEvent(eventId) {
      const list = [];
      for (const booking of bookingsById.values()) {
        if (booking.eventId === eventId) {
          list.push(clone(booking));
        }
      }
      list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return list;
    },

    async markBookingPaidAtomic({ reference, paidAt, paymentId }) {
      const booking = bookingsByRef.get(reference);
      if (!booking || booking.status !== 'pending') {
        return { changed: false, booking: clone(booking) };
      }
      booking.status = 'paid';
      booking.paidAt = paidAt;
      booking.paymentId = paymentId;
      return { changed: true, booking: clone(booking) };
    },

    async transitionBookingCancelledOrRefundedAtomic({
      reference,
      expectedStatus,
      newStatus,
      timestamp,
      refundCents = 0,
    }) {
      const booking = bookingsByRef.get(reference);
      if (!booking || booking.status !== expectedStatus) {
        return { changed: false, booking: clone(booking) };
      }
      booking.status = newStatus;
      booking.refundCents = refundCents;
      if (newStatus === 'refunded') {
        booking.refundedAt = timestamp;
      } else {
        booking.cancelledAt = timestamp;
      }
      return { changed: true, booking: clone(booking) };
    },

    async releaseTierSeats(tierId, quantity) {
      const tier = tiersById.get(tierId);
      if (!tier || quantity <= 0) return false;
      if (tier.sold < quantity) return false;
      tier.sold -= quantity;
      return true;
    },

    async findExpiredPendingBookings(nowIso) {
      const out = [];
      for (const booking of bookingsById.values()) {
        if (booking.status === 'pending' && booking.expiresAt <= nowIso) {
          out.push(clone(booking));
        }
      }
      return out;
    },

    async checkInBookingAtomic({ reference, eventId = null, checkedInAt, staffUserId }) {
      const booking = bookingsByRef.get(reference);
      if (!booking) {
        return { changed: false, booking: null };
      }
      if (eventId !== null && booking.eventId !== eventId) {
        return { changed: false, booking: clone(booking) };
      }
      if (booking.status !== 'paid') {
        return { changed: false, booking: clone(booking) };
      }
      booking.status = 'checked_in';
      booking.checkedInAt = checkedInAt;
      booking.checkedInBy = staffUserId;
      return { changed: true, booking: clone(booking) };
    },

    async createWaitlistEntry({ id, tierId, eventId, userId, quantity, createdAt }) {
      for (const existing of waitlistById.values()) {
        if (
          existing.tierId === tierId &&
          existing.userId === userId &&
          (existing.status === 'waiting' || existing.status === 'offered')
        ) {
          throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on the waitlist for this tier');
        }
      }
      const nextPos = (waitlistSeqByTier.get(tierId) ?? 0) + 1;
      waitlistSeqByTier.set(tierId, nextPos);
      const entry = {
        id,
        tierId,
        eventId,
        userId,
        quantity,
        position: nextPos,
        status: 'waiting',
        offeredAt: null,
        offerExpiresAt: null,
        createdAt,
      };
      waitlistById.set(id, entry);
      return clone(entry);
    },

    async findWaitlistEntryById(id) {
      return clone(waitlistById.get(id));
    },

    async listWaitlistByUser(userId) {
      const list = [];
      for (const entry of waitlistById.values()) {
        if (entry.userId === userId) {
          list.push(clone(entry));
        }
      }
      list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return list;
    },

    async listWaitingEntriesByTier(tierId) {
      const list = [];
      for (const entry of waitlistById.values()) {
        if (entry.tierId === tierId && entry.status === 'waiting') {
          list.push(clone(entry));
        }
      }
      list.sort((a, b) => a.position - b.position);
      return list;
    },

    async offerWaitlistEntryAtomic({ entryId, offeredAt, offerExpiresAt }) {
      const entry = waitlistById.get(entryId);
      if (!entry || entry.status !== 'waiting') {
        return { changed: false, entry: clone(entry) };
      }
      entry.status = 'offered';
      entry.offeredAt = offeredAt;
      entry.offerExpiresAt = offerExpiresAt;
      return { changed: true, entry: clone(entry) };
    },

    async acceptWaitlistOfferAtomic({ entryId, nowIso }) {
      const entry = waitlistById.get(entryId);
      if (!entry || entry.status !== 'offered' || entry.offerExpiresAt <= nowIso) {
        return { changed: false, entry: clone(entry) };
      }
      entry.status = 'accepted';
      return { changed: true, entry: clone(entry) };
    },

    async expireWaitlistOfferAtomic({ entryId, nowIso }) {
      const entry = waitlistById.get(entryId);
      if (!entry || entry.status !== 'offered' || entry.offerExpiresAt > nowIso) {
        return { changed: false, entry: clone(entry) };
      }
      entry.status = 'expired';
      return { changed: true, entry: clone(entry) };
    },

    async findExpiredWaitlistOffers(nowIso) {
      const out = [];
      for (const entry of waitlistById.values()) {
        if (entry.status === 'offered' && entry.offerExpiresAt <= nowIso) {
          out.push(clone(entry));
        }
      }
      return out;
    },

    async assignStaffToEvent({ eventId, staffUserId, assignedAt }) {
      const key = `${eventId}:${staffUserId}`;
      if (!eventStaffByKey.has(key)) {
        eventStaffByKey.set(key, { eventId, staffUserId, assignedAt });
      }
      return clone(eventStaffByKey.get(key));
    },

    async unassignStaffFromEvent({ eventId, staffUserId }) {
      return eventStaffByKey.delete(`${eventId}:${staffUserId}`);
    },

    async isStaffAssignedToEvent({ eventId, staffUserId }) {
      return eventStaffByKey.has(`${eventId}:${staffUserId}`);
    },

    async listAssignedStaffByEvent(eventId) {
      const out = [];
      for (const entry of eventStaffByKey.values()) {
        if (entry.eventId === eventId) {
          const user = usersById.get(entry.staffUserId);
          if (user) {
            out.push({ id: user.id, email: user.email, assignedAt: entry.assignedAt });
          }
        }
      }
      return out;
    },

    async listEventsAssignedToStaff(staffUserId) {
      const out = [];
      for (const entry of eventStaffByKey.values()) {
        if (entry.staffUserId === staffUserId) {
          const event = eventsById.get(entry.eventId);
          if (event) {
            out.push({ ...event, tiers: tiersForEvent(event.id) });
          }
        }
      }
      out.sort((a, b) => (a.startsAt < b.startsAt ? -1 : 1));
      return out;
    },

    close() {},
  };
}
