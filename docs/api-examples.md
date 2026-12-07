# API Examples (`curl`) — Build 4 (In-Memory)

Start the server with `npm start` (`http://localhost:3000`). Until Build 7, callers identify themselves with `x-user-id`.

```bash
# 1. Health check
curl -s http://localhost:3000/health

# 2. Create draft event
curl -s -X POST http://localhost:3000/api/events \
  -H "Content-Type: application/json" \
  -H "x-user-id: org-1" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Zone Tech Park","startsAt":"2026-12-25T16:00:00.000Z"}'

# 3. Add ticket tier
curl -s -X POST http://localhost:3000/api/events/$EVENT_ID/tiers \
  -H "Content-Type: application/json" \
  -H "x-user-id: org-1" \
  -d '{"name":"General","priceCents":500000,"capacity":100}'

# 4. Publish event
curl -s -X POST http://localhost:3000/api/events/$EVENT_ID/publish \
  -H "x-user-id: org-1"

# 5. Search & sort published events
curl -s "http://localhost:3000/api/events?q=tech&city=lagos&maxPriceCents=600000&sortBy=price"

# 6. Book tickets
curl -s -X POST http://localhost:3000/api/bookings \
  -H "Content-Type: application/json" \
  -H "x-user-id: attendee-1" \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}"

# 7. Pay with mock card (or pass {"shouldDecline":true} to test decline)
curl -s -X POST http://localhost:3000/api/bookings/$BOOKING_REF/pay \
  -H "Content-Type: application/json" \
  -H "x-user-id: attendee-1" \
  -d '{"cardToken":"tok_visa_ok"}'

# 8. Cancel an unpaid booking
curl -s -X POST http://localhost:3000/api/bookings/$BOOKING_REF/cancel \
  -H "x-user-id: attendee-1"
```
