import { formatDayHeading, formatPrice, formatSeatsLeft } from './format.js';
import { createBooking } from './api.js';

const KIDS_GROUPS = new Set(['Bērni', 'Jaunieši']);
const MAX_SEATS = 8;

const MESSAGES = {
  closed: 'Pieteikšanās šai nodarbībai ir slēgta.',
  payment: 'Maksājumu sistēma pašlaik nav pieejama. Lūdzu, mēģiniet vēlāk.',
  robot: 'Lūdzu, apstipriniet, ka neesat robots.',
  generic: 'Kaut kas nogāja greizi. Lūdzu, mēģiniet vēlāk.',
};
const FIELD_ERRORS = { required: 'Lūdzu, aizpildiet', invalid: 'Nepareizs formāts' };

const insufficientMessage = (n) => {
  if (n <= 0) return 'Diemžēl vietas vairs nav.';
  return n === 1 ? 'Diemžēl atlikusi tikai 1 vieta.' : `Diemžēl atlikušas tikai ${n} vietas.`;
};

function el(tag, { cls, text, attrs } = {}, children = []) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  for (const [k, v] of Object.entries(attrs ?? {})) node.setAttribute(k, v);
  for (const c of children) node.append(c);
  return node;
}

function field(name, label, control, hint) {
  const id = `f-${name}`;
  control.id = id;
  control.name = name;
  const err = el('div', { cls: 'field-error', attrs: { id: `${id}-error`, 'data-error-for': name } });
  control.setAttribute('aria-describedby', `${id}-error`);
  return el('div', { cls: 'field' }, [
    el('label', { text: label, attrs: { for: id } }),
    ...(hint ? [el('div', { cls: 'hint', text: hint })] : []),
    control,
    err,
  ]);
}

let widgetId = null;

function renderTurnstile(container, siteKey, onToken) {
  widgetId = null;
  if (!window.turnstile || !siteKey) return;
  try {
    widgetId = window.turnstile.render(container, {
      sitekey: siteKey,
      callback: onToken,
      'expired-callback': () => onToken(''),
      'error-callback': () => onToken(''),
    });
  } catch {
    widgetId = null;
  }
}

function resetTurnstile() {
  try {
    if (widgetId !== null && window.turnstile) window.turnstile.reset(widgetId);
  } catch { /* widget already gone */ }
}

function removeTurnstile() {
  try {
    if (widgetId !== null && window.turnstile) window.turnstile.remove(widgetId);
  } catch { /* ignore */ }
  widgetId = null;
}

