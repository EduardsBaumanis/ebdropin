import { formatDayHeading, formatPrice, formatSeats } from './format.js';

const root = document.getElementById('cancel-root');
const token = new URLSearchParams(location.search).get('t') ?? '';

const MSG = {
  invalid: 'Saite nav derīga.',
  already: 'Šis pieteikums jau ir atcelts.',
  late: 'Nodarbība jau ir sākusies — atcelt vairs nav iespējams.',
  error: 'Neizdevās atcelt. Lūdzu, mēģiniet vēlāk.',
  loadError: 'Neizdevās ielādēt datus. Lūdzu, mēģiniet vēlāk.',
  refundPending: 'Pieteikums atcelts. Atmaksa tiks veikta dažu dienu laikā.',
  cancelled: 'Pieteikums atcelts.',
  noRefund: 'Līdz nodarbībai palikušas mazāk nekā 48 stundas — atmaksa netiek veikta.',
};
const ALREADY = ['cancelled', 'refund_pending', 'refunded'];

function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}

function banner(text, kind) {
  root.replaceChildren(el('div', text, `banner ${kind ?? ''}`.trim()));
}

function showResult(result) {
  if (result === 'refund_pending') return banner(MSG.refundPending, 'success');
  if (result === 'cancelled') return banner(MSG.cancelled, 'success');
  if (result === 'already_cancelled') return banner(MSG.already);
  if (result === 'too_late') return banner(MSG.late, 'error');
  return banner(MSG.error, 'error');
}

async function post(button, errorBox) {
  button.disabled = true;
  errorBox.textContent = '';
  try {
    const res = await fetch('/api/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ t: token }),
    });
    if (res.status === 404) return banner(MSG.invalid, 'error');
    if (!res.ok) throw new Error(`cancel ${res.status}`);
    const { result } = await res.json();
    showResult(result);
  } catch {
    errorBox.textContent = MSG.error;
    button.disabled = false;
  }
}

function renderInfo(info) {
  const box = el('div');
  box.append(
    el('h2', info.group),
    el('p', `${formatDayHeading(info.date)}, ${info.start}–${info.end}`),
    el('p', `${formatSeats(info.seats)} · ${formatPrice(info.amountEur)}`),
  );
  if (!info.canCancel) {
    const text = ALREADY.includes(info.status) ? MSG.already : MSG.late;
    box.append(el('div', text, 'banner'));
    root.replaceChildren(box);
    return;
  }
  box.append(el('p', info.refundEligible
    ? `Atceļot tagad, atmaksa ${formatPrice(info.amountEur)} tiks veikta.`
    : MSG.noRefund));
  const error = el('p', '', 'form-error');
  error.setAttribute('role', 'alert');
  const actions = el('div', undefined, 'actions');
  const cancelBtn = el('button', 'Atcelt pieteikumu', 'primary');
  cancelBtn.type = 'button';
  const confirmBtn = el('button', 'Jā, atcelt', 'primary');
  confirmBtn.type = 'button';
  confirmBtn.hidden = true;
  cancelBtn.addEventListener('click', () => {
    cancelBtn.hidden = true;
    confirmBtn.hidden = false;
    confirmBtn.focus();
  });
  confirmBtn.addEventListener('click', () => post(confirmBtn, error));
  actions.append(cancelBtn, confirmBtn);
  box.append(error, actions);
  root.replaceChildren(box);
}

async function init() {
  if (!token) return banner(MSG.invalid, 'error');
  try {
    const res = await fetch(`/api/cancel?t=${encodeURIComponent(token)}`);
    if (res.status === 404 || res.status === 400) return banner(MSG.invalid, 'error');
    if (!res.ok) throw new Error(`cancel ${res.status}`);
    renderInfo(await res.json());
  } catch {
    banner(MSG.loadError, 'error');
  }
}

init();
