import {
  acceptWaitlistOffer,
  cancelBooking,
  listMyBookings,
  listMyWaitlist,
  previewRefund,
} from '../api.js';
import { renderQrSvg } from '../qr.js';
import { getCurrentUser } from '../session.js';
import {
  clear,
  el,
  formatCountdown,
  formatDate,
  formatPrice,
  renderAlert,
  renderNav,
  statusBadge,
} from '../ui.js';

const navContainer = document.getElementById('site-nav');
const statusArea = document.getElementById('status-area');
const waitlistList = document.getElementById('waitlist-list');
const bookingsList = document.getElementById('bookings-list');

renderNav(navContainer, '/tickets.html');

const activeTimers = [];

function clearTimers() {
  while (activeTimers.length > 0) {
    clearInterval(activeTimers.pop());
  }
}

function renderWaitlistCard(entry) {
  const details = [
    el('div', { className: 'row-between' }, [
      el('h3', {}, `${entry.eventTitle || 'Event'} — ${entry.tierName || 'Tier'}`),
      statusBadge(entry.status),
    ]),
    el('p', { className: 'muted' }, `Position #${entry.position} · Qty: ${entry.quantity}`),
  ];

  if (entry.status === 'offered' && entry.offerExpiresAt) {
    const timerSpan = el('span', { className: 'countdown' }, formatCountdown(entry.offerExpiresAt));
    const acceptBtn = el(
      'button',
      {
        type: 'button',
        onClick: async () => {
          clear(statusArea);
          acceptBtn.disabled = true;
          acceptBtn.textContent = 'Accepting...';
          try {
            const { booking } = await acceptWaitlistOffer(entry.id);
            window.location.href = `/event.html?id=${encodeURIComponent(booking.eventId)}&booking=${encodeURIComponent(booking.reference)}`;
          } catch (err) {
            acceptBtn.disabled = false;
            acceptBtn.textContent = 'Accept offer';
            renderAlert(statusArea, err.message, 'error');
            await loadAll();
          }
        },
      },
      'Accept offer',
    );

    const timer = setInterval(() => {
      const text = formatCountdown(entry.offerExpiresAt);
      timerSpan.textContent = text;
      if (text === 'Expired') {
        acceptBtn.disabled = true;
        clearInterval(timer);
      }
    }, 1000);
    activeTimers.push(timer);

    details.push(
      el('div', { className: 'row-between mt-1' }, [
        el('p', {}, ['Offer expires in: ', timerSpan]),
        acceptBtn,
      ]),
    );
  }

  return el('article', { className: 'card stack' }, details);
}

