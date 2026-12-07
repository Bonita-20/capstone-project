import { DomainError } from '../domain/errors.js';

function mapUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role,
    createdAt: row.created_at,
  };
}

function mapTier(row) {
  if (!row) return null;
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    priceCents: row.price_cents,
    capacity: row.capacity,
    sold: row.sold,
    seatsLeft: row.capacity - row.sold,
  };
}

function mapEvent(row, tiers = []) {
  if (!row) return null;
  return {
    id: row.id,
    organizerId: row.organizer_id,
    title: row.title,
    city: row.city,
    venue: row.venue,
    startsAt: row.starts_at,
    published: row.published === 1,
    createdAt: row.created_at,
    tiers,
  };
}

function mapBooking(row) {
  if (!row) return null;
  return {
    id: row.id,
    reference: row.reference,
    eventId: row.event_id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    unitPriceCents: row.unit_price_cents,
    totalCents: row.total_cents,
    status: row.status,
    expiresAt: row.expires_at,
    paidAt: row.paid_at,
    cancelledAt: row.cancelled_at,
    refundedAt: row.refunded_at,
    refundCents: row.refund_cents,
    paymentId: row.payment_id,
    checkedInAt: row.checked_in_at,
    checkedInBy: row.checked_in_by,
    createdAt: row.created_at,
  };
}

function mapWaitlist(row) {
  if (!row) return null;
  return {
    id: row.id,
    tierId: row.tier_id,
    eventId: row.event_id,
    userId: row.user_id,
    quantity: row.quantity,
    position: row.position,
    status: row.status,
    offeredAt: row.offered_at,
    offerExpiresAt: row.offer_expires_at,
    createdAt: row.created_at,
  };
}

