# API Examples (`curl`)

Start the server first with `npm start` (defaults to `http://localhost:3000`).

All errors use the uniform shape:
```json
{
  "error": {
    "code": "VALIDATION",
    "message": "Human-readable explanation"
  }
}
```

## 1. Health Check

```bash
curl -s http://localhost:3000/health
```

## 2. Sign up as Organizer

```bash
curl -s -X POST http://localhost:3000/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"email":"org@example.com","password":"password123","role":"organizer"}'
```

Save the returned `token` as `ORG_TOKEN`.

## 3. Create Event (Draft)

```bash
curl -s -X POST http://localhost:3000/api/events \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ORG_TOKEN" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Zone Tech Park","startsAt":"2026-12-25T16:00:00.000Z"}'
```

Save the returned `event.id` as `EVENT_ID`.

## 4. Add Ticket Tier

```bash
curl -s -X POST http://localhost:3000/api/events/$EVENT_ID/tiers \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ORG_TOKEN" \
  -d '{"name":"General","priceCents":500000,"capacity":100}'
```

Save the returned `tier.id` as `TIER_ID`.

## 5. Publish Event

```bash
curl -s -X POST http://localhost:3000/api/events/$EVENT_ID/publish \
  -H "Authorization: Bearer $ORG_TOKEN"
```

## 6. Search, Filter, and Sort Published Events

```bash
curl -s "http://localhost:3000/api/events?q=tech&city=lagos&maxPriceCents=600000&sortBy=price"
```

## 7. Sign up as Attendee

```bash
curl -s -X POST http://localhost:3000/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"email":"ada@example.com","password":"password123","role":"attendee"}'
```

Save the returned `token` as `ATTENDEE_TOKEN`.

## 8. Book Tickets

```bash
curl -s -X POST http://localhost:3000/api/bookings \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

Save `booking.reference` as `BOOKING_REF`.

## 9. Pay for Booking (Mock Payment)

Simulate a declined card (leaves booking `pending` so you can retry):
```bash
curl -s -X POST http://localhost:3000/api/bookings/$BOOKING_REF/pay \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d '{"shouldDecline":true}'
```

Pay with a valid mock card (returns confirmed booking + signed `ticketToken`):
```bash
curl -s -X POST http://localhost:3000/api/bookings/$BOOKING_REF/pay \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d '{"cardToken":"tok_visa_ok"}'
```

Save `booking.ticketToken` as `TICKET_TOKEN`.

## 10. Preview Refund & Cancel Booking

```bash
curl -s http://localhost:3000/api/bookings/$BOOKING_REF/refund-preview \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"

curl -s -X POST http://localhost:3000/api/bookings/$BOOKING_REF/cancel \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

## 11. Join Waitlist (on a sold-out tier) & Accept Offer

```bash
curl -s -X POST http://localhost:3000/api/waitlist \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":1}"

curl -s -X POST http://localhost:3000/api/waitlist/$WAITLIST_ID/accept \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

## 12. Organizer Views Own Event Bookings & Assigns Door Staff

```bash
curl -s http://localhost:3000/api/events/$EVENT_ID/bookings \
  -H "Authorization: Bearer $ORG_TOKEN"

curl -s -X POST http://localhost:3000/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"email":"door@example.com","password":"password123","role":"staff"}'

curl -s -X POST http://localhost:3000/api/events/$EVENT_ID/staff \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ORG_TOKEN" \
  -d '{"email":"door@example.com"}'
```

## 13. Staff Door Check-in (Assigned Events Only)

```bash
curl -s http://localhost:3000/api/events/assigned \
  -H "Authorization: Bearer $STAFF_TOKEN"

curl -s -X POST http://localhost:3000/api/checkin \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $STAFF_TOKEN" \
  -d "{\"token\":\"$TICKET_TOKEN\",\"eventId\":\"$EVENT_ID\"}"
```
