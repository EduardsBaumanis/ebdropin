import { CONFIG } from './config.js';

const NAME_RE = /^[\p{L}][\p{L} '\-]*$/u;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[0-9 +()\-]+$/;

const str = (v) => (typeof v === 'string' ? v.trim() : '');

export function validateBookingInput(body) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = {};

  const workshopId = str(b.workshopId);
  if (!workshopId) errors.workshopId = 'required';

  const firstName = str(typeof b.firstName === 'string' ? b.firstName.normalize('NFC') : b.firstName);
  if (!firstName) errors.firstName = 'required';
  else if (firstName.length > 30 || !NAME_RE.test(firstName)) errors.firstName = 'invalid';

  const seats = b.seats;
  if (seats === undefined || seats === null) errors.seats = 'required';
  else if (typeof seats !== 'number' || !Number.isInteger(seats) || seats < 1 || seats > CONFIG.MAX_SEATS_PER_BOOKING) {
    errors.seats = 'invalid';
  }

  const email = str(b.email);
  if (!email) errors.email = 'required';
  else if (email.length > 254 || !EMAIL_RE.test(email)) errors.email = 'invalid';

  const phone = str(b.phone);
  if (!phone) errors.phone = 'required';
  else if (!PHONE_RE.test(phone) || phone.replace(/\D/g, '').length < 8) errors.phone = 'invalid';

  if (b.consent !== true) errors.consent = 'required';

  const turnstileToken = typeof b.turnstileToken === 'string' ? b.turnstileToken : '';
  if (!turnstileToken) errors.turnstileToken = 'required';

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { workshopId, firstName, seats, email, phone, consent: true, turnstileToken } };
}
