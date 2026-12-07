import assert from 'node:assert/strict';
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

describe('Build 3: Booking state machine', () => {
  const allStates = Object.values(BOOKING_STATES);

  it('verifies every allowed and every illegal state transition', () => {
    for (const from of allStates) {
      const allowed = ALLOWED_TRANSITIONS[from];
      for (const to of allStates) {
        if (allowed.includes(to)) {
          assert.equal(canTransition(from, to), true);
          assert.doesNotThrow(() => assertTransition(from, to));
        } else {
          assert.equal(canTransition(from, to), false);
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
  });

  it('responds to /health, enforces uniform JSON errors, and blocks path traversal', async () => {
    const { server } = createApp();
    await new Promise((resolve) => server.listen(0, resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      const healthRes = await fetch(`${base}/health`);
      assert.equal(healthRes.status, 200);
      assert.deepEqual(await healthRes.json(), { status: 'ok' });

      const notFoundRes = await fetch(`${base}/api/does-not-exist`);
      assert.equal(notFoundRes.status, 404);
      const notFoundJson = await notFoundRes.json();
      assert.equal(notFoundJson.error.code, 'NOT_FOUND');
      assert.equal(notFoundJson.error.stack, undefined);

      const badJsonRes = await fetch(`${base}/api/echo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{invalid-json',
      });
      assert.equal(badJsonRes.status, 400);
      assert.equal((await badJsonRes.json()).error.code, 'VALIDATION');

      const traversalRes = await fetch(`${base}/..%2Fpackage.json`);
      assert.equal(traversalRes.status, 403);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
