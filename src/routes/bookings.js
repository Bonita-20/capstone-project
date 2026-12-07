import { requireRole, requireUser } from '../http/guards.js';

export function registerBookingRoutes(router, { bookingService, authGuardOptions }) {
  router.get('/api/bookings', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'attendee');
    const bookings = await bookingService.listUserBookings(user.id);
    ctx.sendJson(200, { bookings });
  });

  router.get('/api/bookings/:reference', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'attendee');
    const booking = await bookingService.getBooking({
      reference: ctx.params.reference,
      userId: user.id,
    });
    ctx.sendJson(200, { booking });
  });

  router.get('/api/bookings/:reference/refund-preview', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'attendee');
    const preview = await bookingService.previewRefund({
      reference: ctx.params.reference,
      userId: user.id,
    });
    ctx.sendJson(200, preview);
  });

  router.post('/api/bookings', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'attendee');
    const body = await ctx.readJson();
    const booking = await bookingService.createBooking({
      userId: user.id,
      tierId: body.tierId,
      quantity: body.quantity,
    });
    ctx.sendJson(201, { booking });
  });

  router.post('/api/bookings/:reference/pay', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'attendee');
    const body = await ctx.readJson({ allowEmpty: true });
    const booking = await bookingService.payBooking({
      reference: ctx.params.reference,
      userId: user.id,
      cardToken: body.cardToken,
      shouldDecline: body.shouldDecline,
    });
    ctx.sendJson(200, { booking });
  });

  router.post('/api/bookings/:reference/cancel', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'attendee');
    const result = await bookingService.cancelBooking({
      reference: ctx.params.reference,
      userId: user.id,
    });
    ctx.sendJson(200, result);
  });
}
