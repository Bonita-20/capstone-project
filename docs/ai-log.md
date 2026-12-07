# AI Log

Following the course capstone rules, this log records at least one entry for every build: **what we asked**, **what came back**, and **what was wrong (or "nothing") and what we changed**.

---

## Build 1 — Domain core in the terminal

- **What we asked:** Build the terminal domain core (`errors.js`, `ids.js`, O(1) linked-list `waitlistQueue.js`, `inventory.js`), `scripts/demo.js`, and `scripts/benchmark-lookup.js` in plain ES modules with zero external packages and whole-cent money.
- **What came back:** All domain files and scripts worked, using `node:crypto` (`randomUUID`, `randomInt`), private linked-list pointers (`#head`, `#tail`, `#size`), and a `Map` for O(1) booking reference lookup.
- **What was wrong and what we changed:** `scripts/benchmark-lookup.js` initially used `TOTAL_BOOKINGS = 50_000` and `1_000` lookups instead of `BOOKINGS = 100_000` and `500` lookups, and `scripts/demo.js` used slightly different names/order than the Ada/Bayo story. We updated both scripts to match the exact Build 1 instructions.
