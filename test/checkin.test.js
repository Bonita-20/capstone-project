import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, it } from 'node:test';
import { encodeQr } from '../public/js/qr.js';
import { openDatabase } from '../src/db/connection.js';
import { createApp } from '../src/http/app.js';
import { createFakeClock } from '../src/lib/clock.js';
import { signTicketToken, verifyTicketToken } from '../src/lib/ticketToken.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

describe('Build 9 (S14 & S15): Signed QR ticket tokens and staff check-in', () => {
  it('signs ticket tokens with only reference and iat (no PII) and rejects forged tokens', () => {
    const secret = randomBytes(32).toString('hex');
    const otherSecret = randomBytes(32).toString('hex');

    assert.throws(() => signTicketToken({ reference: 'ABCD-2345', issuedAt: Date.now() }, {}));

    const token = signTicketToken(
      { reference: 'ABCD-2345', issuedAt: '2026-12-01T12:00:00.000Z' },
      { secret },
    );

    // Inspect decoded payload to guarantee no personal data is present
    const [encodedPayload] = token.split('.');
    const rawPayload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    assert.deepEqual(Object.keys(rawPayload).sort(), ['iat', 'ref']);
    assert.equal(rawPayload.ref, 'ABCD-2345');

    const verified = verifyTicketToken(token, { secret });
    assert.equal(verified.reference, 'ABCD-2345');

    // Wrong secret or edited token -> INVALID
    assert.throws(
      () => verifyTicketToken(token, { secret: otherSecret }),
      (err) => err.code === 'INVALID',
    );
    assert.throws(
      () => verifyTicketToken(`${token.slice(0, -3)}XYZ`, { secret }),
      (err) => err.code === 'INVALID',
    );

    // QR encoder generates a valid square matrix with top-left finder pattern
    const qr = encodeQr(token);
    assert.ok(qr.size >= 21);
    assert.equal(qr.modules.length, qr.size);
    assert.equal(qr.modules[0][0], 1);
    assert.equal(qr.modules[0][6], 1);
    assert.equal(qr.modules[3][3], 1);
    assert.equal(qr.modules[1][1], 0);
  });

  it('S14 & S15: admits paid ticket once, rejects wrong event, forged, cancelled, wrong role, duplicate, and simultaneous scans', async () => {
    const db = openDatabase(':memory:');
    const repo = createSqliteRepository(db);
    const clock = createFakeClock('2026-12-01T12:00:00.000Z');
    const authSecret = randomBytes(32).toString('hex');
    const ticketSecret = randomBytes(32).toString('hex');

    const { server } = createApp({
      repo,
      authTokenSecret: authSecret,
      ticketTokenSecret: ticketSecret,
      clock,
    });

    await new Promise((resolve) => server.listen(0, resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    async function api(method, urlPath, { body, token } = {}) {
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(`${base}${urlPath}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, data: await res.json() };
    }

    try {
      const org = await api('POST', '/api/auth/signup', {
        body: { email: 'org@door.test', password: 'password123', role: 'organizer' },
      });
      const att = await api('POST', '/api/auth/signup', {
        body: { email: 'att@door.test', password: 'password123', role: 'attendee' },
      });
      const staff = await api('POST', '/api/auth/signup', {
        body: { email: 'staff@door.test', password: 'password123', role: 'staff' },
      });

      // Create two events
      const evt1 = await api('POST', '/api/events', {
        token: org.data.token,
        body: { title: 'Event One', city: 'Lagos', venue: 'Hall A', startsAt: '2026-12-20T18:00:00Z' },
      });
      const tier1 = await api('POST', `/api/events/${evt1.data.event.id}/tiers`, {
        token: org.data.token,
        body: { name: 'General', priceCents: 200000, capacity: 10 },
      });
      await api('POST', `/api/events/${evt1.data.event.id}/publish`, { token: org.data.token });

      const evt2 = await api('POST', '/api/events', {
        token: org.data.token,
        body: { title: 'Event Two', city: 'Abuja', venue: 'Hall B', startsAt: '2026-12-22T18:00:00Z' },
      });
      const tier2 = await api('POST', `/api/events/${evt2.data.event.id}/tiers`, {
        token: org.data.token,
        body: { name: 'General', priceCents: 200000, capacity: 10 },
      });
      await api('POST', `/api/events/${evt2.data.event.id}/publish`, { token: org.data.token });

      // Book and pay two tickets for Event One, and one ticket for Event Two
      const b1 = await api('POST', '/api/bookings', {
        token: att.data.token,
        body: { tierId: tier1.data.tier.id, quantity: 1 },
      });
      const paid1 = await api('POST', `/api/bookings/${b1.data.booking.reference}/pay`, {
        token: att.data.token,
        body: { cardToken: 'tok_visa_ok' },
      });
      const ticket1 = paid1.data.booking.ticketToken;

      const b2 = await api('POST', '/api/bookings', {
        token: att.data.token,
        body: { tierId: tier1.data.tier.id, quantity: 1 },
      });
      const paid2 = await api('POST', `/api/bookings/${b2.data.booking.reference}/pay`, {
        token: att.data.token,
        body: { cardToken: 'tok_visa_ok' },
      });
      const ticket2 = paid2.data.booking.ticketToken;

      const bEvt2 = await api('POST', '/api/bookings', {
        token: att.data.token,
        body: { tierId: tier2.data.tier.id, quantity: 1 },
      });
      const paidEvt2 = await api('POST', `/api/bookings/${bEvt2.data.booking.reference}/pay`, {
        token: att.data.token,
        body: { cardToken: 'tok_visa_ok' },
      });
      const ticketEvt2 = paidEvt2.data.booking.ticketToken;

      // Book, pay, and refund a third ticket for Event One
      const b3 = await api('POST', '/api/bookings', {
        token: att.data.token,
        body: { tierId: tier1.data.tier.id, quantity: 1 },
      });
      const paid3 = await api('POST', `/api/bookings/${b3.data.booking.reference}/pay`, {
        token: att.data.token,
        body: { cardToken: 'tok_visa_ok' },
      });
      const refundedTicket = paid3.data.booking.ticketToken;
      await api('POST', `/api/bookings/${b3.data.booking.reference}/cancel`, {
        token: att.data.token,
      });

      // Staff NOT assigned to Event One yet -> FORBIDDEN
      const unassignedScan = await api('POST', '/api/checkin', {
        token: staff.data.token,
        body: { token: ticket1, eventId: evt1.data.event.id },
      });
      assert.equal(unassignedScan.status, 403);
      assert.equal(unassignedScan.data.error.code, 'FORBIDDEN');

      // Organizer assigns staff to Event One only (NOT Event Two)
      const assignRes = await api('POST', `/api/events/${evt1.data.event.id}/staff`, {
        token: org.data.token,
        body: { email: 'staff@door.test' },
      });
      assert.equal(assignRes.status, 201);

      // Staff's assigned events list contains ONLY Event One
      const assignedEvents = await api('GET', '/api/events/assigned', { token: staff.data.token });
      assert.equal(assignedEvents.status, 200);
      assert.deepEqual(
        assignedEvents.data.events.map((e) => e.id),
        [evt1.data.event.id],
      );

      // Staff cannot check in a ticket belonging to unassigned Event Two (even without eventId filter)
      const scanUnassignedEvt2 = await api('POST', '/api/checkin', {
        token: staff.data.token,
        body: { token: ticketEvt2 },
      });
      assert.equal(scanUnassignedEvt2.status, 403);
      assert.equal(scanUnassignedEvt2.data.error.code, 'FORBIDDEN');

      // S14: Attendee trying to scan -> FORBIDDEN
      const attScan = await api('POST', '/api/checkin', {
        token: att.data.token,
        body: { token: ticket1, eventId: evt1.data.event.id },
      });
      assert.equal(attScan.status, 403);
      assert.equal(attScan.data.error.code, 'FORBIDDEN');

      // S15: Forged / made-up code -> INVALID
      const forged = await api('POST', '/api/checkin', {
        token: staff.data.token,
        body: { token: 'fake.token.data', eventId: evt1.data.event.id },
      });
      assert.equal(forged.status, 400);
      assert.equal(forged.data.error.code, 'INVALID');

      // S14: Ticket for Event Two scanned at Event One's door -> WRONG_EVENT
      const wrongEvent = await api('POST', '/api/checkin', {
        token: staff.data.token,
        body: { token: ticketEvt2, eventId: evt1.data.event.id },
      });
      assert.equal(wrongEvent.status, 409);
      assert.equal(wrongEvent.data.error.code, 'WRONG_EVENT');

      // S15: Refunded booking's code is rejected
      const scanRefunded = await api('POST', '/api/checkin', {
        token: staff.data.token,
        body: { token: refundedTicket, eventId: evt1.data.event.id },
      });
      assert.equal(scanRefunded.status, 409);
      assert.equal(scanRefunded.data.error.code, 'INVALID_TRANSITION');

      // S14: Valid staff check-in admits ticket and records timestamp
      const admitted = await api('POST', '/api/checkin', {
        token: staff.data.token,
        body: { token: ticket1, eventId: evt1.data.event.id },
      });
      assert.equal(admitted.status, 200);
      assert.equal(admitted.data.booking.status, 'checked_in');
      assert.equal(admitted.data.checkedInAt, '2026-12-01T12:00:00.000Z');

      // S15: Duplicate scan rejected and shows when it was first used
      clock.advance(5 * 60 * 1000);
      const duplicate = await api('POST', '/api/checkin', {
        token: staff.data.token,
        body: { token: ticket1, eventId: evt1.data.event.id },
      });
      assert.equal(duplicate.status, 409);
      assert.equal(duplicate.data.error.code, 'DUPLICATE_SCAN');
      assert.ok(duplicate.data.error.message.includes('2026-12-01T12:00:00.000Z'));

      // S15: Two staff scan the same code at the exact same moment -> strictly ONE admitted
      const [scanA, scanB] = await Promise.all([
        api('POST', '/api/checkin', {
          token: staff.data.token,
          body: { token: ticket2, eventId: evt1.data.event.id },
        }),
        api('POST', '/api/checkin', {
          token: staff.data.token,
          body: { token: ticket2, eventId: evt1.data.event.id },
        }),
      ]);

      const statuses = [scanA.status, scanB.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [200, 409]);
      const rejected = scanA.status === 409 ? scanA : scanB;
      assert.equal(rejected.data.error.code, 'DUPLICATE_SCAN');
    } finally {
      await new Promise((resolve) => server.close(resolve));
      repo.close();
    }
  });
});
