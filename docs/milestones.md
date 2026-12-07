# Milestones — The Nine Builds

Every build adds one vertical milestone on top of the previous build, using plain JavaScript (ES modules, Node 22.13+, zero external dependencies).

| Build | Class | Deliverables | Done When |
|---|---|---|---|
| **1** | Domain core in the terminal | `errors.js`, `ids.js`, O(1) linked-list `waitlistQueue.js`, `inventory.js`, `scripts/demo.js`, `scripts/benchmark-lookup.js` | `npm run demo` prints the full story; `npm run benchmark` shows `Map.get` far faster than `Array.find`. |
| **2** | Search, sorting, first tests | Hand-written stable `mergeSort` (`sorting.js`), pure `eventSearch.js`, publish/unpublish, `node:test` suite | Search/filter/sort never mutate inputs; `npm test` passes for S02–S06. |
| **3** | Architecture, state machine, server skeleton | `docs/architecture.md` (3 Mermaid diagrams), `bookingStateMachine.js`, `router.js`, `app.js`, `server.js`, `config.js` | Diagrams in `docs/`; illegal transitions rejected; `/health` responds `{"status":"ok"}`. |
| **4** | Working REST API (in memory) | `repositories/memory.js`, `eventService.js`, `bookingService.js`, `mockPaymentGateway.js`, REST routes, `docs/api-examples.md` | Every `curl` call works; uniform `{ error: { code, message } }` shape; API tests pass. |
| **5** | SQLite and the overselling fix | `db/schema.sql`, `db/connection.js`, `repositories/sqlite.js`, `scripts/seed.js`, `scripts/oversell-demo.js`, atomic seat reservation | 50 simultaneous bookings for 1 seat yield strictly 1 success and 49 `SOLD_OUT`; data persists across restarts. |
| **6** | Frontend on mock data | `public/index.html`, `public/event.html`, `ui.js` (`textContent` only), `api.js`, `mockData.js`, `styles.css` | Browse, filter, book, hold countdown, sold-out disabled, declined card retry all work in browser. |
| **7** | Login, roles, connected app | `password.js` (`scrypt`), `token.js` (HS256), `authService.js`, `guards.js`, real `fetch` in `api.js`, `login.html`, `tickets.html`, `organizer.html` | Organizer creates/edits/publishes/views own bookings; attendee books/pays/sees only own tickets; cross-user access rejected (`FORBIDDEN`). |
| **8** | Refunds, waitlist, expiry, test suite | `clock.js`, `refundPolicy.js`, `seatService.js`, `waitlistService.js`, `jobs/maintenance.js`, cancel refund preview + waitlist offer countdown UI | All refund boundaries, double-cancel safety, FIFO waitlist offer handoff, and unpaid hold expiry verified by tests. |
| **9** | QR check-in, CI, security, demo-ready | `ticketToken.js` (separate secret, no PII), vendored `public/js/qr.js`, `checkinService.js` (assigned staff + single atomic `UPDATE`), `checkin.html`, `securityHeaders.js`, `rateLimit.js`, `.github/workflows/ci.yml`, `docs/security-checklist.md` | End-to-end flow works in browser; forged, wrong-event, unassigned-staff, cancelled, duplicate, and simultaneous scans rejected; CI passes `npm test`. |
