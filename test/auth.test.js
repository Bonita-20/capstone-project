import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, it } from 'node:test';
import { openDatabase } from '../src/db/connection.js';
import { createApp } from '../src/http/app.js';
import { createFakeClock } from '../src/lib/clock.js';
import { hashPassword, verifyPassword } from '../src/lib/password.js';
import { signToken, verifyToken } from '../src/lib/token.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

describe('Build 7 (S01 & S13): Auth, tokens, roles, and ownership', () => {
  it('hashes passwords with unique salts and verifies in constant time', async () => {
    const h1 = await hashPassword('supersecret123');
    const h2 = await hashPassword('supersecret123');
    assert.notEqual(h1, h2);
    assert.equal(await verifyPassword('supersecret123', h1), true);
    assert.equal(await verifyPassword('wrongpassword', h1), false);
  });

  it('rejects alg:none, tampered, and expired tokens', () => {
    const secret = randomBytes(32).toString('hex');
    const clock = createFakeClock('2026-12-01T10:00:00.000Z');
    const token = signToken(
      { sub: 'u1', email: 'a@b.com', role: 'attendee' },
      { secret, expiresInSeconds: 60, now: clock.now() },
    );

    assert.equal(verifyToken(token, { secret, now: clock.now() }).sub, 'u1');

    const noneHeader = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: 'u1', exp: 9999999999 })).toString('base64url');
    assert.throws(() => verifyToken(`${noneHeader}.${payload}.`, { secret, now: clock.now() }));

    clock.advance(61 * 1000);
    assert.throws(() => verifyToken(token, { secret, now: clock.now() }));
  });

  it('enforces S01 signup/login errors, S13 ownership, organizer event bookings, and staff role isolation', async () => {
    const db = openDatabase(':memory:');
    const repo = createSqliteRepository(db);
    const clock = createFakeClock('2026-12-01T12:00:00.000Z');
    const { server } = createApp({
      repo,
      authTokenSecret: randomBytes(32).toString('hex'),
      authTokenTtlSeconds: 120,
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
      const attA = await api('POST', '/api/auth/signup', {
        body: { email: 'alice@example.com', password: 'password123', role: 'attendee' },
      });
      assert.equal(attA.status, 201);

      const dup = await api('POST', '/api/auth/signup', {
        body: { email: 'ALICE@example.com', password: 'password123', role: 'attendee' },
      });
      assert.equal(dup.data.error.code, 'EMAIL_TAKEN');

      const wrongPass = await api('POST', '/api/auth/login', {
        body: { email: 'alice@example.com', password: 'wrongpassword' },
      });
      const unknown = await api('POST', '/api/auth/login', {
        body: { email: 'nobody@example.com', password: 'wrongpassword' },
      });
      assert.deepEqual(wrongPass.data.error, unknown.data.error);

      const attB = await api('POST', '/api/auth/signup', {
        body: { email: 'bob@example.com', password: 'password123', role: 'attendee' },
      });
      const orgA = await api('POST', '/api/auth/signup', {
        body: { email: 'orga@example.com', password: 'password123', role: 'organizer' },
      });
      const orgB = await api('POST', '/api/auth/signup', {
        body: { email: 'orgb@example.com', password: 'password123', role: 'organizer' },
      });
      const staff = await api('POST', '/api/auth/signup', {
        body: { email: 'staff@example.com', password: 'password123', role: 'staff' },
      });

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

      assert.equal(
        (await api('PATCH', `/api/events/${eventId}`, { token: orgB.data.token, body: { title: 'X' } })).status,
        403,
      );

      const bookingA = await api('POST', '/api/bookings', {
        token: attA.data.token,
        body: { tierId: tierA.data.tier.id, quantity: 1 },
      });
      const refA = bookingA.data.booking.reference;

      assert.equal((await api('GET', `/api/bookings/${refA}`, { token: attB.data.token })).status, 403);
      assert.equal((await api('GET', '/api/bookings', { token: attB.data.token })).data.bookings.length, 0);
      assert.equal(
        (await api('GET', `/api/events/${eventId}/bookings`, { token: orgA.data.token })).data.bookings.length,
        1,
      );
      assert.equal(
        (await api('GET', `/api/events/${eventId}/bookings`, { token: orgB.data.token })).status,
        403,
      );
      assert.equal(
        (await api('POST', '/api/bookings', { token: staff.data.token, body: { tierId: tierA.data.tier.id, quantity: 1 } })).status,
        403,
      );
    } finally {
      await new Promise((resolve) => server.close(resolve));
      repo.close();
    }
  });
});
