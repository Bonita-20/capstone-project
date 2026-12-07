import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, it } from 'node:test';
import {
  ALLOWED_TRANSITIONS,
  BOOKING_STATES,
  assertTransition,
  canTransition,
} from '../src/domain/bookingStateMachine.js';
import { DomainError } from '../src/domain/errors.js';
import { createApp } from '../src/http/app.js';
import { createRouter } from '../src/http/router.js';
import { createMemoryRepository } from '../src/repositories/memory.js';

describe('Build 3: Booking state machine', () => {
  const allStates = Object.values(BOOKING_STATES);

  it('verifies every allowed and every illegal state transition', () => {
    for (const from of allStates) {
      const allowed = ALLOWED_TRANSITIONS[from];
      for (const to of allStates) {
        if (allowed.includes(to)) {
          assert.equal(canTransition(from, to), true, `Expected ${from} -> ${to} to be allowed`);
          assert.doesNotThrow(() => assertTransition(from, to));
        } else {
          assert.equal(canTransition(from, to), false, `Expected ${from} -> ${to} to be forbidden`);
          assert.throws(
            () => assertTransition(from, to),
            (err) => err instanceof DomainError && err.code === 'INVALID_TRANSITION',
          );
        }
      }
    }
  });
});

describe('Build 3: Router and HTTP skeleton', () => {
  it('matches static and parameterized routes accurately', () => {
    const router = createRouter();
    router.get('/api/events/mine', () => 'mine');
    router.get('/api/events/:id', () => 'by-id');
    router.post('/api/events/:id/tiers', () => 'add-tier');

    assert.equal(router.match('GET', '/api/events/mine').handler(), 'mine');
    const byId = router.match('GET', '/api/events/evt-123');
    assert.equal(byId.handler(), 'by-id');
    assert.deepEqual(byId.params, { id: 'evt-123' });

    const tier = router.match('POST', '/api/events/evt-123/tiers');
    assert.equal(tier.handler(), 'add-tier');
    assert.deepEqual(tier.params, { id: 'evt-123' });

    assert.equal(router.match('DELETE', '/api/events/evt-123'), null);
  });

  it('responds to /health, enforces uniform JSON errors, security headers, and blocks path traversal', async () => {
    const repo = createMemoryRepository();
    const { server } = createApp({
      repo,
      authTokenSecret: randomBytes(32).toString('hex'),
      ticketTokenSecret: randomBytes(32).toString('hex'),
    });

    await new Promise((resolve) => server.listen(0, resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      const healthRes = await fetch(`${base}/health`);
      assert.equal(healthRes.status, 200);
      assert.deepEqual(await healthRes.json(), { status: 'ok' });
      assert.ok(healthRes.headers.get('content-security-policy').includes("script-src 'self'"));
      assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(healthRes.headers.get('referrer-policy'), 'no-referrer');

      const notFoundRes = await fetch(`${base}/api/does-not-exist`);
      assert.equal(notFoundRes.status, 404);
      const notFoundJson = await notFoundRes.json();
      assert.equal(notFoundJson.error.code, 'NOT_FOUND');
      assert.equal(typeof notFoundJson.error.message, 'string');
      assert.equal(notFoundJson.error.stack, undefined);

      const badJsonRes = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{invalid-json',
      });
      assert.equal(badJsonRes.status, 400);
      const badJson = await badJsonRes.json();
      assert.equal(badJson.error.code, 'VALIDATION');

      // Path traversal attempt must never serve files outside public/
      const traversalRes = await fetch(`${base}/..%2Fpackage.json`);
      assert.equal(traversalRes.status, 403);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