export function createSqliteRepository(db) {
  const stmts = {
    insertUser: db.prepare(
      'INSERT INTO users (id, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
    ),
    findUserByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    findUserById: db.prepare('SELECT * FROM users WHERE id = ?'),

    insertEvent: db.prepare(
      'INSERT INTO events (id, organizer_id, title, city, venue, starts_at, published, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    findEventById: db.prepare('SELECT * FROM events WHERE id = ?'),
    updateEvent: db.prepare(
      'UPDATE events SET title = ?, city = ?, venue = ?, starts_at = ?, published = ? WHERE id = ?',
    ),
    listAllEvents: db.prepare('SELECT * FROM events ORDER BY starts_at ASC'),
    listPublishedEvents: db.prepare('SELECT * FROM events WHERE published = 1 ORDER BY starts_at ASC'),
    listEventsByOrganizer: db.prepare(
      'SELECT * FROM events WHERE organizer_id = ? ORDER BY created_at DESC',
    ),
    listPublishedEventsByOrganizer: db.prepare(
      'SELECT * FROM events WHERE published = 1 AND organizer_id = ? ORDER BY starts_at ASC',
    ),

    insertTier: db.prepare(
      'INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold) VALUES (?, ?, ?, ?, ?, 0)',
    ),
    findTierById: db.prepare('SELECT * FROM ticket_tiers WHERE id = ?'),
    listTiersByEvent: db.prepare(
      'SELECT * FROM ticket_tiers WHERE event_id = ? ORDER BY price_cents ASC, name ASC',
    ),
    reserveSeatsAtomic: db.prepare(
      'UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity',
    ),
    releaseSeats: db.prepare(
      'UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold >= ?',
    ),

    insertBooking: db.prepare(
      `INSERT INTO bookings (
        id, reference, event_id, tier_id, user_id, quantity,
        unit_price_cents, total_cents, status, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    findBookingByRef: db.prepare('SELECT * FROM bookings WHERE reference = ?'),
    findBookingById: db.prepare('SELECT * FROM bookings WHERE id = ?'),
    listBookingsByUser: db.prepare(
      'SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC',
    ),
    listBookingsByEvent: db.prepare(
      'SELECT * FROM bookings WHERE event_id = ? ORDER BY created_at DESC',
    ),
    markBookingPaidAtomic: db.prepare(
      `UPDATE bookings
       SET status = 'paid', paid_at = ?, payment_id = ?
       WHERE reference = ? AND status = 'pending'`,
    ),
    markBookingCancelledAtomic: db.prepare(
      `UPDATE bookings
       SET status = ?, cancelled_at = ?, refund_cents = ?
       WHERE reference = ? AND status = ?`,
    ),
    markBookingRefundedAtomic: db.prepare(
      `UPDATE bookings
       SET status = ?, refunded_at = ?, refund_cents = ?
       WHERE reference = ? AND status = ?`,
    ),
    findExpiredPendingBookings: db.prepare(
      `SELECT * FROM bookings WHERE status = 'pending' AND expires_at <= ?`,
    ),
    checkInAnyEventAtomic: db.prepare(
      `UPDATE bookings
       SET status = 'checked_in', checked_in_at = ?, checked_in_by = ?
       WHERE reference = ? AND status = 'paid'`,
    ),
    checkInForEventAtomic: db.prepare(
      `UPDATE bookings
       SET status = 'checked_in', checked_in_at = ?, checked_in_by = ?
       WHERE reference = ? AND event_id = ? AND status = 'paid'`,
    ),

    nextWaitlistPos: db.prepare(
      'SELECT COALESCE(MAX(position), 0) + 1 AS next_pos FROM waitlist_entries WHERE tier_id = ?',
    ),
    insertWaitlist: db.prepare(
      `INSERT INTO waitlist_entries (
        id, tier_id, event_id, user_id, quantity, position, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'waiting', ?)`,
    ),
    findWaitlistById: db.prepare('SELECT * FROM waitlist_entries WHERE id = ?'),
    listWaitlistByUser: db.prepare(
      'SELECT * FROM waitlist_entries WHERE user_id = ? ORDER BY created_at DESC',
    ),
    listWaitingByTier: db.prepare(
      `SELECT * FROM waitlist_entries
       WHERE tier_id = ? AND status = 'waiting'
       ORDER BY position ASC`,
    ),
    offerWaitlistAtomic: db.prepare(
      `UPDATE waitlist_entries
       SET status = 'offered', offered_at = ?, offer_expires_at = ?
       WHERE id = ? AND status = 'waiting'`,
    ),
    acceptWaitlistOfferAtomic: db.prepare(
      `UPDATE waitlist_entries
       SET status = 'accepted'
       WHERE id = ? AND status = 'offered' AND offer_expires_at > ?`,
    ),
    expireWaitlistOfferAtomic: db.prepare(
      `UPDATE waitlist_entries
       SET status = 'expired'
       WHERE id = ? AND status = 'offered' AND offer_expires_at <= ?`,
    ),
    findExpiredWaitlistOffers: db.prepare(
      `SELECT * FROM waitlist_entries WHERE status = 'offered' AND offer_expires_at <= ?`,
    ),
    insertEventStaff: db.prepare(
      `INSERT OR IGNORE INTO event_staff (event_id, staff_user_id, assigned_at) VALUES (?, ?, ?)`,
    ),
    deleteEventStaff: db.prepare(
      `DELETE FROM event_staff WHERE event_id = ? AND staff_user_id = ?`,
    ),
    findEventStaff: db.prepare(
      `SELECT * FROM event_staff WHERE event_id = ? AND staff_user_id = ?`,
    ),
    listStaffByEvent: db.prepare(
      `SELECT u.id, u.email, es.assigned_at
       FROM event_staff es
       JOIN users u ON u.id = es.staff_user_id
       WHERE es.event_id = ?
       ORDER BY es.assigned_at ASC`,
    ),
    listEventsByStaff: db.prepare(
      `SELECT e.*
       FROM event_staff es
       JOIN events e ON e.id = es.event_id
       WHERE es.staff_user_id = ?
       ORDER BY e.starts_at ASC`,
    ),
  };

  function inTransaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error when transaction already aborted
      }
      throw err;
    }
  }

  return {
    async createUser({ id, email, passwordHash, role, createdAt }) {
      const normalized = email.toLowerCase();
      try {
        stmts.insertUser.run(id, normalized, passwordHash, role, createdAt);
      } catch (err) {
        if (String(err.message).includes('UNIQUE constraint failed: users.email')) {
          throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
        }
        throw err;
      }
      return mapUser(stmts.findUserById.get(id));
    },

    async findUserByEmail(email) {
      return mapUser(stmts.findUserByEmail.get(String(email).toLowerCase()));
    },

    async findUserById(id) {
      return mapUser(stmts.findUserById.get(id));
    },

    async createEvent({ id, organizerId, title, city, venue, startsAt, published = false, createdAt }) {
      stmts.insertEvent.run(
        id,
        organizerId,
        title,
        city,
        venue,
        startsAt,
        published ? 1 : 0,
        createdAt,
      );
      return mapEvent(stmts.findEventById.get(id), []);
    },

    async findEventById(id) {
      const row = stmts.findEventById.get(id);
      if (!row) return null;
      const tiers = stmts.listTiersByEvent.all(id).map(mapTier);
      return mapEvent(row, tiers);
    },

    async updateEvent(id, fields) {
      const current = stmts.findEventById.get(id);
      if (!current) return null;
      stmts.updateEvent.run(
        fields.title ?? current.title,
        fields.city ?? current.city,
        fields.venue ?? current.venue,
        fields.startsAt ?? current.starts_at,
        fields.published !== undefined ? (fields.published ? 1 : 0) : current.published,
        id,
      );
      const updated = stmts.findEventById.get(id);
      const tiers = stmts.listTiersByEvent.all(id).map(mapTier);
      return mapEvent(updated, tiers);
    },

    async listEvents({ publishedOnly = false, organizerId = null } = {}) {
      let rows;
      if (organizerId !== null && publishedOnly) {
        rows = stmts.listPublishedEventsByOrganizer.all(organizerId);
      } else if (organizerId !== null) {
        rows = stmts.listEventsByOrganizer.all(organizerId);
      } else if (publishedOnly) {
        rows = stmts.listPublishedEvents.all();
      } else {
        rows = stmts.listAllEvents.all();
      }
      return rows.map((row) => mapEvent(row, stmts.listTiersByEvent.all(row.id).map(mapTier)));
    },

    async createTier({ id, eventId, name, priceCents, capacity }) {
      if (!stmts.findEventById.get(eventId)) {
        throw new DomainError('NOT_FOUND', `Event "${eventId}" not found`);
      }
      try {
        stmts.insertTier.run(id, eventId, name, priceCents, capacity);
      } catch (err) {
        if (String(err.message).includes('UNIQUE constraint failed: ticket_tiers')) {
          throw new DomainError('VALIDATION', `Tier "${name}" already exists for this event`);
        }
        throw err;
      }
      return mapTier(stmts.findTierById.get(id));
    },

    async findTierById(id) {
      return mapTier(stmts.findTierById.get(id));
    },

    async listTiersByEvent(eventId) {
      return stmts.listTiersByEvent.all(eventId).map(mapTier);
    },

    async createBookingAtomic(bookingInput) {
      return inTransaction(() => {
        const tierRow = stmts.findTierById.get(bookingInput.tierId);
        if (!tierRow) {
          throw new DomainError('NOT_FOUND', `Ticket tier "${bookingInput.tierId}" not found`);
        }
        // Single atomic seat reservation guarded by SQLite CHECK + WHERE condition
        const res = stmts.reserveSeatsAtomic.run(
          bookingInput.quantity,
          bookingInput.tierId,
          bookingInput.quantity,
        );
        if (res.changes === 0) {
          const left = tierRow.capacity - tierRow.sold;
          throw new DomainError(
            'SOLD_OUT',
            `Only ${left} seat(s) left in tier "${tierRow.name}"`,
          );
        }
        stmts.insertBooking.run(
          bookingInput.id,
          bookingInput.reference,
          bookingInput.eventId,
          bookingInput.tierId,
          bookingInput.userId,
          bookingInput.quantity,
          bookingInput.unitPriceCents,
          bookingInput.totalCents,
          bookingInput.status,
          bookingInput.expiresAt,
          bookingInput.createdAt,
        );
        return mapBooking(stmts.findBookingById.get(bookingInput.id));
      });
    },

    async createBookingFromHeldSeats(bookingInput) {
      stmts.insertBooking.run(
        bookingInput.id,
        bookingInput.reference,
        bookingInput.eventId,
        bookingInput.tierId,
        bookingInput.userId,
        bookingInput.quantity,
        bookingInput.unitPriceCents,
        bookingInput.totalCents,
        bookingInput.status,
        bookingInput.expiresAt,
        bookingInput.createdAt,
      );
      return mapBooking(stmts.findBookingById.get(bookingInput.id));
    },

    async findBookingByReference(reference) {
      return mapBooking(stmts.findBookingByRef.get(reference));
    },

    async findBookingById(id) {
      return mapBooking(stmts.findBookingById.get(id));
    },

    async listBookingsByUser(userId) {
      return stmts.listBookingsByUser.all(userId).map(mapBooking);
    },

    async listBookingsByEvent(eventId) {
      return stmts.listBookingsByEvent.all(eventId).map(mapBooking);
    },

    async markBookingPaidAtomic({ reference, paidAt, paymentId }) {
      const res = stmts.markBookingPaidAtomic.run(paidAt, paymentId, reference);
      const booking = mapBooking(stmts.findBookingByRef.get(reference));
      return { changed: res.changes === 1, booking };
    },

    async transitionBookingCancelledOrRefundedAtomic({
      reference,
      expectedStatus,
      newStatus,
      timestamp,
      refundCents = 0,
    }) {
      const res =
        newStatus === 'refunded'
          ? stmts.markBookingRefundedAtomic.run(
              newStatus,
              timestamp,
              refundCents,
              reference,
              expectedStatus,
            )
          : stmts.markBookingCancelledAtomic.run(
              newStatus,
              timestamp,
              refundCents,
              reference,
              expectedStatus,
            );
      const booking = mapBooking(stmts.findBookingByRef.get(reference));
      return { changed: res.changes === 1, booking };
    },

    async releaseTierSeats(tierId, quantity) {
      if (quantity <= 0) return false;
      const res = stmts.releaseSeats.run(quantity, tierId, quantity);
      return res.changes === 1;
    },

    async findExpiredPendingBookings(nowIso) {
      return stmts.findExpiredPendingBookings.all(nowIso).map(mapBooking);
    },

    async checkInBookingAtomic({ reference, eventId = null, checkedInAt, staffUserId }) {
      const res =
        eventId !== null
          ? stmts.checkInForEventAtomic.run(checkedInAt, staffUserId, reference, eventId)
          : stmts.checkInAnyEventAtomic.run(checkedInAt, staffUserId, reference);
      const booking = mapBooking(stmts.findBookingByRef.get(reference));
      return { changed: res.changes === 1, booking };
    },

    async createWaitlistEntry({ id, tierId, eventId, userId, quantity, createdAt }) {
      return inTransaction(() => {
        const row = stmts.nextWaitlistPos.get(tierId);
        const position = row.next_pos;
        try {
          stmts.insertWaitlist.run(id, tierId, eventId, userId, quantity, position, createdAt);
        } catch (err) {
          if (String(err.message).includes('UNIQUE constraint failed: waitlist_entries')) {
            throw new DomainError(
              'ALREADY_ON_WAITLIST',
              'You are already on the waitlist for this tier',
            );
          }
          throw err;
        }
        return mapWaitlist(stmts.findWaitlistById.get(id));
      });
    },

    async findWaitlistEntryById(id) {
      return mapWaitlist(stmts.findWaitlistById.get(id));
    },

    async listWaitlistByUser(userId) {
      return stmts.listWaitlistByUser.all(userId).map(mapWaitlist);
    },

    async listWaitingEntriesByTier(tierId) {
      return stmts.listWaitingByTier.all(tierId).map(mapWaitlist);
    },

    async offerWaitlistEntryAtomic({ entryId, offeredAt, offerExpiresAt }) {
      const res = stmts.offerWaitlistAtomic.run(offeredAt, offerExpiresAt, entryId);
      const entry = mapWaitlist(stmts.findWaitlistById.get(entryId));
      return { changed: res.changes === 1, entry };
    },

    async acceptWaitlistOfferAtomic({ entryId, nowIso }) {
      const res = stmts.acceptWaitlistOfferAtomic.run(entryId, nowIso);
      const entry = mapWaitlist(stmts.findWaitlistById.get(entryId));
      return { changed: res.changes === 1, entry };
    },

    async expireWaitlistOfferAtomic({ entryId, nowIso }) {
      const res = stmts.expireWaitlistOfferAtomic.run(entryId, nowIso);
      const entry = mapWaitlist(stmts.findWaitlistById.get(entryId));
      return { changed: res.changes === 1, entry };
    },

    async findExpiredWaitlistOffers(nowIso) {
      return stmts.findExpiredWaitlistOffers.all(nowIso).map(mapWaitlist);
    },

    async assignStaffToEvent({ eventId, staffUserId, assignedAt }) {
      stmts.insertEventStaff.run(eventId, staffUserId, assignedAt);
      const row = stmts.findEventStaff.get(eventId, staffUserId);
      return {
        eventId: row.event_id,
        staffUserId: row.staff_user_id,
        assignedAt: row.assigned_at,
      };
    },

    async unassignStaffFromEvent({ eventId, staffUserId }) {
      const res = stmts.deleteEventStaff.run(eventId, staffUserId);
      return res.changes > 0;
    },

    async isStaffAssignedToEvent({ eventId, staffUserId }) {
      return Boolean(stmts.findEventStaff.get(eventId, staffUserId));
    },

    async listAssignedStaffByEvent(eventId) {
      return stmts.listStaffByEvent.all(eventId).map((row) => ({
        id: row.id,
        email: row.email,
        assignedAt: row.assigned_at,
      }));
    },

    async listEventsAssignedToStaff(staffUserId) {
      const rows = stmts.listEventsByStaff.all(staffUserId);
      return rows.map((row) => mapEvent(row, stmts.listTiersByEvent.all(row.id).map(mapTier)));
    },

    close() {
      db.close();
    },
  };
}
