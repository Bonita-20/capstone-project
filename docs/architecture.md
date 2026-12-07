# System Architecture

## 1. Layered Architecture

```mermaid
flowchart TD
    Client["Browser UI / curl Client"]
    HTTP["HTTP Layer (src/http/app.js, router.js, guards.js, securityHeaders.js)"]
    Routes["Routes (src/routes/*.js)"]
    Services["Services (src/services/*.js) & Jobs (src/jobs/maintenance.js)"]
    Domain["Domain Rules (src/domain/*.js)"]
    Repos["Repositories (src/repositories/sqlite.js, memory.js)"]
    Lib["Utilities (src/lib/*.js: password, token, ticketToken, clock, rateLimit, payment)"]
    DB["SQLite Database (src/db/connection.js, schema.sql)"]

    Client --> HTTP
    HTTP --> Routes
    Routes --> Services
    Services --> Domain
    Services --> Repos
    Services --> Lib
    Repos --> DB
```

### Layer Responsibilities

- **HTTP Layer (`src/http/`):** Parses HTTP requests, applies security headers, authenticates bearer tokens, formats uniform JSON errors, and serves static files from `public/`; it must never contain business rules or SQL.
- **Routes (`src/routes/`):** Maps HTTP methods and URL parameters to service calls and role guards; it may not enforce business invariants or talk to the database directly.
- **Services & Jobs (`src/services/`, `src/jobs/`):** Coordinates use cases, ownership checks, payment calls, and maintenance workflows using injected repositories and domain functions; it may not import `node:http` or hardcode a concrete database implementation.
- **Domain Rules (`src/domain/`):** Implements pure business rules (state machine, refund policy, search, merge sort, validation errors, FIFO queue); it may not perform I/O, network calls, or database access.
- **Repositories (`src/repositories/`):** Executes parameterized persistence operations and atomic SQLite updates behind an async interface; it may not know about HTTP requests or user-facing formatting.
- **Utilities (`src/lib/`):** Provides focused infrastructure helpers (crypto hashing/signing, injectable clock, rate limiting, mock payment gateway); it may not depend on routes or services.

## 2. Data Model

```mermaid
erDiagram
    USERS ||--o{ EVENTS : organizes
    USERS ||--o{ BOOKINGS : places
    USERS ||--o{ WAITLIST_ENTRIES : joins
    USERS ||--o{ EVENT_STAFF : assigned_to
    EVENTS ||--|{ TICKET_TIERS : offers
    EVENTS ||--o{ EVENT_STAFF : staffed_by
    TICKET_TIERS ||--o{ BOOKINGS : reserves
    TICKET_TIERS ||--o{ WAITLIST_ENTRIES : queues

    EVENT_STAFF {
        text event_id PK,FK
        text staff_user_id PK,FK
        text assigned_at
    }

    USERS {
        text id PK
        text email UK
        text password_hash
        text role
        text created_at
    }

    EVENTS {
        text id PK
        text organizer_id FK
        text title
        text city
        text venue
        text starts_at
        int published
        text created_at
    }

    TICKET_TIERS {
        text id PK
        text event_id FK
        text name
        int price_cents
        int capacity
        int sold
    }

    BOOKINGS {
        text id PK
        text reference UK
        text event_id FK
        text tier_id FK
        text user_id FK
        int quantity
        int unit_price_cents
        int total_cents
        text status
        text expires_at
        text paid_at
        text cancelled_at
        text refunded_at
        int refund_cents
        text payment_id
        text checked_in_at
        text checked_in_by
        text created_at
    }

    WAITLIST_ENTRIES {
        text id PK
        text tier_id FK
        text event_id FK
        text user_id FK
        int quantity
        int position
        text status
        text offered_at
        text offer_expires_at
        text created_at
    }
```

## 3. Booking Life Cycle (State Machine)

`cancelled`, `refunded`, and `checked_in` are terminal states — no transition leaves them.

```mermaid
stateDiagram-v2
    [*] --> pending : createBooking (seats reserved)
    pending --> paid : payBooking (mock charge succeeds)
    pending --> cancelled : cancelBooking or hold expires (seats released)
    paid --> checked_in : staff QR check-in (atomic UPDATE)
    paid --> refunded : cancelBooking with refund > 0 (seats released)
    paid --> cancelled : cancelBooking with 0% refund (seats released)
    cancelled --> [*]
    refunded --> [*]
    checked_in --> [*]
```
