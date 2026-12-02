import { getCalendar, getStatus } from './api.js';
import { renderCalendar } from './render.js';
import { openBookingDialog } from './booking-dialog.js';

const $ = (id) => document.getElementById(id);
const targets = { legend: $('legend'), desktop: $('desktop'), mobile: $('mobile'), empty: $('empty') };
const banner = $('status-banner');
const dialog = $('booking');

const POLL_MS = 3000;
const POLL_LIMIT_MS = 30000;
const PENDING_TEXT = 'Maksājums vēl tiek apstrādāts — apstiprinājumu saņemsiet e-pastā.';
const FAILED_TEXT = 'Apmaksa neizdevās. Vietas ir atbrīvotas.';

let calendar = null;

function showBanner(text, kind) {
  banner.textContent = text;
  banner.className = `banner ${kind}`;
  banner.hidden = false;
}

function onBook(workshop) {
  openBookingDialog(dialog, workshop, {
    turnstileSiteKey: calendar.turnstileSiteKey,
    onRefresh: () => load(true),
  });
}

async function load(fresh = false) {
  try {
    calendar = await getCalendar({ fresh });
    renderCalendar(targets, calendar, onBook);
  } catch {
    if (!calendar) {
      targets.empty.textContent = 'Kalendāru neizdevās ielādēt. Lūdzu, mēģiniet vēlāk.';
      targets.empty.hidden = false;
    }
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function followBooking(id, result) {
  if (result === 'failed' || result === 'cancelled') {
    showBanner(FAILED_TEXT, 'error');
    return;
  }
  showBanner('Gaida apmaksas apstiprinājumu…', 'info');
  const deadline = Date.now() + POLL_LIMIT_MS;
  while (Date.now() < deadline) {
    let status = null;
    try {
      const res = await getStatus(id);
      status = res.status === 200 ? res.body.status : (res.status === 404 ? 'missing' : null);
    } catch { /* retry until the deadline */ }
    if (status === 'paid') {
      showBanner('Apmaksāts ✓ Apstiprinājums nosūtīts uz e-pastu.', 'success');
      return;
    }
    if (status && status !== 'held') {
      showBanner(FAILED_TEXT, 'error');
      return;
    }
    await sleep(POLL_MS);
  }
  showBanner(PENDING_TEXT, 'info');
}

async function init() {
  const params = new URLSearchParams(location.search);
  const bookingId = params.get('booking');
  if (bookingId) {
    const pending = load();
    await followBooking(bookingId, params.get('result'));
    await pending;
    history.replaceState(null, '', location.pathname);
    await load(true);
  } else {
    await load();
  }
}

init();
