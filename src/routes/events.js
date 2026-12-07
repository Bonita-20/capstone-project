import { getOptionalUser, requireRole, requireUser } from '../http/guards.js';

export function registerEventRoutes(router, { eventService, authGuardOptions }) {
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

  router.get('/api/events/mine', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'organizer');
    const events = await eventService.listOrganizerEvents(user.id);
    ctx.sendJson(200, { events });
  });

  router.get('/api/events/assigned', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'staff');
    const events = await eventService.listAssignedEventsForStaff(user.id);
    ctx.sendJson(200, { events });
  });

  router.get('/api/events/:id', async (ctx) => {
    const requester = getOptionalUser(ctx.req, authGuardOptions);
    const event = await eventService.getEvent({
      eventId: ctx.params.id,
      requester,
    });
    ctx.sendJson(200, { event });
  });

  router.post('/api/events', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'organizer');
    const body = await ctx.readJson();
    const event = await eventService.createEvent({
      organizerId: user.id,
      title: body.title,
      city: body.city,
      venue: body.venue,
      startsAt: body.startsAt,
    });
    ctx.sendJson(201, { event });
  });

  router.patch('/api/events/:id', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'organizer');
    const body = await ctx.readJson();
    const event = await eventService.updateEvent({
      eventId: ctx.params.id,
      organizerId: user.id,
      title: body.title,
      city: body.city,
      venue: body.venue,
      startsAt: body.startsAt,
    });
    ctx.sendJson(200, { event });
  });

  router.post('/api/events/:id/tiers', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'organizer');
    const body = await ctx.readJson();
    const tier = await eventService.addTier({
      eventId: ctx.params.id,
      organizerId: user.id,
      name: body.name,
      priceCents: body.priceCents,
      capacity: body.capacity,
    });
    ctx.sendJson(201, { tier });
  });

  router.post('/api/events/:id/publish', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'organizer');
    const event = await eventService.publishEvent({
      eventId: ctx.params.id,
      organizerId: user.id,
    });
    ctx.sendJson(200, { event });
  });

  router.post('/api/events/:id/unpublish', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'organizer');
    const event = await eventService.unpublishEvent({
      eventId: ctx.params.id,
      organizerId: user.id,
    });
    ctx.sendJson(200, { event });
  });

  router.get('/api/events/:id/bookings', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'organizer');
    const bookings = await eventService.listEventBookings({
      eventId: ctx.params.id,
      organizerId: user.id,
    });
    ctx.sendJson(200, { bookings });
  });

  router.get('/api/events/:id/staff', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'organizer');
    const staff = await eventService.listEventStaff({
      eventId: ctx.params.id,
      organizerId: user.id,
    });
    ctx.sendJson(200, { staff });
  });

  router.post('/api/events/:id/staff', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'organizer');
    const body = await ctx.readJson();
    const staffMember = await eventService.assignStaff({
      eventId: ctx.params.id,
      organizerId: user.id,
      staffEmail: body.email,
    });
    ctx.sendJson(201, { staff: staffMember });
  });

  router.delete('/api/events/:id/staff/:staffId', async (ctx) => {
    const user = requireUser(ctx.req, authGuardOptions);
    requireRole(user, 'organizer');
    const result = await eventService.unassignStaff({
      eventId: ctx.params.id,
      organizerId: user.id,
      staffUserId: ctx.params.staffId,
    });
    ctx.sendJson(200, result);
  });
}
