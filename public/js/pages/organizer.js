import {
  addTier,
  assignEventStaff,
  createEvent,
  listEventBookings,
  listEventStaff,
  listOrganizerEvents,
  publishEvent,
  unassignEventStaff,
  unpublishEvent,
  updateEvent,
} from '../api.js';
import { getCurrentUser } from '../session.js';
import { clear, el, formatDate, formatPrice, renderAlert, renderNav, statusBadge } from '../ui.js';

const navContainer = document.getElementById('site-nav');
const statusArea = document.getElementById('status-area');
const workspace = document.getElementById('organizer-workspace');
const createEventForm = document.getElementById('create-event-form');
const organizerEvents = document.getElementById('organizer-events');

renderNav(navContainer, '/organizer.html');

function toDateTimeLocal(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderOrganizerEventCard(event) {
  const cardNotice = el('div');

  // 1. Add tier form
  const tierNameId = `tier-name-${event.id}`;
  const tierPriceId = `tier-price-${event.id}`;
  const tierCapId = `tier-cap-${event.id}`;

  const tierForm = el(
    'form',
    {
      className: 'filters-bar mt-2',
      onSubmit: async (e) => {
        e.preventDefault();
        clear(cardNotice);
        const fd = new FormData(tierForm);
        const name = fd.get('name').toString().trim();
        const priceNaira = Number(fd.get('priceNaira'));
        const capacity = Number(fd.get('capacity'));

        if (!Number.isFinite(priceNaira) || priceNaira < 0) {
          renderAlert(cardNotice, 'Price must be a non-negative number.', 'error');
          return;
        }
        const priceCents = Math.round(priceNaira * 100);

        try {
          await addTier(event.id, { name, priceCents, capacity });
          renderAlert(statusArea, `Added tier "${name}" to "${event.title}".`, 'success');
          await loadEvents();
        } catch (err) {
          renderAlert(cardNotice, err.message, 'error');
        }
      },
    },
    [
      el('div', { className: 'field' }, [
        el('label', { for: tierNameId }, 'Tier name'),
        el('input', { id: tierNameId, name: 'name', type: 'text', required: true, placeholder: 'General / VIP' }),
      ]),
      el('div', { className: 'field' }, [
        el('label', { for: tierPriceId }, 'Price (₦)'),
        el('input', { id: tierPriceId, name: 'priceNaira', type: 'number', min: '0', step: '1', required: true }),
      ]),
      el('div', { className: 'field' }, [
        el('label', { for: tierCapId }, 'Capacity'),
        el('input', { id: tierCapId, name: 'capacity', type: 'number', min: '1', step: '1', required: true }),
      ]),
      el('button', { type: 'submit', className: 'btn-secondary' }, 'Add tier'),
    ],
  );

  // 2. Collapsible edit event panel
  const editPanel = el('div', { className: 'hidden' });
  const editTitleId = `edit-title-${event.id}`;
  const editCityId = `edit-city-${event.id}`;
  const editVenueId = `edit-venue-${event.id}`;
  const editDateId = `edit-date-${event.id}`;

  const editForm = el(
    'form',
    {
      className: 'stack mt-1',
      onSubmit: async (e) => {
        e.preventDefault();
        clear(cardNotice);
        const fd = new FormData(editForm);
        try {
          await updateEvent(event.id, {
            title: fd.get('title').toString().trim(),
            city: fd.get('city').toString().trim(),
            venue: fd.get('venue').toString().trim(),
            startsAt: new Date(fd.get('startsAt').toString()).toISOString(),
          });
          renderAlert(statusArea, `Updated "${fd.get('title').toString().trim()}".`, 'success');
          await loadEvents();
        } catch (err) {
          renderAlert(cardNotice, err.message, 'error');
        }
      },
    },
    [
      el('div', { className: 'grid grid-2' }, [
        el('div', { className: 'field' }, [
          el('label', { for: editTitleId }, 'Title'),
          el('input', { id: editTitleId, name: 'title', type: 'text', required: true, value: event.title }),
        ]),
        el('div', { className: 'field' }, [
          el('label', { for: editCityId }, 'City'),
          el('input', { id: editCityId, name: 'city', type: 'text', required: true, value: event.city }),
        ]),
        el('div', { className: 'field' }, [
          el('label', { for: editVenueId }, 'Venue'),
          el('input', { id: editVenueId, name: 'venue', type: 'text', required: true, value: event.venue }),
        ]),
        el('div', { className: 'field' }, [
          el('label', { for: editDateId }, 'Date & time'),
          el('input', {
            id: editDateId,
            name: 'startsAt',
            type: 'datetime-local',
            required: true,
            value: toDateTimeLocal(event.startsAt),
          }),
        ]),
      ]),
      el('div', { className: 'row-gap' }, [
        el('button', { type: 'submit', className: 'btn-sm' }, 'Save changes'),
        el(
          'button',
          {
            type: 'button',
            className: 'btn-secondary btn-sm',
            onClick: () => editPanel.classList.add('hidden'),
          },
          'Cancel',
        ),
      ]),
    ],
  );
  editPanel.appendChild(editForm);

  // 3. Collapsible bookings panel (organizer sees bookings for their own events only)
  const bookingsPanel = el('div', { className: 'hidden stack' });
  let bookingsLoaded = false;

  async function refreshBookingsPanel() {
    clear(bookingsPanel);
    bookingsPanel.appendChild(el('p', { className: 'muted' }, 'Loading bookings...'));
    try {
      const bookings = await listEventBookings(event.id);
      bookingsLoaded = true;
      clear(bookingsPanel);
      bookingsPanel.appendChild(el('h3', {}, `Bookings (${bookings.length})`));
      if (bookings.length === 0) {
        bookingsPanel.appendChild(el('p', { className: 'muted' }, 'No bookings for this event yet.'));
        return;
      }
      for (const b of bookings) {
        bookingsPanel.appendChild(
          el('div', { className: 'tier-row' }, [
            el('div', {}, [
              el('div', { className: 'row-gap' }, [
                el('strong', { className: 'mono' }, b.reference),
                statusBadge(b.status),
              ]),
              el(
                'p',
                { className: 'muted' },
                `${b.attendeeEmail || 'Attendee'} · ${b.quantity} × ${b.tierName || 'Tier'} · ${formatPrice(b.totalCents)}`,
              ),
            ]),
            el('span', { className: 'muted' }, formatDate(b.createdAt)),
          ]),
        );
      }
    } catch (err) {
      clear(bookingsPanel);
      renderAlert(bookingsPanel, err.message, 'error');
    }
  }

  // 4. Collapsible door staff panel (assign staff to this event)
  const staffPanel = el('div', { className: 'hidden stack' });
  const staffListContainer = el('div', { className: 'stack' });
  const staffEmailId = `staff-email-${event.id}`;
  let staffLoaded = false;

  async function refreshStaffPanel() {
    clear(staffListContainer);
    staffListContainer.appendChild(el('p', { className: 'muted' }, 'Loading assigned staff...'));
    try {
      const staff = await listEventStaff(event.id);
      staffLoaded = true;
      clear(staffListContainer);
      if (staff.length === 0) {
        staffListContainer.appendChild(
          el('p', { className: 'muted' }, 'No door staff assigned to this event yet.'),
        );
        return;
      }
      for (const member of staff) {
        staffListContainer.appendChild(
          el('div', { className: 'tier-row' }, [
            el('span', {}, member.email),
            el(
              'button',
              {
                type: 'button',
                className: 'btn-secondary btn-sm',
                onClick: async () => {
                  clear(cardNotice);
                  try {
                    await unassignEventStaff(event.id, member.id);
                    await refreshStaffPanel();
                  } catch (err) {
                    renderAlert(cardNotice, err.message, 'error');
                  }
                },
              },
              'Remove',
            ),
          ]),
        );
      }
    } catch (err) {
      clear(staffListContainer);
      renderAlert(staffListContainer, err.message, 'error');
    }
  }

  const assignStaffForm = el(
    'form',
    {
      className: 'row-gap',
      onSubmit: async (e) => {
        e.preventDefault();
        clear(cardNotice);
        const fd = new FormData(assignStaffForm);
        const email = fd.get('email').toString().trim();
        try {
          await assignEventStaff(event.id, email);
          assignStaffForm.reset();
          await refreshStaffPanel();
        } catch (err) {
          renderAlert(cardNotice, err.message, 'error');
        }
      },
    },
    [
      el('div', { className: 'field' }, [
        el('label', { for: staffEmailId }, 'Assign staff by email'),
        el('input', {
          id: staffEmailId,
          name: 'email',
          type: 'email',
          required: true,
          placeholder: 'staff@tixbox.local',
        }),
      ]),
      el('button', { type: 'submit', className: 'btn-secondary btn-sm' }, 'Assign staff'),
    ],
  );

  staffPanel.appendChild(el('h3', {}, 'Assigned Door Staff'));
  staffPanel.appendChild(staffListContainer);
  staffPanel.appendChild(assignStaffForm);

  // 5. Action buttons
  const publishBtn = el(
    'button',
    {
      type: 'button',
      className: event.published ? 'btn-secondary btn-sm' : 'btn-sm',
      onClick: async () => {
        clear(statusArea);
        publishBtn.disabled = true;
        try {
          if (event.published) {
            await unpublishEvent(event.id);
            renderAlert(statusArea, `"${event.title}" is now unpublished (draft).`, 'info');
          } else {
            await publishEvent(event.id);
            renderAlert(statusArea, `"${event.title}" is now live and published!`, 'success');
          }
          await loadEvents();
        } catch (err) {
          publishBtn.disabled = false;
          renderAlert(statusArea, err.message, 'error');
        }
      },
    },
    event.published ? 'Unpublish' : 'Publish event',
  );

  const editToggleBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn-secondary btn-sm',
      onClick: () => editPanel.classList.toggle('hidden'),
    },
    'Edit details',
  );

  const bookingsToggleBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn-secondary btn-sm',
      onClick: async () => {
        const wasHidden = bookingsPanel.classList.toggle('hidden');
        if (!wasHidden && !bookingsLoaded) {
          await refreshBookingsPanel();
        }
      },
    },
    'Bookings',
  );

  const staffToggleBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn-secondary btn-sm',
      onClick: async () => {
        const wasHidden = staffPanel.classList.toggle('hidden');
        if (!wasHidden && !staffLoaded) {
          await refreshStaffPanel();
        }
      },
    },
    'Door staff',
  );

  const tierList =
    event.tiers.length > 0
      ? el(
          'ul',
          { className: 'meta-list mt-1' },
          event.tiers.map((t) =>
            el('li', {}, `${t.name}: ${formatPrice(t.priceCents)} — ${t.sold}/${t.capacity} sold (${t.seatsLeft} left)`),
          ),
        )
      : el('p', { className: 'muted mt-1' }, 'Add at least one ticket tier before publishing.');

  return el('article', { className: 'card stack' }, [
    el('div', { className: 'row-between' }, [
      el('div', {}, [
        el('div', { className: 'row-gap' }, [
          el('h3', {}, event.title),
          event.published
            ? el('span', { className: 'badge badge-success' }, 'Published')
            : el('span', { className: 'badge badge-neutral' }, 'Draft'),
        ]),
        el('p', { className: 'muted' }, `${event.venue}, ${event.city} · ${formatDate(event.startsAt)}`),
      ]),
      el('div', { className: 'row-gap' }, [
        publishBtn,
        editToggleBtn,
        bookingsToggleBtn,
        staffToggleBtn,
        event.published
          ? el('a', { href: `/event.html?id=${encodeURIComponent(event.id)}`, className: 'btn btn-secondary btn-sm' }, 'Public page')
          : null,
      ]),
    ]),
    tierList,
    cardNotice,
    editPanel,
    bookingsPanel,
    staffPanel,
    tierForm,
  ]);
}

