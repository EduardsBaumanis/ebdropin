import { createResendSender } from '../src/email/resend.js';
import { bookingConfirmation, cancellationConfirmation, latePaymentRefund } from '../src/email/templates.js';
import { createFakeEmail } from '../src/dev/fakes.js';
import { TEST_BUSINESS } from './helpers.js';

const workshop = { id: 'w1', date: '2026-12-15', start: '16:00', end: '17:30', group: 'Bērni', priceEur: 25 };
const booking = { bookingId: 'B1', firstName: 'Anna', seats: 2, amountEur: 50 };
const base = { booking, workshop, business: TEST_BUSINESS, siteUrl: 'https://keramika.test' };
const cancelUrl = 'https://keramika.test/atcelt?t=TOK';
const refundDeadline = new Date('2026-12-13T14:00:00Z');

const footer = ['https://keramika.test/noteikumi', TEST_BUSINESS.name, 'Reģ. Nr. ' + TEST_BUSINESS.regNo,
  TEST_BUSINESS.address, TEST_BUSINESS.email, TEST_BUSINESS.phone, TEST_BUSINESS.vat];

test('bookingConfirmation', () => {
  const m = bookingConfirmation({ ...base, cancelUrl, refundDeadline });
  expect(m.subject).toBe('Pieteikums apstiprināts: Bērni, 15.12.2026 16:00');
  for (const s of ['2 vietas', '50,00 €', cancelUrl, 'Bezmaksas atcelšana līdz 13.12.2026 16:00', 'Sveiki!',
    '15.12.2026 16:00–17:30', 'B1', ...footer]) expect(m.text).toContain(s);
  for (const s of ['2 vietas', '50,00 €', `<a href="${cancelUrl}"`, ...footer]) expect(m.html).toContain(s);
});

test('html escapes interpolated values', () => {
  const m = bookingConfirmation({ ...base, booking: { ...booking, firstName: '<b>"x"&\'' }, cancelUrl: 'https://k.test/a?x=1&y="2"', refundDeadline });
  expect(m.html).toContain('&lt;b&gt;&quot;x&quot;&amp;&#39;');
  expect(m.html).not.toContain('<b>');
  expect(m.html).toContain('href="https://k.test/a?x=1&amp;y=&quot;2&quot;"');
});

test('cancellationConfirmation', () => {
  const r = cancellationConfirmation({ ...base, refunded: true });
  expect(r.subject).toBe('Pieteikums atcelts: Bērni, 15.12.2026 16:00');
  expect(r.text).toContain('Atmaksa 50,00 € tiks veikta dažu darba dienu laikā.');
  const n = cancellationConfirmation({ ...base, refunded: false });
  expect(n.text).toContain('Atmaksa netiek veikta, jo līdz nodarbībai bija palikušas mazāk nekā 48 stundas.');
  for (const s of footer) expect(n.text).toContain(s);
});

test('latePaymentRefund', () => {
  const m = latePaymentRefund(base);
  expect(m.subject).toBe('Atvainojamies — vietas vairs nav pieejamas');
  expect(m.text).toContain('Atmaksa 50,00 € tiks veikta dažu darba dienu laikā.');
  expect(m.html).toContain('Atmaksa 50,00 € tiks veikta');
  for (const s of footer) expect(m.text).toContain(s);
});

describe('createResendSender', () => {
  const msg = { to: 'a@b.lv', subject: 'S', html: '<p>h</p>', text: 'h' };
  test('POSTs to Resend', async () => {
    const calls = [];
    const fetch = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200 }; };
    await createResendSender({ apiKey: 're_key', from: 'Studija <x@k.test>', fetch }).send(msg);
    expect(calls[0].url).toBe('https://api.resend.com/emails');
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.headers.Authorization).toBe('Bearer re_key');
    expect(JSON.parse(calls[0].init.body)).toEqual({ from: 'Studija <x@k.test>', to: ['a@b.lv'], subject: 'S', html: '<p>h</p>', text: 'h' });
  });
  test('non-2xx rejects with status, not key', async () => {
    const fetch = async () => ({ ok: false, status: 422 });
    const err = await createResendSender({ apiKey: 're_key', from: 'f', fetch }).send(msg).catch((e) => e);
    expect(err.message).toContain('422');
    expect(err.message).not.toContain('re_key');
  });
});

test('createFakeEmail', async () => {
  const e = createFakeEmail();
  await e.send({ to: 'a' });
  expect(e.sent).toEqual([{ to: 'a' }]);
  e.failNext = true;
  await expect(e.send({ to: 'b' })).rejects.toThrow();
  expect(e.failNext).toBe(false);
  await e.send({ to: 'c' });
  expect(e.sent).toHaveLength(2);
});
