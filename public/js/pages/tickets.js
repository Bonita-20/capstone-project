import { cancelBooking, listMyBookings } from '../api.js';
import { getCurrentUser } from '../session.js';
import { clear, el, formatDate, formatPrice, renderAlert, renderNav, statusBadge } from '../ui.js';

const navContainer = document.getElementById('site-nav');
const statusArea = document.getElementById('status-area');
const bookingsList = document.getElementById('bookings-list');

renderNav(navContainer, '/tickets.html');

async function loadBookings() {
  clear(bookingsList);
  const user = getCurrentUser();
  if (!user) {
    renderAlert(statusArea, 'Please log in to view your tickets.', 'info');
    return;
  }
  if (user.role !== 'attendee') {
    renderAlert(statusArea, `Signed in as "${user.role}". Only attendee accounts hold tickets.`, 'info');
    return;
  }

  bookingsList.appendChild(el('p', { className: 'muted' }, 'Loading bookings...'));
  try {
    const bookings = await listMyBookings();
    clear(bookingsList);
    if (bookings.length === 0) {
      bookingsList.appendChild(el('p', { className: 'muted' }, 'No bookings yet.'));
      return;
    }
    for (const b of bookings) {
      const actions = [];
      if (b.status === 'pending') {
        actions.push(
          el('a', { href: `/event.html?id=${encodeURIComponent(b.eventId)}&booking=${encodeURIComponent(b.reference)}`, className: 'btn btn-sm' }, 'Pay now'),
          el(
            'button',
            {
              type: 'button',
              className: 'btn-danger btn-sm',
              onClick: async () => {
                await cancelBooking(b.reference);
                await loadBookings();
              },
            },
            'Cancel',
          ),
        );
      }
      bookingsList.appendChild(
        el('article', { className: 'card stack' }, [
          el('div', { className: 'row-between' }, [
            el('h3', {}, `${b.eventTitle || 'Event'} — ${b.tierName || 'Tier'}`),
            statusBadge(b.status),
          ]),
          el('p', {}, `Ref: ${b.reference} · ${b.quantity} ticket(s) · ${formatPrice(b.totalCents)} · ${formatDate(b.eventStartsAt)}`),
          actions.length > 0 ? el('div', { className: 'row-gap' }, actions) : null,
        ]),
      );
    }
  } catch (err) {
    clear(bookingsList);
    renderAlert(statusArea, err.message, 'error');
  }
}

loadBookings();
