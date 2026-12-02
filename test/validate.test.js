import { validateBookingInput } from '../src/validate.js';

const valid = { workshopId: 'w1', firstName: 'Anna', seats: 2, email: 'a@b.lv', phone: '+371 2000 0000', consent: true, turnstileToken: 't' };
const errorsFor = (patch) => validateBookingInput({ ...valid, ...patch }).errors;

test('valid input passes and is trimmed', () => {
  const r = validateBookingInput({ ...valid, firstName: '  Anna ', email: ' a@b.lv ', phone: ' +371 2000 0000 ' });
  expect(r).toEqual({ ok: true, value: valid });
});

test('firstName is NFC-normalised', () => {
  const r = validateBookingInput({ ...valid, firstName: 'E\u0304rika' });
  expect(r.ok).toBe(true);
  expect(r.value.firstName).toBe('\u0112rika');
});

test('firstName rules', () => {
  expect(errorsFor({ firstName: '' }).firstName).toBe('required');
  expect(errorsFor({ firstName: 'A'.repeat(31) }).firstName).toBe('invalid');
  expect(errorsFor({ firstName: '<b>' }).firstName).toBe('invalid');
  for (const n of ['Anna-Marija', "O'Brien", 'Ērika']) expect(validateBookingInput({ ...valid, firstName: n }).ok).toBe(true);
});

test('seats must be an integer number in 1..8', () => {
  for (const s of [0, 9, 1.5, '2']) expect(errorsFor({ seats: s }).seats).toBe('invalid');
  expect(validateBookingInput({ ...valid, seats: 8 }).ok).toBe(true);
});

test('email and phone rules', () => {
  expect(errorsFor({ email: 'x@' }).email).toBe('invalid');
  expect(errorsFor({ email: '' }).email).toBe('required');
  expect(errorsFor({ phone: '123' }).phone).toBe('invalid');
  expect(errorsFor({ phone: 'abc12345678' }).phone).toBe('invalid');
});

test('consent, token and workshopId are required', () => {
  expect(errorsFor({ consent: false }).consent).toBe('required');
  expect(errorsFor({ consent: 'true' }).consent).toBe('required');
  expect(errorsFor({ turnstileToken: '' }).turnstileToken).toBe('required');
  expect(errorsFor({ workshopId: '' }).workshopId).toBe('required');
});

test('non-object body is rejected', () => {
  expect(validateBookingInput(null).ok).toBe(false);
});