function renderBookingCard(booking) {
  const confirmContainer = el('div');

  const actions = [];
  if (booking.status === 'pending') {
    const countdown = el('span', { className: 'countdown' }, formatCountdown(booking.expiresAt));
    const timer = setInterval(() => {
      countdown.textContent = formatCountdown(booking.expiresAt);
    }, 1000);
    activeTimers.push(timer);

    actions.push(
      el('span', { className: 'muted' }, ['Hold expires: ', countdown]),
      el(
        'a',
        {
          href: `/event.html?id=${encodeURIComponent(booking.eventId)}&booking=${encodeURIComponent(booking.reference)}`,
          className: 'btn btn-sm',
        },
        'Pay now',
      ),
    );
  }

  if (booking.status === 'pending' || booking.status === 'paid') {
    const cancelBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn-danger btn-sm',
        onClick: async () => {
          clear(confirmContainer);
          cancelBtn.disabled = true;
          try {
            const preview = await previewRefund(booking.reference);
            const message =
              booking.status === 'paid'
                ? `Cancelling now refunds ${formatPrice(preview.refundCents)} (${preview.percent}% of ${formatPrice(preview.totalCents)}).`
                : 'Cancelling this unpaid booking releases your held seats immediately.';

            confirmContainer.appendChild(
              el('div', { className: 'refund-confirm-box stack' }, [
                el('p', {}, message),
                el('div', { className: 'row-gap' }, [
                  el(
                    'button',
                    {
                      type: 'button',
                      className: 'btn-danger btn-sm',
                      onClick: async () => {
                        clear(statusArea);
                        try {
                          const res = await cancelBooking(booking.reference);
                          renderAlert(
                            statusArea,
                            res.refundCents > 0
                              ? `Booking ${booking.reference} refunded (${formatPrice(res.refundCents)}).`
                              : `Booking ${booking.reference} cancelled.`,
                            'success',
                          );
                          await loadAll();
                        } catch (err) {
                          renderAlert(statusArea, err.message, 'error');
                        }
                      },
                    },
                    'Confirm cancel',
                  ),
                  el(
                    'button',
                    {
                      type: 'button',
                      className: 'btn-secondary btn-sm',
                      onClick: () => {
                        clear(confirmContainer);
                        cancelBtn.disabled = false;
                      },
                    },
                    'Keep booking',
                  ),
                ]),
              ]),
            );
          } catch (err) {
            cancelBtn.disabled = false;
            renderAlert(statusArea, err.message, 'error');
          }
        },
      },
      booking.status === 'paid' ? 'Cancel & Refund' : 'Cancel booking',
    );
    actions.push(cancelBtn);
  }

  const children = [
    el('div', { className: 'row-between' }, [
      el('div', {}, [
        el('h3', {}, `${booking.eventTitle || 'Event'} — ${booking.tierName || 'Tier'}`),
        el(
          'p',
          { className: 'muted' },
          `${booking.eventVenue || ''}${booking.eventCity ? `, ${booking.eventCity}` : ''} · ${formatDate(booking.eventStartsAt)}`,
        ),
      ]),
      statusBadge(booking.status),
    ]),
    el('p', {}, [
      'Reference: ',
      el('strong', { className: 'mono' }, booking.reference),
      ` · ${booking.quantity} ticket(s) · Total: ${formatPrice(booking.totalCents)}`,
    ]),
  ];

  if (booking.status === 'refunded') {
    children.push(
      el('p', { className: 'muted' }, `Refunded amount: ${formatPrice(booking.refundCents)}`),
    );
  }

  if (booking.status === 'checked_in' && booking.checkedInAt) {
    children.push(
      el('p', { className: 'muted' }, `Checked in at: ${formatDate(booking.checkedInAt)}`),
    );
  }

  // Render QR code for every paid booking
  if (booking.status === 'paid' && booking.ticketToken) {
    const qrSvg = renderQrSvg(booking.ticketToken, { pixelSize: 176 });
    const copyBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn-secondary btn-sm',
        onClick: async () => {
          try {
            await navigator.clipboard.writeText(booking.ticketToken);
            copyBtn.textContent = 'Copied!';
            setTimeout(() => {
              copyBtn.textContent = 'Copy code';
            }, 1500);
          } catch {
            copyBtn.textContent = 'Select code below';
          }
        },
      },
      'Copy code',
    );

    children.push(
      el('div', { className: 'row-gap mt-1' }, [
        el('div', { className: 'qr-box' }, [
          qrSvg,
          el('span', { className: 'muted' }, 'Show at the door'),
        ]),
        el('div', { className: 'stack' }, [
          el('p', { className: 'muted' }, 'Signed ticket code (no personal data):'),
          el('p', { className: 'mono' }, booking.ticketToken),
          el('div', {}, [copyBtn]),
        ]),
      ]),
    );
  }

  if (actions.length > 0) {
    children.push(el('div', { className: 'row-gap mt-1' }, actions));
  }

  children.push(confirmContainer);

  return el('article', { className: 'card stack' }, children);
}

async function loadAll() {
  clearTimers();
  clear(waitlistList);
  clear(bookingsList);

  const user = getCurrentUser();
  if (!user) {
    renderAlert(statusArea, 'Please log in to view your tickets and waitlist offers.', 'info');
    bookingsList.appendChild(
      el('p', {}, [el('a', { href: '/login.html?next=/tickets.html', className: 'btn' }, 'Go to Log in')]),
    );
    return;
  }
  if (user.role !== 'attendee') {
    renderAlert(
      statusArea,
      `You are signed in as "${user.role}". Only attendee accounts hold personal tickets and waitlist entries.`,
      'info',
    );
    return;
  }

  bookingsList.appendChild(el('p', { className: 'muted' }, 'Loading bookings...'));
  waitlistList.appendChild(el('p', { className: 'muted' }, 'Loading waitlist...'));

  try {
    const [bookings, waitlist] = await Promise.all([listMyBookings(), listMyWaitlist()]);

    clear(waitlistList);
    if (waitlist.length === 0) {
      waitlistList.appendChild(el('p', { className: 'muted' }, 'You have no waitlist entries.'));
    } else {
      for (const entry of waitlist) {
        waitlistList.appendChild(renderWaitlistCard(entry));
      }
    }

    clear(bookingsList);
    if (bookings.length === 0) {
      bookingsList.appendChild(
        el('div', { className: 'card' }, [
          el('p', {}, 'You have not booked any tickets yet.'),
          el('a', { href: '/index.html', className: 'btn btn-sm mt-1' }, 'Browse events'),
        ]),
      );
    } else {
      for (const booking of bookings) {
        bookingsList.appendChild(renderBookingCard(booking));
      }
    }
  } catch (err) {
    clear(bookingsList);
    clear(waitlistList);
    renderAlert(statusArea, err.message, 'error');
  }
}

loadAll();
