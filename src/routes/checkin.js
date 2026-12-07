import { requireRole, requireUser } from '../http/guards.js';

export function registerCheckinRoutes(router, { checkinService, authGuardOptions, checkinRateLimiter }) {
  router.post('/api/checkin', async (ctx) => {
    checkinRateLimiter.check(`checkin:${ctx.clientIp}`);
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'staff');
    const body = await ctx.readJson();
    const result = await checkinService.checkIn({
      token: body.token,
      eventId: body.eventId ?? null,
      staffUser: user,
    });
    ctx.sendJson(200, result);
  });
}
