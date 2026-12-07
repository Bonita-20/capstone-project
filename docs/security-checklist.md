# Security Checklist

| Threat / Area | What We Protect | How It Is Implemented |
|---|---|---|
| Password storage | User credentials in SQLite | `src/lib/password.js` uses `crypto.scrypt` with a unique 16-byte random salt per password and `crypto.timingSafeEqual`. Plaintext passwords are never stored, logged, or returned. |
| Account enumeration | Login error responses | `src/services/authService.js` returns the identical `INVALID_CREDENTIALS` code and message for both unknown emails and wrong passwords. |
| Token forgery & `alg: none` | Session bearer tokens | `src/lib/token.js` signs with HMAC-SHA256, verifies with `timingSafeEqual`, checks `exp`, and rejects any token whose header `alg !== "HS256"`. |
| Secret separation & hygiene | Auth vs ticket QR secrets | `AUTH_TOKEN_SECRET` and `TICKET_TOKEN_SECRET` are separate env vars enforced to be distinct; neither library has a hardcoded default secret; `.env` is in `.gitignore`. |
| Personal data exposure in QR codes | Attendee privacy at the door | `src/lib/ticketToken.js` encodes strictly `{ ref, iat }` — never name, email, or user ID. |
| Authorization & IDOR | Bookings, events, check-in | Server-side `requireUser` and `requireRole` guards plus ownership checks (`booking.userId === user.id`, `event.organizerId === user.id`, `event_staff` assignment for door staff) prevent cross-user access (`FORBIDDEN`), and staff accounts are restricted exclusively to check-in. |
| SQL injection | All database queries | `src/repositories/sqlite.js` uses prepared statements with `?` placeholders everywhere; zero string concatenation in SQL. |
| Concurrency races | Overselling, double-refund, duplicate scan | Single atomic SQLite `UPDATE` statements with guarded `WHERE` clauses (`sold + ? <= capacity`, `status = 'pending'`, `status = 'paid'`) + `CHECK (sold >= 0 AND sold <= capacity)` constraints. |
| XSS & script injection | Frontend pages | Strict `Content-Security-Policy` (`script-src 'self'`, no inline scripts) in `src/http/securityHeaders.js`; `public/js/ui.js` uses `textContent` / `createElementNS` and never `innerHTML`. |
| Clickjacking & MIME sniffing | HTTP responses | `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer` on every response. |
| Directory traversal | Static file serving | `src/http/app.js` rejects null bytes and verifies `path.resolve(publicDir, rel)` stays inside `publicDir`. |
| Brute-force & scan abuse | Login, signup, check-in endpoints | `src/lib/rateLimit.js` enforces per-IP sliding-window limits and returns `429 RATE_LIMITED` with `Retry-After`. |
| Information leakage | Error handling | Unhandled exceptions return generic `500 INTERNAL_ERROR`; stack traces never reach clients. |
