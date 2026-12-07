import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, it } from 'node:test';
import { openDatabase } from '../src/db/connection.js';
import { createApp } from '../src/http/app.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

describe('Build 5 (S08): Last-ticket overselling protection', () => {
  it('50 simultaneous booking requests for 1 seat yield strictly 1 success and 49 SOLD_OUT', async () => {
    const db = openDatabase(':memory:');
    const repo = createSqliteRepository(db);
    const { server } = createApp({
      repo,
      authTokenSecret: randomBytes(32).toString('hex'),
      ticketTokenSecret: randomBytes(32).toString('hex'),
    });

    await new Promise((resolve) => server.listen(0, resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    async function post(path, body, token = null) {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      return { status: res.status, data: await res.json() };
    }

    try {
      const org = await post('/api/auth/signup', {
        email: 'org@oversell.test',
        password: 'password123',
        role: 'organizer',
      });
      const evt = await post(
        '/api/events',
        {
          title: 'One Seat Show',
          city: 'Lagos',
          venue: 'Arena',
          startsAt: '2026-12-30T19:00:00.000Z',
        },
        org.data.token,
      );
      const tier = await post(
        `/api/events/${evt.data.event.id}/tiers`,
        { name: 'Final Seat', priceCents: 400000, capacity: 1 },
        org.data.token,
      );
      await post(`/api/events/${evt.data.event.id}/publish`, {}, org.data.token);

      const buyer = await post('/api/auth/signup', {
        email: 'buyer@oversell.test',
        password: 'password123',
        role: 'attendee',
      });

      const responses = await Promise.all(
        Array.from({ length: 50 }, () =>
          post('/api/bookings', { tierId: tier.data.tier.id, quantity: 1 }, buyer.data.token),
        ),
      );

      const successes = responses.filter((r) => r.status === 201);
      const soldOuts = responses.filter(
        (r) => r.status === 409 && r.data?.error?.code === 'SOLD_OUT',
      );

      assert.equal(successes.length, 1);
      assert.equal(soldOuts.length, 49);

      const tierAfter = await repo.findTierById(tier.data.tier.id);
      assert.equal(tierAfter.sold, 1);
      assert.equal(tierAfter.seatsLeft, 0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      repo.close();
    }
  });

  it('SQLite CHECK constraint enforces sold <= capacity even against raw SQL', () => {
    const db = openDatabase(':memory:');
    try {
      db.prepare(
        `INSERT INTO users (id, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)`,
      ).run('u1', 'u1@test.com', 'hash', 'organizer', '2026-12-01T00:00:00Z');
      db.prepare(
        `INSERT INTO events (id, organizer_id, title, city, venue, starts_at, published, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
      ).run('e1', 'u1', 'Evt', 'Lagos', 'Hall', '2026-12-20T00:00:00Z', '2026-12-01T00:00:00Z');
      db.prepare(
        `INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold) VALUES (?, ?, ?, ?, ?, ?)`,
      ).run('t1', 'e1', 'VIP', 1000, 1, 1);

      assert.throws(() => {
        db.prepare('UPDATE ticket_tiers SET sold = sold + 1 WHERE id = ?').run('t1');
      }, /CHECK constraint failed/);
    } finally {
      db.close();
    }
  });
});
