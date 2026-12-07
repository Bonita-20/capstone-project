import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { openDatabase } from '../src/db/connection.js';
import { createApp } from '../src/http/app.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

describe('Build 5 (S08): SQLite persistence and last-ticket overselling fix', () => {
  it('50 simultaneous booking requests for 1 seat yield strictly 1 success and 49 SOLD_OUT', async () => {
    const db = openDatabase(':memory:');
    const repo = createSqliteRepository(db);
    await repo.createUser({
      id: 'org-1',
      email: 'org@oversell.test',
      passwordHash: 'placeholder',
      role: 'organizer',
      createdAt: new Date().toISOString(),
    });
    await repo.createUser({
      id: 'buyer-1',
      email: 'buyer@oversell.test',
      passwordHash: 'placeholder',
      role: 'attendee',
      createdAt: new Date().toISOString(),
    });

    const { server } = createApp({ repo });
    await new Promise((resolve) => server.listen(0, resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    async function post(urlPath, body, userId) {
      const res = await fetch(`${base}${urlPath}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify(body),
      });
      return { status: res.status, data: await res.json() };
    }

    try {
      const evt = await post(
        '/api/events',
        { title: 'One Seat Show', city: 'Lagos', venue: 'Arena', startsAt: '2026-12-30T19:00:00.000Z' },
        'org-1',
      );
      const tier = await post(
        `/api/events/${evt.data.event.id}/tiers`,
        { name: 'Final Seat', priceCents: 400000, capacity: 1 },
        'org-1',
      );
      await post(`/api/events/${evt.data.event.id}/publish`, {}, 'org-1');

      const responses = await Promise.all(
        Array.from({ length: 50 }, () =>
          post('/api/bookings', { tierId: tier.data.tier.id, quantity: 1 }, 'buyer-1'),
        ),
      );

      assert.equal(responses.filter((r) => r.status === 201).length, 1);
      assert.equal(
        responses.filter((r) => r.status === 409 && r.data?.error?.code === 'SOLD_OUT').length,
        49,
      );
      const tierAfter = await repo.findTierById(tier.data.tier.id);
      assert.equal(tierAfter.sold, 1);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      repo.close();
    }
  });

  it('persists data across SQLite database restart', async () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'ticketing-b5-'));
    const dbPath = path.join(tempDir, 'test.db');

    try {
      const db1 = openDatabase(dbPath);
      const repo1 = createSqliteRepository(db1);
      await repo1.createUser({
        id: 'org-1',
        email: 'org@persist.test',
        passwordHash: 'placeholder',
        role: 'organizer',
        createdAt: new Date().toISOString(),
      });
      const app1 = createApp({ repo: repo1 });
      const evt = await app1.services.eventService.createEvent({
        organizerId: 'org-1',
        title: 'Persistent Event',
        city: 'Lagos',
        venue: 'Hall',
        startsAt: '2026-12-28T15:00:00.000Z',
      });
      await app1.services.eventService.addTier({
        eventId: evt.id,
        organizerId: 'org-1',
        name: 'General',
        priceCents: 100000,
        capacity: 10,
      });
      await app1.services.eventService.publishEvent({ eventId: evt.id, organizerId: 'org-1' });
      repo1.close();

      const db2 = openDatabase(dbPath);
      const repo2 = createSqliteRepository(db2);
      const app2 = createApp({ repo: repo2 });
      const listed = await app2.services.eventService.searchPublishedEvents();
      assert.equal(listed.length, 1);
      assert.equal(listed[0].title, 'Persistent Event');
      repo2.close();
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
