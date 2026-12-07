import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/connection.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createAuthService } from '../src/services/authService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';
import { createSeatService } from '../src/services/seatService.js';

const config = loadConfig();
const db = openDatabase(config.dbPath);
const repo = createSqliteRepository(db);

const authService = createAuthService({
  repo,
  tokenSecret: config.authTokenSecret,
});
const eventService = createEventService({ repo });
const seatService = createSeatService({ repo });
const bookingService = createBookingService({
  repo,
  paymentGateway: createMockPaymentGateway(),
  seatService,
  ticketTokenSecret: config.ticketTokenSecret,
});

async function ensureUser(email, password, role) {
  const existing = await repo.findUserByEmail(email);
  if (existing) {
    return existing;
  }
  const { user } = await authService.signup({ email, password, role });
  return user;
}

async function seed() {
  const organizer = await ensureUser('organizer@tixbox.local', 'password123', 'organizer');
  const attendee = await ensureUser('attendee@tixbox.local', 'password123', 'attendee');
  const staff = await ensureUser('staff@tixbox.local', 'password123', 'staff');

  const existingEvents = await eventService.listOrganizerEvents(organizer.id);
  if (existingEvents.length > 0) {
    // Ensure staff is assigned to the first two seeded events on re-runs
    for (const evt of existingEvents.slice(0, 2)) {
      await eventService.assignStaff({
        eventId: evt.id,
        organizerId: organizer.id,
        staffEmail: staff.email,
      });
    }
    console.log(`Database already seeded (${existingEvents.length} events found). Staff assignments verified.`);
    repo.close();
    return;
  }

  const evt1 = await eventService.createEvent({
    organizerId: organizer.id,
    title: 'Lagos Tech Summit 2026',
    city: 'Lagos',
    venue: 'Landmark Centre, Victoria Island',
    startsAt: '2026-12-20T09:00:00.000Z',
  });
  await eventService.addTier({
    eventId: evt1.id,
    organizerId: organizer.id,
    name: 'General Admission',
    priceCents: 250000,
    capacity: 120,
  });
  const vipTier = await eventService.addTier({
    eventId: evt1.id,
    organizerId: organizer.id,
    name: 'VIP Front Row',
    priceCents: 750000,
    capacity: 2,
  });
  await eventService.publishEvent({ eventId: evt1.id, organizerId: organizer.id });

  // Sell out VIP Front Row so users can test Join Waitlist immediately
  const vipBooking = await bookingService.createBooking({
    userId: attendee.id,
    tierId: vipTier.id,
    quantity: 2,
  });
  await bookingService.payBooking({
    reference: vipBooking.reference,
    userId: attendee.id,
  });

  const evt2 = await eventService.createEvent({
    organizerId: organizer.id,
    title: 'Abuja Jazz Night',
    city: 'Abuja',
    venue: 'Transcorp Hilton Gardens',
    startsAt: '2026-12-22T18:30:00.000Z',
  });
  await eventService.addTier({
    eventId: evt2.id,
    organizerId: organizer.id,
    name: 'Standard',
    priceCents: 150000,
    capacity: 80,
  });
  await eventService.addTier({
    eventId: evt2.id,
    organizerId: organizer.id,
    name: 'Table for Two',
    priceCents: 450000,
    capacity: 15,
  });
  await eventService.publishEvent({ eventId: evt2.id, organizerId: organizer.id });

  const evt3 = await eventService.createEvent({
    organizerId: organizer.id,
    title: 'Port Harcourt Design Workshop',
    city: 'Port Harcourt',
    venue: 'Civic Innovation Hub',
    startsAt: '2026-12-28T10:00:00.000Z',
  });
  await eventService.addTier({
    eventId: evt3.id,
    organizerId: organizer.id,
    name: 'Workshop Pass',
    priceCents: 100000,
    capacity: 40,
  });
  await eventService.publishEvent({ eventId: evt3.id, organizerId: organizer.id });

  // Assign door staff to Lagos Tech Summit and Abuja Jazz Night (leaving Port Harcourt unassigned to demo assignment checks)
  await eventService.assignStaff({
    eventId: evt1.id,
    organizerId: organizer.id,
    staffEmail: staff.email,
  });
  await eventService.assignStaff({
    eventId: evt2.id,
    organizerId: organizer.id,
    staffEmail: staff.email,
  });

  console.log(`Seeded SQLite database at ${config.dbPath}`);
  console.log('Demo accounts (all use password "password123"):');
  console.log('  Organizer: organizer@tixbox.local');
  console.log('  Attendee : attendee@tixbox.local (owns 1 paid VIP booking)');
  console.log('  Staff    : staff@tixbox.local (assigned to Lagos Tech Summit & Abuja Jazz Night)');
  repo.close();
}

seed().catch((err) => {
  console.error(err);
  repo.close();
  process.exit(1);
});
