import { createBooking, getBooking, getEvent, joinWaitlist, pay } from '../api.js';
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
const eventDetail = document.getElementById('event-detail');
const checkoutSection = document.getElementById('checkout-section');

renderNav(navContainer, '/index.html');

const params = new URLSearchParams(window.location.search);
const eventId = params.get('id');
const resumeRef = params.get('booking');

let currentEvent = null;
let activeBooking = null;
let countdownTimer = null;

function stopCountdown() {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

function renderCheckout(booking) {
  stopCountdown();
  activeBooking = booking;
  checkoutSection.classList.remove('hidden');
  clear(checkoutSection);

  if (booking.status === 'paid') {
    checkoutSection.appendChild(
      el('div', { className: 'stack' }, [
        el('div', { className: 'row-between' }, [
          el('h2', {}, 'Booking Confirmed!'),
          statusBadge('paid'),
        ]),
        el('p', {}, [
          'Reference code: ',
          el('strong', { className: 'mono' }, booking.reference),
        ]),
        el(
          'p',
          {},
          `${booking.quantity} × ${booking.tierName || 'Ticket'} — Total paid: ${formatPrice(booking.totalCents)}`,
        ),
        el('div', { className: 'row-gap' }, [
          el('a', { href: '/tickets.html', className: 'btn' }, 'View QR Code in My Tickets'),
          el('a', { href: '/index.html', className: 'btn btn-secondary' }, 'Browse more events'),
        ]),
      ]),
    );
    return;
  }

  const payStatusArea = el('div');
  const countdownEl = el('span', { className: 'countdown' }, formatCountdown(booking.expiresAt));
  const cardSelect = el('select', { id: 'mock-card-select', name: 'cardMode' }, [
    el('option', { value: 'ok' }, 'Valid mock card (succeeds)'),
    el('option', { value: 'decline' }, 'Declined mock card (test failure & retry)'),
  ]);
  const payBtn = el('button', { type: 'submit' }, `Pay ${formatPrice(booking.totalCents)}`);

  const updateTick = () => {
    const label = formatCountdown(booking.expiresAt);
    countdownEl.textContent = label;
    if (label === 'Expired') {
      stopCountdown();
      payBtn.disabled = true;
      renderAlert(payStatusArea, 'Your seat hold has expired. Please create a new booking.', 'warning');
    }
  };
  countdownTimer = setInterval(updateTick, 1000);

  const form = el(
    'form',
    {
      className: 'stack',
      onSubmit: async (e) => {
        e.preventDefault();
        clear(payStatusArea);
        payBtn.disabled = true;
        payBtn.textContent = 'Processing payment...';

        const shouldDecline = cardSelect.value === 'decline';
        try {
          const paidBooking = await pay(booking.reference, {
            cardToken: shouldDecline ? 'tok_decline' : 'tok_visa_ok',
            shouldDecline,
          });
          renderCheckout(paidBooking);
          if (currentEvent) {
            await loadEvent(currentEvent.id);
          }
        } catch (err) {
          payBtn.disabled = false;
          payBtn.textContent = `Pay ${formatPrice(booking.totalCents)}`;
          renderAlert(payStatusArea, `${err.message} (You can try again.)`, 'error');
        }
      },
    },
    [
      el('div', { className: 'field' }, [
        el('label', { for: 'mock-card-select' }, 'Mock payment method (no real card numbers)'),
        cardSelect,
      ]),
      el('div', { className: 'row-gap' }, [payBtn]),
    ],
  );

  checkoutSection.appendChild(
    el('div', { className: 'stack' }, [
      el('div', { className: 'row-between' }, [
        el('h2', {}, 'Checkout'),
        statusBadge(booking.status),
      ]),
      el('p', {}, [
        'Reference: ',
        el('strong', { className: 'mono' }, booking.reference),
        ` · ${booking.quantity} × ${booking.tierName || 'Ticket'} (${formatPrice(booking.totalCents)})`,
      ]),
      el('p', {}, ['Seats held for: ', countdownEl]),
      payStatusArea,
      form,
    ]),
  );
}

function renderTierRow(tier) {
  const soldOut = tier.seatsLeft <= 0;
  const maxQty = Math.min(10, tier.seatsLeft);
  const qtyId = `qty-${tier.id}`;

  const qtyInput = el('input', {
    id: qtyId,
    type: 'number',
    className: 'qty-input',
    min: '1',
    max: String(Math.max(1, maxQty)),
    value: '1',
    disabled: soldOut,
  });

  const bookBtn = el(
    'button',
    {
      type: 'button',
      disabled: soldOut,
      onClick: async () => {
        clear(statusArea);
        if (!getCurrentUser()) {
          window.location.href = `/login.html?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
          return;
        }
        const qty = Number(qtyInput.value);
        if (!Number.isInteger(qty) || qty < 1 || qty > maxQty) {
          renderAlert(statusArea, `Quantity must be a whole number between 1 and ${maxQty}.`, 'error');
          return;
        }
        bookBtn.disabled = true;
        bookBtn.textContent = 'Reserving...';
        try {
          const booking = await createBooking({ tierId: tier.id, quantity: qty });
          renderCheckout(booking);
          await loadEvent(currentEvent.id);
          checkoutSection.scrollIntoView({ behavior: 'smooth' });
        } catch (err) {
          bookBtn.disabled = false;
          bookBtn.textContent = 'Book seats';
          renderAlert(statusArea, err.message, 'error');
        }
      },
    },
    soldOut ? 'Sold out' : 'Book seats',
  );

  const controls = [
    el('label', { for: qtyId }, 'Qty'),
    qtyInput,
    bookBtn,
  ];

  if (soldOut) {
    const waitlistBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn-secondary',
        onClick: async () => {
          clear(statusArea);
          if (!getCurrentUser()) {
            window.location.href = `/login.html?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
            return;
          }
          waitlistBtn.disabled = true;
          waitlistBtn.textContent = 'Joining...';
          try {
            const entry = await joinWaitlist({ tierId: tier.id, quantity: 1 });
            renderAlert(
              statusArea,
              `You joined the waitlist for "${tier.name}" at position #${entry.position}. Check My Tickets for offers.`,
              'success',
            );
            waitlistBtn.textContent = 'On waitlist';
          } catch (err) {
            waitlistBtn.disabled = false;
            waitlistBtn.textContent = 'Join waitlist';
            renderAlert(statusArea, err.message, 'error');
          }
        },
      },
      'Join waitlist',
    );
    controls.push(waitlistBtn);
  }

  return el('div', { className: 'tier-row' }, [
    el('div', {}, [
      el('div', { className: 'row-gap' }, [
        el('h3', {}, tier.name),
        soldOut
          ? el('span', { className: 'badge badge-danger' }, 'Sold out')
          : el('span', { className: 'badge badge-success' }, `${tier.seatsLeft} / ${tier.capacity} left`),
      ]),
      el('p', { className: 'price-tag mt-1' }, formatPrice(tier.priceCents)),
    ]),
    el('div', { className: 'tier-controls' }, controls),
  ]);
}

