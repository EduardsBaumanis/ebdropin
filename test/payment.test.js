import { confirmPayment, handleKlixEvent, purchaseIdFromEvent } from '../src/payment.js';
import { sha256Hex } from '../src/ids.js';
import { makeTestDeps } from './helpers.js';

const now = new Date('2026-12-02T10:05:00Z');
const w1 = { id: 'w1', date: '2026-12-15', start: '16:00', end: '17:30', group: 'Bērni', priceEur: 25, hidden: false };
const k1 = (o = {}) => ({ bookingId: 'K1', workshopId: 'w1', firstName: 'Anna', seats: 2, email: 'anna@example.com', amountEur: 50,
  status: 'held', holdExpiresAt: '2026-12-02T10:17:00.000Z', klixPurchaseId: 'p-K1', ...o });
const paid = (seats, id) => ({ bookingId: id, workshopId: 'w1', firstName: 'X', seats, status: 'paid', paidAt: '2026-12-01T10:00:00.000Z' });
const hold = (seats, id) => ({ bookingId: id, workshopId: 'w1', firstName: 'X', seats, status: 'held', holdExpiresAt: '2026-12-02T10:10:00.000Z' });
const mk = (bookings) => makeTestDeps({ now, workshops: [w1], bookings });
const find = (deps, id) => deps.repo.findBooking((b) => b.bookingId === id);
const lateK1 = () => k1({ status: 'expired', holdExpiresAt: '2026-12-02T10:00:00.000Z' });

test('valid hold becomes paid and emails a working cancel link', async () => {
  const deps = mk([k1()]);
  expect(await confirmPayment(deps, { bookingId: 'K1', purchaseId: 'p-K1' })).toEqual({ result: 'paid' });
  const [mail] = deps.email.sent;
  const token = mail.text.match(/atcelt\?t=([A-Za-z0-9_-]{22})/)[1];
  expect(await find(deps, 'K1')).toMatchObject({ status: 'paid', paidAt: '2026-12-02T10:05:00.000Z', cancelTokenHash: await sha256Hex(token) });
  expect(mail.to).toBe('anna@example.com');
});

test('concurrent duplicate callbacks send one email', async () => {
  const deps = mk([k1()]);
  const rs = await Promise.all([1, 2].map(() => deps.lock('w1').confirmPayment({ bookingId: 'K1', purchaseId: 'p-K1' })));
  expect(rs.map((r) => r.result).sort()).toEqual(['already', 'paid']);
  expect(deps.email.sent).toHaveLength(1);
});

test('late payment with seats still free is honoured', async () => {
  const deps = mk([lateK1(), paid(6, 'P6')]);
  expect(await confirmPayment(deps, { bookingId: 'K1', purchaseId: 'p-K1' })).toEqual({ result: 'paid' });
  expect((await find(deps, 'K1')).status).toBe('paid');
  expect(deps.klix.refunds).toEqual([]);
});

test('late payment with no seats is refunded', async () => {
  const deps = mk([lateK1(), paid(7, 'P7'), hold(1, 'H1')]);
  expect(await confirmPayment(deps, { bookingId: 'K1', purchaseId: 'p-K1' })).toEqual({ result: 'late_refunded' });
  expect(deps.klix.refunds).toEqual(['p-K1']);
  expect(await find(deps, 'K1')).toMatchObject({ status: 'refund_pending', note: 'late_payment_no_seats' });
  expect(deps.email.sent[0].subject).toBe('Atvainojamies — vietas vairs nav pieejamas');
});

test('failed refund is noted and survives an email failure', async () => {
  const deps = mk([lateK1(), paid(8, 'P8')]);
  deps.klix.failNextRefund = true; deps.email.failNext = true;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await confirmPayment(deps, { bookingId: 'K1', purchaseId: 'p-K1' });
  expect(await find(deps, 'K1')).toMatchObject({ status: 'refund_pending', note: 'refund_failed' });
});

test('a throwing refund is treated as a failed refund', async () => {
  const deps = mk([lateK1(), paid(8, 'P8')]);
  deps.klix.refund = async () => { throw new Error('network'); };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await confirmPayment(deps, { bookingId: 'K1', purchaseId: 'p-K1' })).toEqual({ result: 'late_refunded' });
  expect(await find(deps, 'K1')).toMatchObject({ status: 'refund_pending', note: 'refund_failed' });
});

test('email failure keeps the payment', async () => {
  const deps = mk([k1()]);
  deps.email.failNext = true;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await confirmPayment(deps, { bookingId: 'K1', purchaseId: 'p-K1' })).toEqual({ result: 'paid' });
  expect(await find(deps, 'K1')).toMatchObject({ status: 'paid', note: 'email_error' });
});

test('already handled statuses and unknown bookings', async () => {
  const deps = mk([k1({ status: 'refunded' })]);
  expect(await confirmPayment(deps, { bookingId: 'K1', purchaseId: 'p-K1' })).toEqual({ result: 'already' });
  expect(await confirmPayment(deps, { bookingId: 'ZZ', purchaseId: 'p-ZZ' })).toEqual({ result: 'not_found' });
  expect(deps.email.sent).toHaveLength(0);
});

