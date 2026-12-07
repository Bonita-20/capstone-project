import { getToken } from './session.js';

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

async function request(path, { method = 'GET', body = undefined } = {}) {
  const headers = { Accept: 'application/json' };
  const token = getToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const init = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  const response = await fetch(path, init);
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const code = data?.error?.code ?? 'REQUEST_FAILED';
    const message = data?.error?.message ?? `Request failed (${response.status})`;
    throw new ApiError(code, message, response.status);
  }

  return data;
}

export async function signup({ email, password, role }) {
  return request('/api/auth/signup', { method: 'POST', body: { email, password, role } });
}

export async function login({ email, password }) {
  return request('/api/auth/login', { method: 'POST', body: { email, password } });
}

export async function getMe() {
  return request('/api/auth/me');
}

export async function listEvents(filters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  const data = await request(qs ? `/api/events?${qs}` : '/api/events');
  return data.events;
}

export async function getEvent(eventId) {
  const data = await request(`/api/events/${encodeURIComponent(eventId)}`);
  return data.event;
}

export async function listOrganizerEvents() {
  const data = await request('/api/events/mine');
  return data.events;
}

export async function listAssignedEvents() {
  const data = await request('/api/events/assigned');
  return data.events;
}

export async function createEvent(payload) {
  const data = await request('/api/events', { method: 'POST', body: payload });
  return data.event;
}

export async function updateEvent(eventId, payload) {
  const data = await request(`/api/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    body: payload,
  });
  return data.event;
}

export async function listEventBookings(eventId) {
  const data = await request(`/api/events/${encodeURIComponent(eventId)}/bookings`);
  return data.bookings;
}

export async function listEventStaff(eventId) {
  const data = await request(`/api/events/${encodeURIComponent(eventId)}/staff`);
  return data.staff;
}

export async function assignEventStaff(eventId, email) {
  const data = await request(`/api/events/${encodeURIComponent(eventId)}/staff`, {
    method: 'POST',
    body: { email },
  });
  return data.staff;
}

export async function unassignEventStaff(eventId, staffId) {
  return request(
    `/api/events/${encodeURIComponent(eventId)}/staff/${encodeURIComponent(staffId)}`,
    { method: 'DELETE' },
  );
}

export async function addTier(eventId, payload) {
  const data = await request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: payload,
  });
  return data.tier;
}

export async function publishEvent(eventId) {
  const data = await request(`/api/events/${encodeURIComponent(eventId)}/publish`, {
    method: 'POST',
  });
  return data.event;
}

export async function unpublishEvent(eventId) {
  const data = await request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, {
    method: 'POST',
  });
  return data.event;
}

export async function createBooking({ tierId, quantity }) {
  const data = await request('/api/bookings', {
    method: 'POST',
    body: { tierId, quantity },
  });
  return data.booking;
}

export async function getBooking(reference) {
  const data = await request(`/api/bookings/${encodeURIComponent(reference)}`);
  return data.booking;
}

export async function listMyBookings() {
  const data = await request('/api/bookings');
  return data.bookings;
}

export async function pay(reference, { cardToken = 'tok_visa_ok', shouldDecline = false } = {}) {
  const data = await request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: { cardToken, shouldDecline },
  });
  return data.booking;
}

export async function previewRefund(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/refund-preview`);
}

export async function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, {
    method: 'POST',
  });
}

export async function listMyWaitlist() {
  const data = await request('/api/waitlist');
  return data.entries;
}

export async function joinWaitlist({ tierId, quantity = 1 }) {
  const data = await request('/api/waitlist', {
    method: 'POST',
    body: { tierId, quantity },
  });
  return data.entry;
}

export async function acceptWaitlistOffer(entryId) {
  return request(`/api/waitlist/${encodeURIComponent(entryId)}/accept`, {
    method: 'POST',
  });
}

export async function checkInTicket({ token, eventId = null }) {
  return request('/api/checkin', {
    method: 'POST',
    body: { token, eventId: eventId || undefined },
  });
}
