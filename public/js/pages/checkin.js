import { checkInTicket, listAssignedEvents } from '../api.js';
import { getCurrentUser } from '../session.js';
import { clear, el, formatDate, renderAlert, renderNav } from '../ui.js';

const navContainer = document.getElementById('site-nav');
const statusArea = document.getElementById('status-area');
const workspace = document.getElementById('checkin-workspace');
const eventSelect = document.getElementById('checkin-event');
const tokenInput = document.getElementById('checkin-token');
const checkinForm = document.getElementById('checkin-form');
const checkinResult = document.getElementById('checkin-result');
const cameraBtn = document.getElementById('camera-scan-btn');
const cameraArea = document.getElementById('camera-area');

renderNav(navContainer, '/checkin.html');

let activeStream = null;
let scanLoopId = null;

function stopCamera() {
  if (scanLoopId) {
    cancelAnimationFrame(scanLoopId);
    scanLoopId = null;
  }
  if (activeStream) {
    for (const track of activeStream.getTracks()) {
      track.stop();
    }
    activeStream = null;
  }
  clear(cameraArea);
  cameraArea.classList.add('hidden');
}

async function submitToken(token) {
  clear(checkinResult);
  const submitBtn = document.getElementById('checkin-submit');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Checking...';

  try {
    const res = await checkInTicket({
      token: token.trim(),
      eventId: eventSelect.value || null,
    });

    clear(checkinResult);
    checkinResult.appendChild(
      el('div', { className: 'alert alert-success' }, [
        el('strong', {}, 'ADMITTED'),
        el(
          'p',
          { className: 'mt-1' },
          `Reference ${res.booking.reference} · ${res.booking.eventTitle || 'Event'} (${res.booking.tierName || 'Tier'}) × ${res.booking.quantity}`,
        ),
        el('p', { className: 'muted' }, `Checked in at ${formatDate(res.checkedInAt)}`),
      ]),
    );
    tokenInput.value = '';
  } catch (err) {
    clear(checkinResult);
    checkinResult.appendChild(
      el('div', { className: 'alert alert-error' }, [
        el('strong', {}, `REJECTED (${err.code})`),
        el('p', { className: 'mt-1' }, err.message),
      ]),
    );
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Verify & Check in';
  }
}

checkinForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!tokenInput.value.trim()) return;
  submitToken(tokenInput.value);
});

if ('BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia) {
  cameraBtn.classList.remove('hidden');
  cameraBtn.addEventListener('click', async () => {
    if (activeStream) {
      stopCamera();
      cameraBtn.textContent = 'Scan with camera';
      return;
    }

    try {
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      activeStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });

      const video = el('video', { autoplay: true, playsinline: true, width: 320 });
      video.srcObject = activeStream;
      clear(cameraArea);
      cameraArea.appendChild(video);
      cameraArea.classList.remove('hidden');
      cameraBtn.textContent = 'Stop camera';

      const scanFrame = async () => {
        if (!activeStream) return;
        try {
          const barcodes = await detector.detect(video);
          if (barcodes.length > 0 && barcodes[0].rawValue) {
            const raw = barcodes[0].rawValue;
            tokenInput.value = raw;
            stopCamera();
            cameraBtn.textContent = 'Scan with camera';
            await submitToken(raw);
            return;
          }
        } catch {
          // ignore transient detection frame errors
        }
        scanLoopId = requestAnimationFrame(scanFrame);
      };
      scanLoopId = requestAnimationFrame(scanFrame);
    } catch (err) {
      stopCamera();
      renderAlert(statusArea, `Camera unavailable: ${err.message}`, 'warning');
    }
  });
}

async function init() {
  const user = getCurrentUser();
  if (!user) {
    renderAlert(statusArea, 'Please log in with a staff account to check in tickets.', 'info');
    return;
  }
  if (user.role !== 'staff') {
    renderAlert(
      statusArea,
      `You are signed in as "${user.role}". Only staff accounts can scan tickets at the door.`,
      'error',
    );
    return;
  }

  workspace.classList.remove('hidden');
  try {
    const events = await listAssignedEvents();
    clear(eventSelect);
    if (events.length === 0) {
      eventSelect.appendChild(el('option', { value: '' }, 'No assigned events'));
      renderAlert(
        statusArea,
        'No events are assigned to you yet. Ask an organizer to assign your staff email to an event.',
        'warning',
      );
      return;
    }
    for (const evt of events) {
      eventSelect.appendChild(el('option', { value: evt.id }, `${evt.title} (${evt.city})`));
    }
  } catch (err) {
    renderAlert(statusArea, err.message || 'Could not load assigned events.', 'error');
  }
}

init();