export function openBookingDialog(dialog, workshop, { turnstileSiteKey, onRefresh }) {
  const kids = KIDS_GROUPS.has(workshop.group);
  let token = '';

  const maxSeats = Math.max(1, Math.min(workshop.seatsLeft, MAX_SEATS));
  const seatsSelect = el('select', { attrs: { required: '' } },
    Array.from({ length: maxSeats }, (_, i) => el('option', { text: String(i + 1), attrs: { value: String(i + 1) } })));
  const nameInput = el('input', { attrs: { type: 'text', autocomplete: 'off', maxlength: '30', required: '' } });
  const emailInput = el('input', { attrs: { type: 'email', autocomplete: 'email', required: '' } });
  const phoneInput = el('input', { attrs: { type: 'tel', autocomplete: 'tel', required: '' } });
  const consent = el('input', { attrs: { type: 'checkbox', id: 'f-consent', name: 'consent' } });
  const consentLabel = el('label', { attrs: { for: 'f-consent' } });
  const consentLink = el('a', { text: 'noteikumiem un privātuma politikai', attrs: { href: '/noteikumi#privatums', target: '_blank', rel: 'noopener' } });
  consentLabel.append('Piekrītu ', consentLink);
  const consentErr = el('div', { cls: 'field-error', attrs: { 'data-error-for': 'consent', id: 'f-consent-error' } });
  consent.setAttribute('aria-describedby', 'f-consent-error');

  const tsBox = el('div', { cls: 'turnstile' });
  const formError = el('div', { cls: 'form-error', attrs: { role: 'alert' } });
  const submit = el('button', { cls: 'primary', text: 'Pāriet uz apmaksu', attrs: { type: 'submit' } });
  const close = el('button', { cls: 'close', text: 'Aizvērt', attrs: { type: 'button' } });
  close.addEventListener('click', () => dialog.close());

  const form = el('form', { attrs: { novalidate: '' } }, [
    field('firstName', kids ? 'Bērna vārds' : 'Dalībnieka vārds', nameInput, kids ? 'Tiks parādīts kalendārā' : undefined),
    field('seats', 'Vietu skaits', seatsSelect),
    field('email', kids ? 'Vecāka e-pasts' : 'E-pasts', emailInput),
    field('phone', kids ? 'Vecāka tālrunis' : 'Tālrunis', phoneInput),
    el('div', { cls: 'field consent' }, [el('div', { cls: 'consent-row' }, [consent, consentLabel]), consentErr]),
    tsBox, formError,
    el('div', { cls: 'actions' }, [close, submit]),
  ]);

  const details = el('div', { cls: 'details' }, [
    el('h2', { text: workshop.group }),
    el('p', { text: `${formatDayHeading(workshop.date)}, ${workshop.start}–${workshop.end}` }),
    el('p', { text: `${formatPrice(workshop.priceEur)} · ${formatSeatsLeft(workshop.seatsLeft)}` }),
    ...(workshop.names.length ? [el('p', { cls: 'names', text: workshop.names.join(', ') })] : []),
  ]);
  dialog.style.setProperty('--group-color', workshop.color);
  dialog.replaceChildren(details, form);

  const clearErrors = () => {
    for (const n of dialog.querySelectorAll('[data-error-for]')) n.textContent = '';
    formError.textContent = '';
  };
  const showError = (name, code) => {
    const n = dialog.querySelector(`[data-error-for="${name}"]`);
    if (!n) return false;
    n.textContent = FIELD_ERRORS[code] ?? FIELD_ERRORS.invalid;
    return true;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors();
    if (!token) {
      formError.textContent = MESSAGES.robot;
      return;
    }
    submit.disabled = true;
    let res;
    try {
      res = await createBooking({
        workshopId: workshop.id,
        firstName: nameInput.value,
        seats: parseInt(seatsSelect.value, 10),
        email: emailInput.value,
        phone: phoneInput.value,
        consent: consent.checked,
        turnstileToken: token,
      });
    } catch {
      res = { status: 0, body: {} };
    }
    const { status, body } = res;
    if (status === 201 && body.checkoutUrl) {
      location.href = body.checkoutUrl;
      return;
    }
    // Turnstile tokens are single-use.
    token = '';
    resetTurnstile();
    submit.disabled = false;
    if (status === 400) {
      let shown = false;
      for (const [name, code] of Object.entries(body.errors ?? {})) {
        if (name === 'turnstileToken') {
          formError.textContent = MESSAGES.robot;
          shown = true;
        } else if (showError(name, code)) shown = true;
      }
      if (!shown) formError.textContent = MESSAGES.generic;
    } else if (status === 409 && body.error === 'insufficient') {
      formError.textContent = insufficientMessage(body.seatsLeft ?? 0);
      onRefresh();
    } else if (status === 409) {
      formError.textContent = MESSAGES.closed;
    } else if (status === 502) {
      formError.textContent = MESSAGES.payment;
    } else if (status === 403) {
      formError.textContent = MESSAGES.robot;
    } else {
      formError.textContent = MESSAGES.generic;
    }
  });

  dialog.addEventListener('close', removeTurnstile, { once: true });
  dialog.showModal();
  nameInput.focus();
  renderTurnstile(tsBox, turnstileSiteKey, (t) => { token = t; });
}
