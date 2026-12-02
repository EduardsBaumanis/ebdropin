import { createApp } from '../src/app.js';
import { makeTestDeps } from './helpers.js';

const now = new Date('2026-12-02T10:05:00Z');
const w1 = { id: 'w1', date: '2026-12-15', start: '16:00', end: '17:30', group: 'Bērni', priceEur: 25, hidden: false };
const k1 = (o = {}) => ({ bookingId: 'K1', workshopId: 'w1', firstName: 'Anna', seats: 2, email: 'anna@example.com', amountEur: 50,
  status: 'held', holdExpiresAt: '2026-12-02T10:17:00.000Z', klixPurchaseId: 'p-K1', ...o });
const post = (deps, body) => createApp(deps).fetch(new Request('https://keramika.test/api/klix/callback', {
  method: 'POST', headers: { 'X-Signature': 'sig' }, body: typeof body === 'string' ? body : JSON.stringify(body) }));
const find = (deps, id) => deps.repo.findBooking((b) => b.bookingId === id);
const paidEvent = { event_type: 'purchase.paid', id: 'p-K1', reference: 'K1', status: 'paid' };

test('invalid signature → 401 and booking unchanged', async () => {
  const deps = makeTestDeps({ now, workshops: [w1], bookings: [k1()] });
  deps.klix.signatureValid = false;
  expect((await post(deps, paidEvent)).status).toBe(401);
  expect((await find(deps, 'K1')).status).toBe('held');
});

test('purchase.paid → 200 and booking paid', async () => {
  const deps = makeTestDeps({ now, workshops: [w1], bookings: [k1()] });
  const res = await post(deps, paidEvent);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
  expect((await find(deps, 'K1')).status).toBe('paid');
});

test('unknown reference → 200, nothing changes', async () => {
  const deps = makeTestDeps({ now, workshops: [w1], bookings: [k1()] });
  expect((await post(deps, { ...paidEvent, reference: 'NOPE' })).status).toBe(200);
  expect((await find(deps, 'K1')).status).toBe('held');
});

test('payment.refunded → refunded; purchase.refund_failure → note', async () => {
  const deps = makeTestDeps({ now, workshops: [w1], bookings: [k1({ status: 'refund_pending' })] });
  expect((await post(deps, { event_type: 'purchase.refund_failure', id: 'p-K1' })).status).toBe(200);
  expect((await find(deps, 'K1')).note).toBe('refund_failed');
  expect((await post(deps, { event_type: 'payment.refunded', id: 'pay-1', related_to: { type: 'purchase', id: 'p-K1' } })).status).toBe(200);
  expect((await find(deps, 'K1')).status).toBe('refunded');
});

test('valid signature with invalid JSON → 400', async () => {
  const deps = makeTestDeps({ now, workshops: [w1], bookings: [k1()] });
  expect((await post(deps, '{not json')).status).toBe(400);
});

test('repo failure → 500 so Klix retries', async () => {
  const deps = makeTestDeps({ now, workshops: [w1], bookings: [k1()] });
  deps.repo.listBookings = async () => { throw new Error('sheets down'); };
  deps.repo.findBooking = async () => { throw new Error('sheets down'); };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect((await post(deps, paidEvent)).status).toBe(500);
});
