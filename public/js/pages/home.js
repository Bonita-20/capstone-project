import { listEvents } from '../api.js';
import { clear, el, formatDate, formatPrice, renderAlert, renderNav } from '../ui.js';

const navContainer = document.getElementById('site-nav');
const filterForm = document.getElementById('filter-form');
const resetBtn = document.getElementById('reset-filters');
const statusArea = document.getElementById('status-area');
const eventsList = document.getElementById('events-list');

renderNav(navContainer, '/index.html');

function buildFilters() {
  const formData = new FormData(filterForm);
  const filters = {
    q: formData.get('q')?.toString().trim() || undefined,
    city: formData.get('city')?.toString().trim() || undefined,
    from: formData.get('from')?.toString().trim() || undefined,
    to: formData.get('to')?.toString().trim() || undefined,
    sortBy: formData.get('sortBy')?.toString() || 'date',
    onlyAvailable: filterForm.elements.onlyAvailable.checked ? 'true' : undefined,
  };

  const maxPriceNaira = formData.get('maxPrice')?.toString().trim();
  if (maxPriceNaira) {
    const num = Number(maxPriceNaira);
    if (!Number.isFinite(num) || num < 0 || !Number.isInteger(num)) {
      throw new Error('Max price must be a non-negative whole Naira amount');
    }
    filters.maxPriceCents = num * 100;
  }

  return filters;
}

function renderEventCard(event) {
  const availabilityBadge =
    event.seatsLeft > 0
      ? el('span', { className: 'badge badge-success' }, `${event.seatsLeft} seats left`)
      : el('span', { className: 'badge badge-danger' }, 'Sold out');

  return el('article', { className: 'card event-card' }, [
    el('div', {}, [
      el('div', { className: 'row-between' }, [
        el('h2', {}, event.title),
        availabilityBadge,
      ]),
      el('ul', { className: 'meta-list mt-1' }, [
        el('li', {}, `${event.city} · ${event.venue}`),
        el('li', {}, formatDate(event.startsAt)),
      ]),
    ]),
    el('div', { className: 'row-between mt-2' }, [
      el(
        'span',
        { className: 'price-tag' },
        event.minPriceCents !== null ? `From ${formatPrice(event.minPriceCents)}` : 'No tiers yet',
      ),
      el('a', { href: `/event.html?id=${encodeURIComponent(event.id)}`, className: 'btn btn-sm' }, 'View & Book'),
    ]),
  ]);
}

async function loadEvents() {
  clear(statusArea);
  clear(eventsList);
  eventsList.appendChild(el('p', { className: 'muted' }, 'Loading events...'));

  let filters;
  try {
    filters = buildFilters();
  } catch (err) {
    clear(eventsList);
    renderAlert(statusArea, err.message, 'error');
    return;
  }

  try {
    const events = await listEvents(filters);
    clear(eventsList);
    if (events.length === 0) {
      eventsList.appendChild(
        el('div', { className: 'card' }, 'No published events match your filters.'),
      );
      return;
    }
    for (const event of events) {
      eventsList.appendChild(renderEventCard(event));
    }
  } catch (err) {
    clear(eventsList);
    renderAlert(statusArea, err.message || 'Could not load events.', 'error');
  }
}

filterForm.addEventListener('submit', (e) => {
  e.preventDefault();
  loadEvents();
});

resetBtn.addEventListener('click', () => {
  filterForm.reset();
  loadEvents();
});

loadEvents();
