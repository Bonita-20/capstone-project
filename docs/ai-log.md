# AI Log

Following the course capstone rules, this log records at least one entry for every build: **what we asked**, **what came back**, and **what was wrong (or "nothing") and what we changed**.

---

## Build 1 — Domain core in the terminal

- **What we asked:** Build the terminal domain core (`errors.js`, `ids.js`, O(1) linked-list `waitlistQueue.js`, `inventory.js`), `scripts/demo.js`, and `scripts/benchmark-lookup.js` in plain ES modules with zero external packages and whole-cent money.
- **What came back:** All domain files and scripts worked, using `node:crypto` (`randomUUID`, `randomInt`), private linked-list pointers (`#head`, `#tail`, `#size`), and a `Map` for O(1) booking reference lookup.
- **What was wrong and what we changed:** `scripts/benchmark-lookup.js` initially used `TOTAL_BOOKINGS = 50_000` and `1_000` lookups instead of `BOOKINGS = 100_000` and `500` lookups, and `scripts/demo.js` used slightly different names/order than the Ada/Bayo story. We updated both scripts to match the exact Build 1 instructions.

---

## Build 2 — Search, sorting, backlog, first tests

- **What we asked:** Add hand-written stable `mergeSort` (without `Array.prototype.sort`), `publishEvent`/`unpublishEvent`, pure `eventSearch.js` (`filterEvents`, `sortEvents`, `searchEvents`), and `node:test` acceptance tests for S02–S06.
- **What came back:** Stable merge sort, pure filter/sort helpers, and unit tests.
- **What was wrong and what we changed:** JavaScript's built-in `new Date('2026-02-30')` silently rolls over to `2026-03-02` instead of failing validation, and a date-only `to` string (`2026-12-05`) defaults to midnight `00:00:00Z`, which would wrongly exclude an event at 5 PM that day. We added `src/domain/dates.js` (`parseStrictDateMs`) to reject rolled-over calendar dates with `VALIDATION` and expand date-only `to` values to `23:59:59.999Z`.

---

## Build 3 — Architecture, state machine, server skeleton

- **What we asked:** Create `docs/architecture.md` with three Mermaid diagrams, `bookingStateMachine.js`, `router.js`, `app.js` on `node:http` with `/health`, uniform JSON errors, and safe static file serving from `public/`.
- **What came back:** Full architecture diagrams, 5-state booking machine, tiny router, HTTP app, and tests covering all 25 `(from, to)` state transitions and path traversal blocking.
- **What was wrong and what we changed:** A naive sequential route list could match `/api/events/:id` before static subpaths like `/api/events/mine` if registered in the wrong order. We updated `src/http/router.js` so exact static routes always take precedence over parameterized `:param` routes regardless of registration order.

---

## Build 4 — Working REST API (in memory)

- **What we asked:** Add `repositories/memory.js`, `eventService.js`, `bookingService.js`, `mockPaymentGateway.js`, REST routes, `docs/api-examples.md`, and live HTTP API tests.
- **What came back:** Layered REST API with injected repositories, mock payment declines leaving bookings pending, and API tests.
- **What was wrong and what we changed:** Nothing broke in the core flow, but we double-checked payment ordering to ensure `assertTransition(booking.status, 'paid')` runs *before* `paymentGateway.charge()` so paying an already-paid booking is rejected without charging the mock card a second time.

---

## Build 5 — SQLite and the overselling fix

- **What we asked:** Move persistence to `node:sqlite` with `PRIMARY KEY`, `FOREIGN KEY`, `UNIQUE`, and `CHECK (sold >= 0 AND sold <= capacity)` constraints, parameterized `?` queries, `scripts/seed.js`, `scripts/oversell-demo.js`, and an atomic database fix for 50 concurrent last-ticket bookings.
- **What came back:** `schema.sql`, `connection.js`, `sqlite.js`, `seed.js`, `oversell-demo.js`, and `test/oversell.test.js`.
- **What was wrong and what we changed:** Nothing failed in SQLite once wrapped in `BEGIN IMMEDIATE` with `UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity`. We also verified persistence across database restarts and documented why JavaScript lock variables and double-checks fail (single-process only and TOCTOU race windows).

---

## Build 6 — Frontend on mock data

- **What we asked:** Build plain HTML/CSS/ES-module pages (`index.html`, `event.html`), safe `el()` DOM helper with `textContent` only (no `innerHTML`), `formatPrice(cents)` (`250000` -> `₦2,500`), quantity bounds, sold-out disabling, hold countdown, and declined card retry backed by `mockData.js`.
- **What came back:** Clean responsive pages, `ui.js`, mock `api.js`, `mockData.js`, and `styles.css`.
- **What was wrong and what we changed:** Confirmed zero `.innerHTML` usage and zero inline `<script>` blocks anywhere in `public/` so Build 9's strict CSP works without modification.

---

## Build 7 — Login, roles, and a connected app

- **What we asked:** Add `scrypt` password hashing, HS256 bearer tokens (`alg` pinned), `authService.js`, `guards.js`, ownership checks, and connected `login.html`, `tickets.html`, and `organizer.html`.
- **What came back:** Working auth, role guards, ownership checks, and connected pages.
- **What was wrong and what we changed:**
  1. `build-7.md` S13 required `FORBIDDEN` when attendee B accesses attendee A's booking; we enforced `FORBIDDEN` for cross-user access and `NOT_FOUND` for missing references.
  2. Added `GET /api/events/:id/bookings` and organizer edit/bookings/staff panels on `organizer.html`, and restricted booking routes to `attendee` so staff accounts cannot perform non-check-in actions.

---

## Build 8 — Refunds, waitlist, expiry, real test suite

- **What we asked:** Add injectable `clock.js`, pure `refundPolicy.js`, atomic compare-and-set cancel/refund, `seatService.js`, `waitlistService.js`, `jobs/maintenance.js`, UI refund preview and waitlist offer countdowns, and boundary tests.
- **What came back:** Full refund policy, waitlist offers, hold expiry, maintenance job, and boundary tests.
- **What was wrong and what we changed:** Decrementing `ticket_tiers.sold` before offering freed seats to the waitlist would create a race window where a public buyer could snatch a waitlisted seat. We designed `seatService.releaseAndOfferSeats` so freed seats remain counted in `sold` while held by an active waitlist offer, only decrementing `sold` for leftover unoffered seats.
