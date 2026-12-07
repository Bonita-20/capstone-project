import { requireUser } from '../http/guards.js';

export function registerAuthRoutes(router, { authService, authGuardOptions, loginRateLimiter }) {
  router.post('/api/auth/signup', async (ctx) => {
    loginRateLimiter.check(`signup:${ctx.clientIp}`);
    const body = await ctx.readJson();
    const result = await authService.signup({
      email: body.email,
      password: body.password,
      role: body.role,
    });
    ctx.sendJson(201, result);
  });

  router.post('/api/auth/login', async (ctx) => {
    loginRateLimiter.check(`login:${ctx.clientIp}`);
    const body = await ctx.readJson();
    const result = await authService.login({
      email: body.email,
      password: body.password,
    });
    ctx.sendJson(200, result);
  });

  router.get('/api/auth/me', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    const profile = await authService.getMe(user.id);
    ctx.sendJson(200, { user: profile });
  });
}
