import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';

const config = loadConfig();
const db = openDatabase(config.dbPath);
const repo = createSqliteRepository(db);
const eventService = createEventService({ repo });

async function seed() {
  let org = await repo.findUserByEmail('organizer@tixbox.local');
  if (!org) {
    org = await repo.createUser({
      id: 'org-seed-1',
      email: 'organizer@tixbox.local',
      passwordHash: 'placeholder-until-build-7',
      role: 'organizer',
      createdAt: new Date().toISOString(),
    });
  }

  const existing = await eventService.listOrganizerEvents(org.id);
  if (existing.length > 0) {
    console.log(`Database already seeded (${existing.length} events).`);
    repo.close();
    return;
  }

  const evt1 = await eventService.createEvent({
    organizerId: org.id,
    title: 'Lagos Tech Summit 2026',
    city: 'Lagos',
    venue: 'Landmark Centre',
    startsAt: '2026-12-20T09:00:00.000Z',
  });
  await eventService.addTier({
    eventId: evt1.id,
    organizerId: org.id,
    name: 'General Admission',
    priceCents: 250000,
    capacity: 100,
  });
  await eventService.publishEvent({ eventId: evt1.id, organizerId: org.id });

  console.log(`Seeded SQLite database at ${config.dbPath}`);
  repo.close();
}

seed().catch((err) => {
  console.error(err);
  repo.close();
  process.exit(1);
});
