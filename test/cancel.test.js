import { getCancelInfo, cancelBooking } from '../src/cancel.js';
import { buildCalendar } from '../src/calendar.js';
import { sha256Hex } from '../src/ids.js';
import { makeTestDeps } from './helpers.js';

const now = new Date('2026-12-02T10:00:00Z');
const w1 = { id: 'w1', date: '2026-12-15', start: '16:00', end: '17:30', group: 'Bērni', priceEur: 25, hidden: false };
const wSoon = { id: 'w2', date: '2026-12-03', start: '16:00', end: '17:30', group: 'Bērni', priceEur: 25, hidden: false };
const wDst = { id: 'w3', date: '2026-03-30', start: '10:00', end: '11:30', group: 'Bērni', priceEur: 25, hidden: false };
const wPast = { id: 'w4', date: '2026-12-01', start: '16:00', end: '17:30', group: 'Bērni', priceEur: 25, hidden: false };
const hash = await sha256Hex('TOKEN');
const k1 = (o = {}) => ({ bookingId: 'K1', workshopId: 'w1', firstName: 'Anna', seats: 2, email: 'anna@example.com',
  phone: '+37120000000', amountEur: 50, status: 'paid', klixPurchaseId: 'p-K1', cancelTokenHash: hash,
  paidAt: '2026-12-01T10:00:00.000Z', ...o });
const mk = (bookings, n = now, workshops = [w1, wSoon, wDst, wPast]) => makeTestDeps({ now: n, workshops, bookings });
const find = (deps, id = 'K1') => deps.repo.findBooking((b) => b.bookingId === id);

test('≥48h before: refund + refund_pending', async () => {
  const deps = mk([k1()]);
  expect(await cancelBooking(deps, hash)).toEqual({ result: 'refund_pending' });
  expect(deps.klix.refunds).toEqual(['p-K1']);
  expect(await find(deps)).toMatchObject({ status: 'refund_pending', cancelledAt: now.toISOString(), note: '' });
  expect(deps.email.sent[0].to).toBe('anna@example.com');
  expect(deps.email.sent[0].text).toContain('Atmaksa 50,00 € tiks veikta');
});

test('<48h before: cancelled, no refund', async () => {
  const deps = mk([k1({ workshopId: 'w2' })]);
  expect(await cancelBooking(deps, hash)).toEqual({ result: 'cancelled' });
  expect(deps.klix.refunds).toEqual([]);
  expect(await find(deps)).toMatchObject({ status: 'cancelled', cancelledAt: now.toISOString() });
  expect(deps.email.sent[0].text).toContain('Atmaksa netiek veikta');
});

test('refund boundary across DST', async () => {
  const a = mk([k1({ workshopId: 'w3' })], new Date('2026-03-28T07:00:00Z'));
  expect(await cancelBooking(a, hash)).toEqual({ result: 'refund_pending' });
  const b = mk([k1({ workshopId: 'w3' })], new Date('2026-03-28T07:00:01Z'));
  expect(await cancelBooking(b, hash)).toEqual({ result: 'cancelled' });
});

test('started → too_late; second cancel → already_cancelled; held → not_paid', async () => {
  expect(await cancelBooking(mk([k1({ workshopId: 'w4' })]), hash)).toEqual({ result: 'too_late' });
  const deps = mk([k1()]);
  await cancelBooking(deps, hash);
  expect(await cancelBooking(deps, hash)).toEqual({ result: 'already_cancelled' });
  expect(deps.klix.refunds).toHaveLength(1);
  for (const status of ['cancelled', 'refunded']) {
    expect(await cancelBooking(mk([k1({ status })]), hash)).toEqual({ result: 'already_cancelled' });
  }
  expect(await cancelBooking(mk([k1({ status: 'held' })]), hash)).toEqual({ result: 'not_paid' });
  expect(await cancelBooking(mk([k1({ status: 'expired' })]), hash)).toEqual({ result: 'not_paid' });
});

test('unknown or blank token hash is not_found', async () => {
  const deps = mk([k1(), k1({ bookingId: 'K2', cancelTokenHash: '' })]);
  expect(await cancelBooking(deps, 'nope')).toEqual({ result: 'not_found' });
  expect(await cancelBooking(deps, '')).toEqual({ result: 'not_found' });
  expect(await cancelBooking(deps, '  ')).toEqual({ result: 'not_found' });
});

test('refund failure still cancels and flags the owner', async () => {
  const deps = mk([k1()]);
  deps.klix.failNextRefund = true;
  expect(await cancelBooking(deps, hash)).toEqual({ result: 'refund_pending' });
  expect(await find(deps)).toMatchObject({ status: 'refund_pending', note: 'refund_failed' });
  expect(deps.email.sent).toHaveLength(1);
});

