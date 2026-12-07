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
    ticketTokenSecret: randomBytes(32).toString('hex'),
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

describe('Build 4 & 5: End-to-end REST API and SQLite persistence', () => {
  it('supports create event, add tier, publish, search, book, declined card retry, pay once, and cancel', async () => {
    const ctx = await startTestServer();
    try {
      const org = await ctx.api('POST', '/api/auth/signup', {
        body: { email: 'org@test.com', password: 'password123', role: 'organizer' },
      });
      assert.equal(org.status, 201);
      const orgToken = org.data.token;

      // S02: Create draft event
      const evtRes = await ctx.api('POST', '/api/events', {
        token: orgToken,
        body: {
          title: 'Abuja Jazz Night',
          city: 'Abuja',
          venue: 'Hilton Gardens',
          startsAt: '2026-12-25T18:00:00.000Z',
        },
      });
      assert.equal(evtRes.status, 201);
      const eventId = evtRes.data.event.id;

      // Draft is hidden from public list
      const listBefore = await ctx.api('GET', '/api/events');
      assert.equal(listBefore.data.events.length, 0);

      // S04: Publish without tiers -> INVALID_STATE
      const badPub = await ctx.api('POST', `/api/events/${eventId}/publish`, { token: orgToken });
      assert.equal(badPub.status, 409);
      assert.equal(badPub.data.error.code, 'INVALID_STATE');

      // S03: Add tier
      const tierRes = await ctx.api('POST', `/api/events/${eventId}/tiers`, {
        token: orgToken,
        body: { name: 'General', priceCents: 250000, capacity: 3 },
      });
      assert.equal(tierRes.status, 201);
      const tierId = tierRes.data.tier.id;

      // S04: Publish event
      const pubRes = await ctx.api('POST', `/api/events/${eventId}/publish`, { token: orgToken });
      assert.equal(pubRes.status, 200);
      assert.equal(pubRes.data.event.published, true);

      // S05: Search published events
      const searchRes = await ctx.api('GET', '/api/events?q=JAZZ&city=abuja&maxPriceCents=300000&sortBy=price');
      assert.equal(searchRes.status, 200);
      assert.equal(searchRes.data.events.length, 1);
      assert.equal(searchRes.data.events[0].id, eventId);

      // Sign up attendee
      const att = await ctx.api('POST', '/api/auth/signup', {
        body: { email: 'ada@test.com', password: 'password123', role: 'attendee' },
      });
      const attToken = att.data.token;

      // S06: Book 2 of 3 seats
      const bookRes = await ctx.api('POST', '/api/bookings', {
        token: attToken,
        body: { tierId, quantity: 2 },
      });
      assert.equal(bookRes.status, 201);
      assert.equal(bookRes.data.booking.status, 'pending');
      assert.equal(bookRes.data.booking.totalCents, 500000);
      const ref = bookRes.data.booking.reference;

      // S06: Booking 2 more fails with SOLD_OUT (only 1 seat left)
      const soldOutRes = await ctx.api('POST', '/api/bookings', {
        token: attToken,
        body: { tierId, quantity: 2 },
      });
      assert.equal(soldOutRes.status, 409);
      assert.equal(soldOutRes.data.error.code, 'SOLD_OUT');

      // S07: Declined mock card leaves booking pending so attendee can retry
      const declinedRes = await ctx.api('POST', `/api/bookings/${ref}/pay`, {
        token: attToken,
        body: { shouldDecline: true },
      });
      assert.equal(declinedRes.status, 402);
      assert.equal(declinedRes.data.error.code, 'PAYMENT_DECLINED');

      const stillPending = await ctx.api('GET', `/api/bookings/${ref}`, { token: attToken });
      assert.equal(stillPending.data.booking.status, 'pending');

      // S07: Valid mock card confirms booking and issues signed ticketToken
      const paidRes = await ctx.api('POST', `/api/bookings/${ref}/pay`, {
        token: attToken,
        body: { cardToken: 'tok_visa_ok' },
      });
      assert.equal(paidRes.status, 200);
      assert.equal(paidRes.data.booking.status, 'paid');
      assert.ok(paidRes.data.booking.ticketToken);

      // S07: Paying again is rejected and card is charged ONLY ONCE
      const doublePay = await ctx.api('POST', `/api/bookings/${ref}/pay`, {
        token: attToken,
        body: { cardToken: 'tok_visa_ok' },
      });
      assert.equal(doublePay.status, 409);
      assert.equal(doublePay.data.error.code, 'INVALID_TRANSITION');
      assert.equal(ctx.app.paymentGateway.getCharges().length, 1);

      // S07: Paying a cancelled booking -> INVALID_TRANSITION
      const book2 = await ctx.api('POST', '/api/bookings', {
        token: attToken,
        body: { tierId, quantity: 1 },
      });
      const ref2 = book2.data.booking.reference;
      const cancel2 = await ctx.api('POST', `/api/bookings/${ref2}/cancel`, { token: attToken });
      assert.equal(cancel2.status, 200);

      const payCancelled = await ctx.api('POST', `/api/bookings/${ref2}/pay`, {
        token: attToken,
        body: { cardToken: 'tok_visa_ok' },
      });
      assert.equal(payCancelled.status, 409);
      assert.equal(payCancelled.data.error.code, 'INVALID_TRANSITION');
    } finally {
      await ctx.close();
    }
  });

  it('persists data across SQLite database restart', async () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'ticketing-persist-'));
    const dbPath = path.join(tempDir, 'test.db');

    try {
      const ctx1 = await startTestServer(dbPath);
      const org = await ctx1.api('POST', '/api/auth/signup', {
        body: { email: 'persist-org@test.com', password: 'password123', role: 'organizer' },
      });
      const evt = await ctx1.api('POST', '/api/events', {
        token: org.data.token,
        body: {
          title: 'Persistent Event',
          city: 'Lagos',
          venue: 'Main Hall',
          startsAt: '2026-12-28T15:00:00.000Z',
        },
      });
      await ctx1.api('POST', `/api/events/${evt.data.event.id}/tiers`, {
        token: org.data.token,
        body: { name: 'Standard', priceCents: 100000, capacity: 50 },
      });
      await ctx1.api('POST', `/api/events/${evt.data.event.id}/publish`, {
        token: org.data.token,
      });
      await ctx1.close();

      // Reopen a brand new server instance pointing to the same SQLite file
      const ctx2 = await startTestServer(dbPath);
      const listRes = await ctx2.api('GET', '/api/events');
      assert.equal(listRes.status, 200);
      assert.equal(listRes.data.events.length, 1);
      assert.equal(listRes.data.events[0].title, 'Persistent Event');
      await ctx2.close();
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