async function loadEvents() {
  clear(organizerEvents);
  organizerEvents.appendChild(el('p', { className: 'muted' }, 'Loading your events...'));

  try {
    const events = await listOrganizerEvents();
    clear(organizerEvents);
    if (events.length === 0) {
      organizerEvents.appendChild(el('p', { className: 'muted' }, 'You have not created any events yet.'));
      return;
    }
    for (const event of events) {
      organizerEvents.appendChild(renderOrganizerEventCard(event));
    }
  } catch (err) {
    clear(organizerEvents);
    renderAlert(statusArea, err.message, 'error');
  }
}

createEventForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clear(statusArea);
  const submitBtn = document.getElementById('create-event-btn');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Creating...';

  try {
    const fd = new FormData(createEventForm);
    const localDate = fd.get('startsAt').toString();
    const isoDate = new Date(localDate).toISOString();

    await createEvent({
      title: fd.get('title').toString().trim(),
      city: fd.get('city').toString().trim(),
      venue: fd.get('venue').toString().trim(),
      startsAt: isoDate,
    });
    createEventForm.reset();
    renderAlert(statusArea, 'Draft event created! Add a tier below and publish when ready.', 'success');
    await loadEvents();
  } catch (err) {
    renderAlert(statusArea, err.message, 'error');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Create draft event';
  }
});

const user = getCurrentUser();
if (!user) {
  renderAlert(statusArea, 'Please log in with an organizer account to manage events.', 'info');
} else if (user.role !== 'organizer') {
  renderAlert(
    statusArea,
    `You are signed in as "${user.role}". Only organizer accounts can create and manage events.`,
    'error',
  );
} else {
  workspace.classList.remove('hidden');
  loadEvents();
}
