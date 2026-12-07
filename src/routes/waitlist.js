import { requireRole, requireUser } from '../http/guards.js';

export function registerWaitlistRoutes(router, { waitlistService, authGuardOptions }) {
  router.get('/api/waitlist', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'attendee');
    const entries = await waitlistService.listUserWaitlist(user.id);
    ctx.sendJson(200, { entries });
  });

  router.post('/api/waitlist', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'attendee');
    const body = await ctx.readJson();
    const entry = await waitlistService.joinWaitlist({
      userId: user.id,
      tierId: body.tierId,
      quantity: body.quantity ?? 1,
    });
    ctx.sendJson(201, { entry });
  });

  router.post('/api/waitlist/:id/accept', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'attendee');
    const result = await waitlistService.acceptOffer({
      entryId: ctx.params.id,
      userId: user.id,
    });
    ctx.sendJson(201, result);
  });
}
