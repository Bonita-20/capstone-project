import { createBooking, getEvent, pay } from '../api.js';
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

let currentEvent = null;
let countdownTimer = null;

function renderCheckout(booking) {
  if (countdownTimer) clearInterval(countdownTimer);
  checkoutSection.classList.remove('hidden');
  clear(checkoutSection);

  if (booking.status === 'paid') {
    checkoutSection.appendChild(
      el('div', { className: 'stack' }, [
        el('div', { className: 'row-between' }, [
          el('h2', {}, 'Booking Confirmed!'),
          statusBadge('paid'),
        ]),
        el('p', {}, ['Reference code: ', el('strong', { className: 'mono' }, booking.reference)]),
        el('p', {}, `${booking.quantity} × ${booking.tierName} — Paid ${formatPrice(booking.totalCents)}`),
      ]),
    );
    return;
  }

  const payStatus = el('div');
  const countdownEl = el('span', { className: 'countdown' }, formatCountdown(booking.expiresAt));
  const cardSelect = el('select', { id: 'mock-card-select' }, [
    el('option', { value: 'ok' }, 'Valid mock card (succeeds)'),
    el('option', { value: 'decline' }, 'Declined mock card (test error & retry)'),
  ]);
  const payBtn = el('button', { type: 'submit' }, `Pay ${formatPrice(booking.totalCents)}`);

  countdownTimer = setInterval(() => {
    countdownEl.textContent = formatCountdown(booking.expiresAt);
  }, 1000);

  const form = el(
    'form',
    {
      className: 'stack',
      onSubmit: async (e) => {
        e.preventDefault();
        clear(payStatus);
        payBtn.disabled = true;
        try {
          const paid = await pay(booking.reference, {
            shouldDecline: cardSelect.value === 'decline',
          });
          renderCheckout(paid);
        } catch (err) {
          payBtn.disabled = false;
          renderAlert(payStatus, `${err.message} Try again.`, 'error');
        }
      },
    },
    [
      el('div', { className: 'field' }, [
        el('label', { for: 'mock-card-select' }, 'Mock payment method'),
        cardSelect,
      ]),
      payBtn,
    ],
  );

  checkoutSection.appendChild(
    el('div', { className: 'stack' }, [
      el('h2', {}, 'Checkout'),
      el('p', {}, ['Seats held for: ', countdownEl]),
      payStatus,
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
        const qty = Number(qtyInput.value);
        if (!Number.isInteger(qty) || qty < 1 || qty > maxQty) {
          renderAlert(statusArea, `Choose between 1 and ${maxQty} tickets.`, 'error');
          return;
        }
        try {
          const booking = await createBooking({ tierId: tier.id, quantity: qty });
          renderCheckout(booking);
          await loadEvent(currentEvent.id);
        } catch (err) {
          renderAlert(statusArea, err.message, 'error');
        }
      },
    },
    soldOut ? 'Sold out' : 'Book seats',
  );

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
    el('div', { className: 'tier-controls' }, [
      el('label', { for: qtyId }, 'Qty'),
      qtyInput,
      bookBtn,
    ]),
  ]);
}

async function loadEvent(id) {
  clear(eventDetail);
  try {
    const event = await getEvent(id);
    currentEvent = event;
    eventDetail.appendChild(
      el('div', { className: 'card' }, [
        el('h1', {}, event.title),
        el('p', { className: 'muted' }, `${event.venue}, ${event.city} · ${formatDate(event.startsAt)}`),
      ]),
    );
    eventDetail.appendChild(
      el('div', { className: 'stack' }, [
        el('h2', {}, 'Ticket Tiers'),
        ...event.tiers.map(renderTierRow),
      ]),
    );
  } catch (err) {
    renderAlert(statusArea, err.message, 'error');
  }
}

if (eventId) {
  loadEvent(eventId);
} else {
  renderAlert(statusArea, 'Missing event id.', 'error');
}