test('a throwing refund is treated as failed', async () => {
  const deps = mk([k1()]);
  deps.klix.refund = async () => { throw new Error('network'); };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await cancelBooking(deps, hash)).toEqual({ result: 'refund_pending' });
  expect(await find(deps)).toMatchObject({ status: 'refund_pending', note: 'refund_failed' });
});

test('row is refund_pending/refund_failed before the Klix call is made', async () => {
  const deps = mk([k1()]);
  let seen;
  deps.klix.refund = async () => { seen = await find(deps); return { ok: true }; };
  await cancelBooking(deps, hash);
  expect(seen).toMatchObject({ status: 'refund_pending', note: 'refund_failed' });
  expect(await find(deps)).toMatchObject({ note: '' });
});

test('empty klixPurchaseId skips Klix, keeps refund_failed, still cancels and emails', async () => {
  const deps = mk([k1({ klixPurchaseId: '' })]);
  expect(await cancelBooking(deps, hash)).toEqual({ result: 'refund_pending' });
  expect(deps.klix.refunds).toEqual([]);
  expect(await find(deps)).toMatchObject({ status: 'refund_pending', note: 'refund_failed' });
  expect(deps.email.sent).toHaveLength(1);
});

test('email failure notes email_error but never overwrites refund_failed', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const a = mk([k1()]);
  a.email.failNext = true;
  await cancelBooking(a, hash);
  expect(await find(a)).toMatchObject({ status: 'refund_pending', note: 'email_error' });
  const b = mk([k1()]);
  b.klix.failNextRefund = true; b.email.failNext = true;
  await cancelBooking(b, hash);
  expect((await find(b)).note).toBe('refund_failed');
  const c = mk([k1({ workshopId: 'w2' })]);
  c.email.failNext = true;
  await cancelBooking(c, hash);
  expect(await find(c)).toMatchObject({ status: 'cancelled', note: 'email_error' });
});

test('concurrent cancels refund once', async () => {
  const deps = mk([k1()]);
  const rs = await Promise.all([1, 2].map(() => deps.lock('w1').cancel(hash)));
  expect(rs.map((r) => r.result).sort()).toEqual(['already_cancelled', 'refund_pending']);
  expect(deps.klix.refunds).toHaveLength(1);
  expect(deps.email.sent).toHaveLength(1);
});

test('cancelling frees the seats', async () => {
  const deps = mk([k1()]);
  const left = async () => {
    const [workshops, groups, bookings] = await Promise.all([deps.repo.listWorkshops(), deps.repo.listGroups(), deps.repo.listBookings()]);
    return buildCalendar({ workshops, groups, bookings, now, config: deps.config }).workshops.find((w) => w.id === 'w1').seatsLeft;
  };
  const before = await left();
  await cancelBooking(deps, hash);
  expect(await left()).toBe(before + 2);
});

test('getCancelInfo has no side effects', async () => {
  const deps = mk([k1()]);
  const r = await getCancelInfo(deps, 'TOKEN');
  expect(r.ok).toBe(true);
  expect(r.info).toEqual({ bookingId: 'K1', group: 'Bērni', date: '2026-12-15', start: '16:00', end: '17:30', seats: 2,
    amountEur: 50, status: 'paid', refundEligible: true, refundDeadline: '2026-12-13T14:00:00.000Z', canCancel: true });
  const dump = JSON.stringify(r.info);
  for (const s of ['anna@example.com', '+37120000000', 'TOKEN', hash]) expect(dump).not.toContain(s);
  expect((await find(deps)).status).toBe('paid');
  expect(deps.email.sent).toEqual([]);
  expect(deps.klix.refunds).toEqual([]);
});

test('getCancelInfo: canCancel false when not paid or started; unknown/blank token not ok', async () => {
  expect((await getCancelInfo(mk([k1({ status: 'cancelled' })]), 'TOKEN')).info.canCancel).toBe(false);
  const started = await getCancelInfo(mk([k1({ workshopId: 'w4' })]), 'TOKEN');
  expect(started.info).toMatchObject({ canCancel: false, refundEligible: false });
  expect(await getCancelInfo(mk([k1()]), 'WRONG')).toEqual({ ok: false });
  expect(await getCancelInfo(mk([k1({ cancelTokenHash: '' })]), '')).toEqual({ ok: false });
  expect(await getCancelInfo(mk([k1()]), undefined)).toEqual({ ok: false });
});
