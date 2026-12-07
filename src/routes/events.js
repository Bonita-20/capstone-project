import { DomainError } from '../domain/errors.js';

function requireHeaderUserId(req) {
  const userId = req.headers['x-user-id'];
  if (typeof userId !== 'string' || userId.trim() === '') {
    throw new DomainError('UNAUTHENTICATED', 'x-user-id header is required');
  }
  return userId.trim();
}

export function registerEventRoutes(router, { eventService }) {
  router.get('/api/events', async (ctx) => {
    const query = ctx.url.searchParams;
    const criteria = {
      q: query.get('q') ?? undefined,
      city: query.get('city') ?? undefined,
      from: query.get('from') ?? undefined,
      to: query.get('to') ?? undefined,
      maxPriceCents: query.get('maxPriceCents') ?? undefined,
      onlyAvailable: query.get('onlyAvailable') ?? undefined,
    };
    const sortBy = query.get('sortBy') ?? 'date';
    const events = await eventService.searchPublishedEvents({ criteria, sortBy });
    ctx.sendJson(200, { events });
  });

  router.get('/api/events/:id', async (ctx) => {
    const userId = ctx.req.headers['x-user-id'];
    const requester = userId ? { id: String(userId).trim() } : null;
    const event = await eventService.getEvent({ eventId: ctx.params.id, requester });
    ctx.sendJson(200, { event });
  });

  router.post('/api/events', async (ctx) => {
    const organizerId = requireHeaderUserId(ctx.req);
    const body = await ctx.readJson();
    const event = await eventService.createEvent({
      organizerId,
      title: body.title,
      city: body.city,
      venue: body.venue,
      startsAt: body.startsAt,
    });
    ctx.sendJson(201, { event });
  });

  router.post('/api/events/:id/tiers', async (ctx) => {
    const organizerId = requireHeaderUserId(ctx.req);
    const body = await ctx.readJson();
    const tier = await eventService.addTier({
      eventId: ctx.params.id,
      organizerId,
      name: body.name,
      priceCents: body.priceCents,
      capacity: body.capacity,
    });
    ctx.sendJson(201, { tier });
  });

  router.post('/api/events/:id/publish', async (ctx) => {
    const organizerId = requireHeaderUserId(ctx.req);
    const event = await eventService.publishEvent({
      eventId: ctx.params.id,
      organizerId,
    });
    ctx.sendJson(200, { event });
  });

  router.post('/api/events/:id/unpublish', async (ctx) => {
    const organizerId = requireHeaderUserId(ctx.req);
    const event = await eventService.unpublishEvent({
      eventId: ctx.params.id,
      organizerId,
    });
    ctx.sendJson(200, { event });
  });
}