test('purchase.paid with an unknown reference warns without PII', async () => {
  const deps = mk([k1()]);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await handleKlixEvent(deps, { event_type: 'purchase.paid', status: 'paid', reference: 'ZZ', id: 'pur-9' });
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls[0][0]).toContain('ZZ');
  expect(warn.mock.calls[0][0]).toContain('pur-9');
  warn.mockRestore();
});

test('mismatched purchase id leaves the row untouched', async () => {
  const deps = mk([k1()]);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(await confirmPayment(deps, { bookingId: 'K1', purchaseId: 'p-OTHER' })).toEqual({ result: 'not_found' });
  expect((await find(deps, 'K1')).status).toBe('held');
  expect(warn).toHaveBeenCalled();
});

test('purchaseIdFromEvent reads related_to.id, falls back to purchase_id', () => {
  expect(purchaseIdFromEvent({ event_type: 'purchase.paid', id: 'p1' })).toBe('p1');
  expect(purchaseIdFromEvent({ event_type: 'payment.refunded', id: 'pay1', related_to: { type: 'purchase', id: 'p1' } })).toBe('p1');
  expect(purchaseIdFromEvent({ event_type: 'payment.refunded', id: 'pay1', purchase_id: 'p2' })).toBe('p2');
});

test('payment.refunded only moves refund_pending to refunded', async () => {
  const deps = mk([k1({ status: 'refund_pending' }), k1({ bookingId: 'K2', klixPurchaseId: 'p-K2', status: 'paid' })]);
  await handleKlixEvent(deps, { event_type: 'payment.refunded', id: 'pay', related_to: { type: 'purchase', id: 'p-K1' } });
  await handleKlixEvent(deps, { event_type: 'payment.refunded', id: 'pay', related_to: { type: 'purchase', id: 'p-K2' } });
  expect((await find(deps, 'K1')).status).toBe('refunded');
  expect((await find(deps, 'K2')).status).toBe('paid');
});

test('paid with an empty row klixPurchaseId persists the callback purchase id', async () => {
  const deps = mk([k1({ klixPurchaseId: '' })]);
  expect((await confirmPayment(deps, { bookingId: 'K1', purchaseId: 'p-K1' })).result).toBe('paid');
  expect(await find(deps, 'K1')).toMatchObject({ status: 'paid', klixPurchaseId: 'p-K1' });
});

test('late refund with an empty row klixPurchaseId persists it, so payment.refunded matches', async () => {
  const deps = mk([lateK1(), paid(8, 'P8')]);
  await deps.repo.updateBooking('K1', { klixPurchaseId: '' });
  await confirmPayment(deps, { bookingId: 'K1', purchaseId: 'p-K1' });
  expect(await find(deps, 'K1')).toMatchObject({ status: 'refund_pending', klixPurchaseId: 'p-K1' });
  await handleKlixEvent(deps, { event_type: 'payment.refunded', id: 'pay', related_to: { type: 'purchase', id: 'p-K1' } });
  expect((await find(deps, 'K1')).status).toBe('refunded');
});

test('refund webhooks racing an in-flight late-path confirmPayment are serialised by the lock', async () => {
  const run = async (event) => {
    const deps = makeTestDeps({ now, workshops: [w1], bookings: [lateK1(), paid(8, 'P8')], delayMs: 2 });
    const p = deps.lock('w1').confirmPayment({ bookingId: 'K1', purchaseId: 'p-K1' });
    const e = handleKlixEvent(deps, event);
    await Promise.all([p, e]);
    return find(deps, 'K1');
  };
  expect(await run({ event_type: 'purchase.refund_failure', id: 'p-K1' })).toMatchObject({ status: 'refund_pending', note: 'refund_failed' });
  expect(await run({ event_type: 'payment.refunded', id: 'pay', related_to: { type: 'purchase', id: 'p-K1' } })).toMatchObject({ status: 'refunded' });
});

test('refund event for an unknown purchase warns and no-ops', async () => {
  const deps = mk([k1()]);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await handleKlixEvent(deps, { event_type: 'payment.refunded', id: 'pay', related_to: { type: 'purchase', id: 'nope' } });
  expect(warn).toHaveBeenCalled();
  expect((await find(deps, 'K1')).status).toBe('held');
});

test('payment.refunded clears a refund_failed note when moving to refunded', async () => {
  const deps = mk([k1({ status: 'refund_pending', note: 'refund_failed' })]);
  await deps.lock('w1').refundEvent({ type: 'payment.refunded', purchaseId: 'p-K1' });
  expect(await find(deps, 'K1')).toMatchObject({ status: 'refunded', note: '' });
});

test('payment.refunded leaves other notes alone', async () => {
  const deps = mk([k1({ status: 'refund_pending', note: 'late_payment_no_seats' })]);
  await deps.lock('w1').refundEvent({ type: 'payment.refunded', purchaseId: 'p-K1' });
  expect(await find(deps, 'K1')).toMatchObject({ status: 'refunded', note: 'late_payment_no_seats' });
});
