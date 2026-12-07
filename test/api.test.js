import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createApp } from '../src/http/app.js';
import { createMemoryRepository } from '../src/repositories/memory.js';

describe('Build 4: In-memory REST API', () => {
  it('supports create event, add tier, publish, search, book, declined card retry, pay once, and cancel', async () => {
    const repo = createMemoryRepository();
    const app = createApp({ repo });
    await new Promise((resolve) => app.server.listen(0, resolve));
    const { port } = app.server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    async function api(method, urlPath, { body, userId } = {}) {
      const headers = {};
      if (userId) headers['x-user-id'] = userId;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, data: await res.json() };
    }

    try {
      const evtRes = await api('POST', '/api/events', {
        userId: 'org-1',
        body: {
          title: 'Abuja Jazz Night',
          city: 'Abuja',
          venue: 'Hilton Gardens',
          startsAt: '2026-12-25T18:00:00.000Z',
        },
      });
      assert.equal(evtRes.status, 201);
      const eventId = evtRes.data.event.id;

      const badPub = await api('POST', `/api/events/${eventId}/publish`, { userId: 'org-1' });
      assert.equal(badPub.status, 409);
      assert.equal(badPub.data.error.code, 'INVALID_STATE');

      const tierRes = await api('POST', `/api/events/${eventId}/tiers`, {
        userId: 'org-1',
        body: { name: 'General', priceCents: 250000, capacity: 3 },
      });
      assert.equal(tierRes.status, 201);
      const tierId = tierRes.data.tier.id;

      const pubRes = await api('POST', `/api/events/${eventId}/publish`, { userId: 'org-1' });
      assert.equal(pubRes.status, 200);

      const searchRes = await api('GET', '/api/events?q=JAZZ&city=abuja&maxPriceCents=300000&sortBy=price');
      assert.equal(searchRes.status, 200);
      assert.equal(searchRes.data.events.length, 1);

      const bookRes = await api('POST', '/api/bookings', {
        userId: 'att-1',
        body: { tierId, quantity: 2 },
      });
      assert.equal(bookRes.status, 201);
      const ref = bookRes.data.booking.reference;

      // Another user cannot pay for att-1's booking
      const wrongPayer = await api('POST', `/api/bookings/${ref}/pay`, {
        userId: 'att-2',
        body: { cardToken: 'tok_visa_ok' },
      });
      assert.equal(wrongPayer.status, 403);

      // Declined card leaves booking pending so attendee can retry
      const declined = await api('POST', `/api/bookings/${ref}/pay`, {
        userId: 'att-1',
        body: { shouldDecline: true },
      });
      assert.equal(declined.status, 402);
      assert.equal(declined.data.error.code, 'PAYMENT_DECLINED');

      // Retry succeeds
      const paid = await api('POST', `/api/bookings/${ref}/pay`, {
        userId: 'att-1',
        body: { cardToken: 'tok_visa_ok' },
      });
      assert.equal(paid.status, 200);
      assert.equal(paid.data.booking.status, 'paid');

      // Paying again is rejected and charged only once
      const doublePay = await api('POST', `/api/bookings/${ref}/pay`, {
        userId: 'att-1',
        body: { cardToken: 'tok_visa_ok' },
      });
      assert.equal(doublePay.status, 409);
      assert.equal(app.paymentGateway.getCharges().length, 1);

      // Cancel unpaid booking & verify paying cancelled booking throws INVALID_TRANSITION
      const b2 = await api('POST', '/api/bookings', {
        userId: 'att-1',
        body: { tierId, quantity: 1 },
      });
      const c2 = await api('POST', `/api/bookings/${b2.data.booking.reference}/cancel`, {
        userId: 'att-1',
      });
      assert.equal(c2.status, 200);
      const payCancelled = await api('POST', `/api/bookings/${b2.data.booking.reference}/pay`, {
        userId: 'att-1',
        body: { cardToken: 'tok_visa_ok' },
      });
      assert.equal(payCancelled.status, 409);
      assert.equal(payCancelled.data.error.code, 'INVALID_TRANSITION');
    } finally {
      await new Promise((resolve) => app.server.close(resolve));
    }
  });
});
