# TixBox — Event Ticketing Capstone

A full-stack event ticketing application built across Builds 1–9 in plain JavaScript (ES modules, Node 22.13+, zero external dependencies).

## Features

- **Domain core (Builds 1–2):** `DomainError` codes, crypto-random IDs & readable booking references, O(1) linked-list FIFO waitlist queue, hand-written stable `mergeSort`, pure event search/filter/sort, and terminal demo & lookup benchmark.
- **Layered REST API & SQLite persistence (Builds 3–5):** Strict layered architecture (`routes -> services -> domain + repositories`), explicit booking state machine, `node:http` server with static file traversal protection, `node:sqlite` with constraints & parameterized queries, and atomic seat reservation preventing last-ticket overselling.
- **Auth, Roles & Connected Frontend (Builds 6–7):** `scrypt` password hashing with per-password random salts and `timingSafeEqual`, HS256 bearer tokens (`alg` pinned), three roles (`attendee`, `organizer`, `staff`), ownership checks, and vanilla ES-module frontend with zero inline scripts and zero `innerHTML`.
- **Refunds, Waitlist Offers & Expiry Jobs (Build 8):** Injectable clock, tiered refund policy (`>= 7d` 100%, `>= 2d` 50%, `< 2d` 0%), atomic compare-and-set cancel/refund (seats never released twice), FIFO timed waitlist offers that hold seats, and unpaid hold expiry maintenance job.
- **Signed QR Check-in, Security & CI (Build 9):** HMAC-SHA256 signed ticket tokens (booking reference + `iat` only, no PII, separate secret), vendored pure-JS QR encoder, single atomic `UPDATE` staff check-in (forged, cancelled, wrong-event, duplicate, and simultaneous scans rejected), CSP/security headers, per-IP rate limiting, and GitHub Actions CI.

## Quick Start

```bash
# Requires Node 22.13 or newer
node -v

# Copy example env (optional for local dev; required for NODE_ENV=production)
cp .env.example .env

# Seed demo accounts and sample events
npm run seed

# Start the web server (default http://localhost:3000)
npm start
```

### Demo Accounts (created by `npm run seed`, password `password123`)

- **Organizer:** `organizer@tixbox.local`
- **Attendee:** `attendee@tixbox.local`
- **Staff:** `staff@tixbox.local`

## Scripts

| Command | Description |
|---|---|
| `npm start` | Start the HTTP server with SQLite persistence and maintenance job |
| `npm test` | Run the full automated test suite with `node:test` |
| `npm run demo` | Run the Build 1 terminal domain demo |
| `npm run benchmark` | Compare O(1) `Map.get` vs O(n) `Array.find` over 100,000 bookings (500 lookups) |
| `npm run seed` | Populate SQLite with demo accounts and sample published events |
| `npm run oversell` | Demonstrate 50 concurrent bookings for 1 seat (before vs atomic SQLite fix) |

## Documentation

- [Milestones (Builds 1–9)](docs/milestones.md)
- [Architecture & State Diagrams](docs/architecture.md)
- [API `curl` Examples](docs/api-examples.md)
- [Security Checklist](docs/security-checklist.md)
- [AI Log (Builds 1–9)](docs/ai-log.md)
