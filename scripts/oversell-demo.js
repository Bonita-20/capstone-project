import { randomBytes } from 'node:crypto';
import { openDatabase } from '../src/db/connection.js';
import { createApp } from '../src/http/app.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

// 1. Demonstrate WHY naive read-then-write oversells under concurrency
async function runNaiveDemo() {
  let sold = 0;
  const capacity = 1;

  async function naiveBook() {
    if (sold + 1 > capacity) {
      return 'SOLD_OUT';
    }
    // Simulated async I/O gap between check and write
    await new Promise((r) => setImmediate(r));
    sold += 1;
    return 'BOOKED';
  }

  const results = await Promise.all(Array.from({ length: 50 }, () => naiveBook()));
  const successes = results.filter((r) => r === 'BOOKED').length;
  return { successes, sold, capacity };
}

// 2. Run 50 simultaneous HTTP booking requests against the real SQLite atomic fix
async function runFixedSqliteDemo() {
  const db = openDatabase(':memory:');
  const repo = createSqliteRepository(db);
  const authSecret = randomBytes(32).toString('hex');
  const ticketSecret = randomBytes(32).toString('hex');

  const { server } = createApp({
    repo,
    authTokenSecret: authSecret,
    ticketTokenSecret: ticketSecret,
    loginRateLimit: { windowMs: 60_000, maxRequests: 1000 },
  });

  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function postJson(path, body, token = null) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  }

  const orgSignup = await postJson('/api/auth/signup', {
    email: 'org-oversell@example.com',
    password: 'password123',
    role: 'organizer',
  });
  const orgToken = orgSignup.data.token;

  const evt = await postJson(
    '/api/events',
    {
      title: 'Last Ticket Concert',
      city: 'Lagos',
      venue: 'Main Arena',
      startsAt: '2026-12-30T20:00:00.000Z',
    },
    orgToken,
  );
  const tierRes = await postJson(
    `/api/events/${evt.data.event.id}/tiers`,
    { name: 'Final Seat', priceCents: 300000, capacity: 1 },
    orgToken,
  );
  await postJson(`/api/events/${evt.data.event.id}/publish`, {}, orgToken);

  const buyerSignup = await postJson('/api/auth/signup', {
    email: 'buyer-oversell@example.com',
    password: 'password123',
    role: 'attendee',
  });
  const buyerToken = buyerSignup.data.token;

  // Fire 50 simultaneous booking requests at the exact same moment
  const attempts = Array.from({ length: 50 }, () =>
    postJson('/api/bookings', { tierId: tierRes.data.tier.id, quantity: 1 }, buyerToken),
  );
  const responses = await Promise.all(attempts);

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
console.log('BEFORE (naive read-then-write without atomic DB guard):');
console.log(`  50 concurrent requests -> ${before.successes} succeeded, sold = ${before.sold} / ${before.capacity} (OVERSELLING!)`);

const after = await runFixedSqliteDemo();
console.log('\nAFTER (atomic SQLite UPDATE ... WHERE id = ? AND sold + ? <= capacity):');
console.log(
  `  50 concurrent requests -> ${after.successes} succeeded, ${after.soldOut} got SOLD_OUT, sold = ${after.sold} / ${after.capacity}`,
);
