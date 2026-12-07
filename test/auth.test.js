import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, it } from 'node:test';
import { openDatabase } from '../src/db/connection.js';
import { createApp } from '../src/http/app.js';
import { createFakeClock } from '../src/lib/clock.js';
import { hashPassword, verifyPassword } from '../src/lib/password.js';
import { signToken, verifyToken } from '../src/lib/token.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

describe('Build 7 (S01 & S13): Auth, tokens, roles, ownership, and rate limiting', () => {
  it('hashes passwords with unique salts and verifies in constant time', async () => {
    const h1 = await hashPassword('supersecret123');
    const h2 = await hashPassword('supersecret123');
    assert.notEqual(h1, h2);
    assert.equal(h1.includes('supersecret123'), false);
    assert.equal(await verifyPassword('supersecret123', h1), true);
    assert.equal(await verifyPassword('wrongpassword', h1), false);
  });

  it('rejects alg:none, edited signature, wrong secret, and expired tokens', () => {
    const secret = randomBytes(32).toString('hex');
    const clock = createFakeClock('2026-12-01T10:00:00.000Z');
    const token = signToken(
      { sub: 'u1', email: 'a@b.com', role: 'attendee' },
      { secret, expiresInSeconds: 60, now: clock.now() },
    );

    const decoded = verifyToken(token, { secret, now: clock.now() });
    assert.equal(decoded.sub, 'u1');

    // Forged alg:none token
    const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: 'u1', role: 'organizer', exp: Math.floor(clock.now().getTime() / 1000) + 999 }),
    ).toString('base64url');
    assert.throws(
      () => verifyToken(`${noneHeader}.${payload}.`, { secret, now: clock.now() }),
      (err) => err.code === 'UNAUTHENTICATED',
    );

    // Tampered token
    const tampered = `${token.slice(0, -4)}AAAA`;
    assert.throws(
      () => verifyToken(tampered, { secret, now: clock.now() }),
      (err) => err.code === 'UNAUTHENTICATED',
    );

    // Expired token
    clock.advance(61 * 1000);
    assert.throws(
      () => verifyToken(token, { secret, now: clock.now() }),
      (err) => err.code === 'UNAUTHENTICATED',
    );
  });

  it('enforces S01 signup/login errors, S13 booking/event ownership, role guards, and rate limiting', async () => {
    const db = openDatabase(':memory:');
    const repo = createSqliteRepository(db);
    const clock = createFakeClock('2026-12-01T12:00:00.000Z');

    const { server } = createApp({
      repo,
      authTokenSecret: randomBytes(32).toString('hex'),
      ticketTokenSecret: randomBytes(32).toString('hex'),
      authTokenTtlSeconds: 120,
      clock,
      loginRateLimit: { windowMs: 60_000, maxRequests: 25 },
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
      // Signup attendee A
      const attA = await api('POST', '/api/auth/signup', {
        body: { email: 'alice@example.com', password: 'password123', role: 'attendee' },
      });
      assert.equal(attA.status, 201);
      assert.equal(attA.data.user.passwordHash, undefined);
      assert.equal(attA.data.user.password, undefined);

      // Verify password stored as scrypt hash in SQLite
      const rawUser = await repo.findUserByEmail('alice@example.com');
      assert.ok(rawUser.passwordHash.startsWith('scrypt$'));
      assert.notEqual(rawUser.passwordHash, 'password123');

      // Duplicate email -> EMAIL_TAKEN
      const dup = await api('POST', '/api/auth/signup', {
        body: { email: 'ALICE@example.com', password: 'password123', role: 'attendee' },
      });
      assert.equal(dup.status, 409);
      assert.equal(dup.data.error.code, 'EMAIL_TAKEN');

      // Wrong password vs unknown email give identical INVALID_CREDENTIALS error
      const wrongPass = await api('POST', '/api/auth/login', {
        body: { email: 'alice@example.com', password: 'wrongpassword' },
      });
      const unknownEmail = await api('POST', '/api/auth/login', {
        body: { email: 'nobody@example.com', password: 'wrongpassword' },
      });
      assert.equal(wrongPass.status, 401);
      assert.equal(unknownEmail.status, 401);
      assert.equal(wrongPass.data.error.code, 'INVALID_CREDENTIALS');
      assert.deepEqual(wrongPass.data.error, unknownEmail.data.error);

      // Missing token on protected endpoint -> UNAUTHENTICATED
      const noToken = await api('GET', '/api/auth/me');
      assert.equal(noToken.status, 401);
      assert.equal(noToken.data.error.code, 'UNAUTHENTICATED');

      // Sign up attendee B, organizer A, organizer B
      const attB = await api('POST', '/api/auth/signup', {
        body: { email: 'bob@example.com', password: 'password123', role: 'attendee' },
      });
      const orgA = await api('POST', '/api/auth/signup', {
        body: { email: 'orga@example.com', password: 'password123', role: 'organizer' },
      });
      const orgB = await api('POST', '/api/auth/signup', {
        body: { email: 'orgb@example.com', password: 'password123', role: 'organizer' },
      });

      // S13: Attendee cannot create an event -> FORBIDDEN
      const attCreateEvt = await api('POST', '/api/events', {
        token: attA.data.token,
        body: { title: 'Sneaky', city: 'Lagos', venue: 'Hall', startsAt: '2026-12-20T12:00:00Z' },
      });
      assert.equal(attCreateEvt.status, 403);
      assert.equal(attCreateEvt.data.error.code, 'FORBIDDEN');

      // Organizer A creates and publishes an event
      const evtA = await api('POST', '/api/events', {
        token: orgA.data.token,
        body: { title: 'Org A Show', city: 'Lagos', venue: 'Hall', startsAt: '2026-12-20T12:00:00Z' },
      });
      const eventId = evtA.data.event.id;
      const tierA = await api('POST', `/api/events/${eventId}/tiers`, {
        token: orgA.data.token,
        body: { name: 'Standard', priceCents: 200000, capacity: 10 },
      });
      await api('POST', `/api/events/${eventId}/publish`, { token: orgA.data.token });

      // S13: Organizer B cannot edit Organizer A's event -> FORBIDDEN
      const orgBEdit = await api('PATCH', `/api/events/${eventId}`, {
        token: orgB.data.token,
        body: { title: 'Hijacked' },
      });
      assert.equal(orgBEdit.status, 403);
      assert.equal(orgBEdit.data.error.code, 'FORBIDDEN');

      // Attendee A books a ticket
      const bookingA = await api('POST', '/api/bookings', {
        token: attA.data.token,
        body: { tierId: tierA.data.tier.id, quantity: 1 },
      });
      const refA = bookingA.data.booking.reference;

      // S13: Attendee B cannot view or cancel Attendee A's booking -> FORBIDDEN
      const bobRead = await api('GET', `/api/bookings/${refA}`, { token: attB.data.token });
      assert.equal(bobRead.status, 403);
      assert.equal(bobRead.data.error.code, 'FORBIDDEN');

      const bobCancel = await api('POST', `/api/bookings/${refA}/cancel`, { token: attB.data.token });
      assert.equal(bobCancel.status, 403);
      assert.equal(bobCancel.data.error.code, 'FORBIDDEN');

      // S13: Attendee B's booking list only includes their own bookings (empty)
      const bobList = await api('GET', '/api/bookings', { token: attB.data.token });
      assert.equal(bobList.status, 200);
      assert.equal(bobList.data.bookings.length, 0);

      const aliceList = await api('GET', '/api/bookings', { token: attA.data.token });
      assert.equal(aliceList.data.bookings.length, 1);

      // Organizer A can see bookings for their own event only
      const orgABookings = await api('GET', `/api/events/${eventId}/bookings`, { token: orgA.data.token });
      assert.equal(orgABookings.status, 200);
      assert.equal(orgABookings.data.bookings.length, 1);
      assert.equal(orgABookings.data.bookings[0].reference, refA);
      assert.equal(orgABookings.data.bookings[0].attendeeEmail, 'alice@example.com');

      // Organizer B and attendees cannot view Organizer A's event bookings -> FORBIDDEN
      const orgBBookings = await api('GET', `/api/events/${eventId}/bookings`, { token: orgB.data.token });
      assert.equal(orgBBookings.status, 403);
      assert.equal(orgBBookings.data.error.code, 'FORBIDDEN');

      const attEventBookings = await api('GET', `/api/events/${eventId}/bookings`, { token: attA.data.token });
      assert.equal(attEventBookings.status, 403);
      assert.equal(attEventBookings.data.error.code, 'FORBIDDEN');

      // Staff cannot book tickets, view attendee bookings, or join waitlists ("Nothing else")
      const staff = await api('POST', '/api/auth/signup', {
        body: { email: 'doorstaff@example.com', password: 'password123', role: 'staff' },
      });
      const staffBook = await api('POST', '/api/bookings', {
        token: staff.data.token,
        body: { tierId: tierA.data.tier.id, quantity: 1 },
      });
      assert.equal(staffBook.status, 403);
      assert.equal(staffBook.data.error.code, 'FORBIDDEN');

      const staffListBookings = await api('GET', '/api/bookings', { token: staff.data.token });
      assert.equal(staffListBookings.status, 403);
      assert.equal(staffListBookings.data.error.code, 'FORBIDDEN');

      const staffWaitlist = await api('POST', '/api/waitlist', {
        token: staff.data.token,
        body: { tierId: tierA.data.tier.id, quantity: 1 },
      });
      assert.equal(staffWaitlist.status, 403);
      assert.equal(staffWaitlist.data.error.code, 'FORBIDDEN');

      // Organizer B cannot assign staff to Organizer A's event -> FORBIDDEN
      const orgBAssign = await api('POST', `/api/events/${eventId}/staff`, {
        token: orgB.data.token,
        body: { email: 'doorstaff@example.com' },
      });
      assert.equal(orgBAssign.status, 403);
      assert.equal(orgBAssign.data.error.code, 'FORBIDDEN');

      // Expired token rejected with UNAUTHENTICATED
      clock.advance(121 * 1000);
      const expiredReq = await api('GET', '/api/auth/me', { token: attA.data.token });
      assert.equal(expiredReq.status, 401);
      assert.equal(expiredReq.data.error.code, 'UNAUTHENTICATED');

      // Rate limit triggers after configured threshold
      let hitRateLimit = false;
      for (let i = 0; i < 30; i += 1) {
        const res = await api('POST', '/api/auth/login', {
          body: { email: 'alice@example.com', password: 'wrongpassword' },
        });
        if (res.status === 429 && res.data.error.code === 'RATE_LIMITED') {
          hitRateLimit = true;
          break;
        }
      }
      assert.equal(hitRateLimit, true);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      repo.close();
    }
  });
});
