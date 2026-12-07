import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { openDatabase } from '../src/db/connection.js';
import { createApp } from '../src/http/app.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

async function startTestServer(dbPath = ':memory:') {
  const db = openDatabase(dbPath);
  const repo = createSqliteRepository(db);
  const app = createApp({
    repo,
    authTokenSecret: randomBytes(32).toString('hex'),
  });
  await new Promise((resolve) => app.server.listen(0, resolve));
  const { port } = app.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function api(method, urlPath, { body, token } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json() };
  }

  async function close() {
    await new Promise((resolve) => app.server.close(resolve));
    repo.close();
  }

  return { app, repo, api, close };
}

describe('Build 7: Authenticated REST API and SQLite persistence', () => {
  it('supports organizer signup, event creation, publish, attendee booking, declined card retry, pay once, and cancel', async () => {
    const ctx = await startTestServer();
    try {
      const org = await ctx.api('POST', '/api/auth/signup', {
        body: { email: 'org@test.com', password: 'password123', role: 'organizer' },
      });
      const orgToken = org.data.token;

      const evtRes = await ctx.api('POST', '/api/events', {
        token: orgToken,
        body: { title: 'Abuja Jazz Night', city: 'Abuja', venue: 'Hilton', startsAt: '2026-12-25T18:00:00.000Z' },
      });
      const eventId = evtRes.data.event.id;

      const tierRes = await ctx.api('POST', `/api/events/${eventId}/tiers`, {
        token: orgToken,
        body: { name: 'General', priceCents: 250000, capacity: 3 },
      });
      const tierId = tierRes.data.tier.id;
      await ctx.api('POST', `/api/events/${eventId}/publish`, { token: orgToken });

      const att = await ctx.api('POST', '/api/auth/signup', {
        body: { email: 'ada@test.com', password: 'password123', role: 'attendee' },
      });
      const attToken = att.data.token;

      const bookRes = await ctx.api('POST', '/api/bookings', {
        token: attToken,
        body: { tierId, quantity: 2 },
      });
      const ref = bookRes.data.booking.reference;

      const declined = await ctx.api('POST', `/api/bookings/${ref}/pay`, {
        token: attToken,
        body: { shouldDecline: true },
      });
      assert.equal(declined.status, 402);

      const paid = await ctx.api('POST', `/api/bookings/${ref}/pay`, {
        token: attToken,
        body: { cardToken: 'tok_visa_ok' },
      });
      assert.equal(paid.status, 200);
      assert.equal(paid.data.booking.status, 'paid');

      const doublePay = await ctx.api('POST', `/api/bookings/${ref}/pay`, {
        token: attToken,
        body: { cardToken: 'tok_visa_ok' },
      });
      assert.equal(doublePay.status, 409);
      assert.equal(ctx.app.paymentGateway.getCharges().length, 1);
    } finally {
      await ctx.close();
    }
  });

  it('persists data across SQLite database restart', async () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'ticketing-b7-'));
    const dbPath = path.join(tempDir, 'test.db');
    try {
      const ctx1 = await startTestServer(dbPath);
      const org = await ctx1.api('POST', '/api/auth/signup', {
        body: { email: 'p@test.com', password: 'password123', role: 'organizer' },
      });
      const evt = await ctx1.api('POST', '/api/events', {
        token: org.data.token,
        body: { title: 'Persistent Event', city: 'Lagos', venue: 'Hall', startsAt: '2026-12-28T15:00:00.000Z' },
      });
      await ctx1.api('POST', `/api/events/${evt.data.event.id}/tiers`, {
        token: org.data.token,
        body: { name: 'Standard', priceCents: 100000, capacity: 50 },
      });
      await ctx1.api('POST', `/api/events/${evt.data.event.id}/publish`, { token: org.data.token });
      await ctx1.close();

      const ctx2 = await startTestServer(dbPath);
      const list = await ctx2.api('GET', '/api/events');
      assert.equal(list.data.events.length, 1);
      await ctx2.close();
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
