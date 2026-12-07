import { normalizeIsoDate } from '../domain/dates.js';
import { DomainError } from '../domain/errors.js';
import { searchEvents } from '../domain/eventSearch.js';
import { newId } from '../domain/ids.js';
import { summarizeEvent } from '../domain/inventory.js';
import { systemClock } from '../lib/clock.js';

function requireNonEmpty(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', `${field} is required`);
  }
  return value.trim();
}

export function createEventService({ repo, clock = systemClock }) {
  async function requireOwnedEvent(eventId, organizerId) {
    const event = await repo.findEventById(eventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', `Event "${eventId}" not found`);
    }
    if (event.organizerId !== organizerId) {
      throw new DomainError('FORBIDDEN', 'You can only modify your own events');
    }
    return event;
  }

  return {
    async createEvent({ organizerId, title, city, venue, startsAt }) {
      const cleanTitle = requireNonEmpty(title, 'title');
      const cleanCity = requireNonEmpty(city, 'city');
      const cleanVenue = requireNonEmpty(venue, 'venue');
      const cleanStartsAt = normalizeIsoDate(startsAt, 'startsAt');

      return repo.createEvent({
        id: newId(),
        organizerId,
        title: cleanTitle,
        city: cleanCity,
        venue: cleanVenue,
        startsAt: cleanStartsAt,
        published: false,
        createdAt: clock.now().toISOString(),
      });
    },

    async updateEvent({ eventId, organizerId, title, city, venue, startsAt }) {
      await requireOwnedEvent(eventId, organizerId);

      const updates = {};
      if (title !== undefined) updates.title = requireNonEmpty(title, 'title');
      if (city !== undefined) updates.city = requireNonEmpty(city, 'city');
      if (venue !== undefined) updates.venue = requireNonEmpty(venue, 'venue');
      if (startsAt !== undefined) updates.startsAt = normalizeIsoDate(startsAt, 'startsAt');

      return repo.updateEvent(eventId, updates);
    },

    async addTier({ eventId, organizerId, name, priceCents, capacity }) {
      await requireOwnedEvent(eventId, organizerId);

      const cleanName = requireNonEmpty(name, 'name');
      if (!Number.isInteger(priceCents) || priceCents < 0) {
        throw new DomainError('VALIDATION', 'priceCents must be a non-negative whole integer');
      }
      if (!Number.isInteger(capacity) || capacity < 1) {
        throw new DomainError('VALIDATION', 'capacity must be a whole integer of at least 1');
      }

      return repo.createTier({
        id: newId(),
        eventId,
        name: cleanName,
        priceCents,
        capacity,
      });
    },

    async publishEvent({ eventId, organizerId }) {
      const event = await requireOwnedEvent(eventId, organizerId);
      if (!event.tiers || event.tiers.length === 0) {
        throw new DomainError('INVALID_STATE', 'Cannot publish an event with no ticket tiers');
      }
      return repo.updateEvent(eventId, { published: true });
    },

    async unpublishEvent({ eventId, organizerId }) {
      await requireOwnedEvent(eventId, organizerId);
      return repo.updateEvent(eventId, { published: false });
    },

    async getEvent({ eventId, requester = null }) {
      const event = await repo.findEventById(eventId);
      if (!event) {
        throw new DomainError('NOT_FOUND', `Event "${eventId}" not found`);
      }
      if (!event.published && (!requester || requester.id !== event.organizerId)) {
        throw new DomainError('NOT_FOUND', `Event "${eventId}" not found`);
      }
      return {
        ...event,
        summary: summarizeEvent(event, event.tiers),
      };
    },

    async searchPublishedEvents({ criteria = {}, sortBy = 'date' } = {}) {
      const published = await repo.listEvents({ publishedOnly: true });
      const summaries = published.map((event) => summarizeEvent(event, event.tiers));
      return searchEvents(summaries, criteria, sortBy);
    },

    async listOrganizerEvents(organizerId) {
      const events = await repo.listEvents({ publishedOnly: false, organizerId });
      return events.map((event) => ({
        ...event,
        summary: summarizeEvent(event, event.tiers),
      }));
    },

    async listEventBookings({ eventId, organizerId }) {
      await requireOwnedEvent(eventId, organizerId);
      const bookings = await repo.listBookingsByEvent(eventId);
      const enriched = [];
      for (const booking of bookings) {
        const [tier, attendee] = await Promise.all([
          repo.findTierById(booking.tierId),
          repo.findUserById(booking.userId),
        ]);
        enriched.push({
          ...booking,
          tierName: tier?.name ?? null,
          attendeeEmail: attendee?.email ?? null,
        });
      }
      return enriched;
    },

    async listEventStaff({ eventId, organizerId }) {
      await requireOwnedEvent(eventId, organizerId);
      return repo.listAssignedStaffByEvent(eventId);
    },

    async assignStaff({ eventId, organizerId, staffEmail }) {
      await requireOwnedEvent(eventId, organizerId);
      const email = requireNonEmpty(staffEmail, 'email').toLowerCase();
      const user = await repo.findUserByEmail(email);
      if (!user) {
        throw new DomainError('NOT_FOUND', `No user found with email "${email}"`);
      }
      if (user.role !== 'staff') {
        throw new DomainError('VALIDATION', `User "${email}" does not have the staff role`);
      }
      await repo.assignStaffToEvent({
        eventId,
        staffUserId: user.id,
        assignedAt: clock.now().toISOString(),
      });
      return { id: user.id, email: user.email };
    },

    async unassignStaff({ eventId, organizerId, staffUserId }) {
      await requireOwnedEvent(eventId, organizerId);
      const removed = await repo.unassignStaffFromEvent({ eventId, staffUserId });
      if (!removed) {
        throw new DomainError('NOT_FOUND', 'Staff member is not assigned to this event');
      }
      return { removed: true };
    },

    async listAssignedEventsForStaff(staffUserId) {
      const events = await repo.listEventsAssignedToStaff(staffUserId);
      return events.map((event) => ({
        ...event,
        summary: summarizeEvent(event, event.tiers),
      }));
    },
  };
}
