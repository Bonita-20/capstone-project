import { openDatabase } from '../src/db/connection.js';
import { createApp } from '../src/http/app.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

async function runNaiveDemo() {
  let sold = 0;
  const capacity = 1;

  async function naiveBook() {
    if (sold + 1 > capacity) return 'SOLD_OUT';
    await new Promise((r) => setImmediate(r));
    sold += 1;
    return 'BOOKED';
  }

  const results = await Promise.all(Array.from({ length: 50 }, () => naiveBook()));
  return { successes: results.filter((r) => r === 'BOOKED').length, sold, capacity };
}

async function runFixedSqliteDemo() {
  const db = openDatabase(':memory:');
  const repo = createSqliteRepository(db);
  await repo.createUser({
    id: 'org-1',
    email: 'org@oversell.local',
    passwordHash: 'placeholder',
    role: 'organizer',
    createdAt: new Date().toISOString(),
  });
  await repo.createUser({
    id: 'buyer-1',
    email: 'buyer@oversell.local',
    passwordHash: 'placeholder',
    role: 'attendee',
    createdAt: new Date().toISOString(),
  });

  const { server } = createApp({ repo });
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function postJson(path, body, userId) {
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  }

  const evt = await postJson(
    '/api/events',
    {
      title: 'Last Ticket Concert',
      city: 'Lagos',
      venue: 'Main Arena',
      startsAt: '2026-12-30T20:00:00.000Z',
    },
    'org-1',
  );
  const tierRes = await postJson(
    `/api/events/${evt.data.event.id}/tiers`,
    { name: 'Final Seat', priceCents: 300000, capacity: 1 },
    'org-1',
  );
  await postJson(`/api/events/${evt.data.event.id}/publish`, {}, 'org-1');

  const responses = await Promise.all(
    Array.from({ length: 50 }, () =>
      postJson('/api/bookings', { tierId: tierRes.data.tier.id, quantity: 1 }, 'buyer-1'),
    ),
  );

  const successes = responses.filter((r) => r.status === 201).length;
  const soldOut = responses.filter(
    (r) => r.status === 409 && r.data?.error?.code === 'SOLD_OUT',
  ).length;
  const tierAfter = await repo.findTierById(tierRes.data.tier.id);

  await new Promise((resolve) => server.close(resolve));
  repo.close();
  return { successes, soldOut, sold: tierAfter.sold, capacity: tierAfter.capacity };
}

console.log('=== Last-Ticket Overselling Demo (Build 5) ===\n');
const before = await runNaiveDemo();
console.log(`BEFORE (naive): 50 concurrent requests -> ${before.successes} succeeded, sold = ${before.sold} / ${before.capacity}`);
const after = await runFixedSqliteDemo();
console.log(`AFTER (atomic SQLite): 50 concurrent requests -> ${after.successes} succeeded, ${after.soldOut} SOLD_OUT, sold = ${after.sold} / ${after.capacity}`);