async function loadEvent(id) {
  clear(eventDetail);
  eventDetail.appendChild(el('p', { className: 'muted' }, 'Loading event...'));

  try {
    const event = await getEvent(id);
    currentEvent = event;
    document.title = `${event.title} — TixBox`;
    clear(eventDetail);

    eventDetail.appendChild(
      el('div', { className: 'card' }, [
        el('h1', {}, event.title),
        el('ul', { className: 'meta-list mt-1' }, [
          el('li', {}, `Location: ${event.venue}, ${event.city}`),
          el('li', {}, `Starts: ${formatDate(event.startsAt)}`),
        ]),
      ]),
    );

    const tiersSection = el('div', { className: 'stack' }, [
      el('h2', {}, 'Ticket Tiers'),
      ...(event.tiers.length > 0
        ? event.tiers.map(renderTierRow)
        : [el('p', { className: 'muted' }, 'No ticket tiers are available yet.')]),
    ]);
    eventDetail.appendChild(tiersSection);
  } catch (err) {
    clear(eventDetail);
    renderAlert(statusArea, err.message || 'Could not load event.', 'error');
  }
}

async function init() {
  if (resumeRef && getCurrentUser()) {
    try {
      const booking = await getBooking(resumeRef);
      renderCheckout(booking);
      if (!eventId && booking.eventId) {
        await loadEvent(booking.eventId);
        return;
      }
    } catch (err) {
      renderAlert(statusArea, err.message, 'error');
    }
  }

  if (!eventId) {
    renderAlert(statusArea, 'Missing event id in URL.', 'error');
    return;
  }

  await loadEvent(eventId);
}

init();
