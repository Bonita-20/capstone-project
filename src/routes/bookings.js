import { DomainError } from '../domain/errors.js';

function requireHeaderUserId(req) {
  const userId = req.headers['x-user-id'];
  if (typeof userId !== 'string' || userId.trim() === '') {
    throw new DomainError('UNAUTHENTICATED', 'x-user-id header is required');
  }
  return userId.trim();
}

export function registerBookingRoutes(router, { bookingService }) {
  router.get('/api/bookings', async (ctx) => {
    const userId = requireHeaderUserId(ctx.req);
    const bookings = await bookingService.listUserBookings(userId);
    ctx.sendJson(200, { bookings });
  });

  router.get('/api/bookings/:reference', async (ctx) => {
    const userId = requireHeaderUserId(ctx.req);
    const booking = await bookingService.getBooking({
      reference: ctx.params.reference,
      userId,
    });
    ctx.sendJson(200, { booking });
  });

  router.post('/api/bookings', async (ctx) => {
    const userId = requireHeaderUserId(ctx.req);
    const body = await ctx.readJson();
    const booking = await bookingService.createBooking({
      userId,
      tierId: body.tierId,
      quantity: body.quantity,
    });
    ctx.sendJson(201, { booking });
  });

  router.post('/api/bookings/:reference/pay', async (ctx) => {
    const userId = requireHeaderUserId(ctx.req);
    const body = await ctx.readJson({ allowEmpty: true });
    const booking = await bookingService.payBooking({
      reference: ctx.params.reference,
      userId,
      cardToken: body.cardToken,
      shouldDecline: body.shouldDecline,
    });
    ctx.sendJson(200, { booking });
  });

  router.post('/api/bookings/:reference/cancel', async (ctx) => {
    const userId = requireHeaderUserId(ctx.req);
    const result = await bookingService.cancelBooking({
      reference: ctx.params.reference,
      userId,
    });
    ctx.sendJson(200, result);
  });
}
