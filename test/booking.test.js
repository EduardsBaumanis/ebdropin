import { reserveSeats } from '../src/booking.js';
import { makeTestDeps } from './helpers.js';

const now = new Date('2026-12-02T10:00:00Z');
const w1 = { id: 'w1', date: '2026-12-15', start: '16:00', end: '17:30', group: 'Bērni', priceEur: 25, hidden: false };
const held = (seats, holdExpiresAt, id = 'H' + seats) => ({ bookingId: id, workshopId: 'w1', firstName: 'X', seats, status: 'held', holdExpiresAt });
const paid = (seats, id = 'P' + seats) => ({ bookingId: id, workshopId: 'w1', firstName: 'X', seats, status: 'paid', paidAt: '2026-12-01T10:00:00.000Z' });
const input = (o = {}) => ({ workshopId: 'w1', firstName: 'Anna', seats: 1, email: 'a@b.lv', phone: '+371 20000000', consent: true, turnstileToken: 't', ...o });

test('reserves and creates a Klix purchase', async () => {
  const deps = makeTestDeps({ now, workshops: [w1], bookings: [paid(5)] });
  const r = await reserveSeats(deps, input({ seats: 3 }));
  expect(r).toMatchObject({ ok: true, checkoutUrl: expect.stringContaining(r.bookingId) });
  const row = await deps.repo.findBooking((b) => b.bookingId === r.bookingId);
  expect(row).toMatchObject({ status: 'held', seats: 3, amountEur: 75, holdExpiresAt: '2026-12-02T10:17:00.000Z',
    consentAt: '2026-12-02T10:00:00.000Z', klixPurchaseId: 'p-' + r.bookingId, workshopLabel: '2026-12-15 16:00 Bērni' });
  expect(deps.klix.purchases[0]).toMatchObject({ bookingId: r.bookingId, email: 'a@b.lv', productName: 'Bērni 2026-12-15 16:00',
    dueUnix: Date.parse('2026-12-02T10:15:00Z') / 1000, seats: 3, priceEur: 25, siteUrl: 'https://keramika.test' });
});

test('insufficient counts active holds', async () => {
  const deps = makeTestDeps({ now, workshops: [w1], bookings: [paid(5), held(2, '2026-12-02T10:10:00.000Z')] });
  expect(await reserveSeats(deps, input({ seats: 2 }))).toEqual({ ok: false, reason: 'insufficient', seatsLeft: 1 });
});

test('expired holds do not block', async () => {
  const deps = makeTestDeps({ now, workshops: [w1], bookings: [paid(5), held(3, '2026-12-02T09:59:00.000Z')] });
  expect((await reserveSeats(deps, input({ seats: 3 }))).ok).toBe(true);
});

test('closed once started', async () => {
  const deps = makeTestDeps({ now: new Date('2026-12-15T14:00:00Z'), workshops: [w1] }); // 16:00 Riga = 14:00Z
  expect(await reserveSeats(deps, input())).toEqual({ ok: false, reason: 'closed' });
});

test('hidden or unknown workshop → not_found', async () => {
  const deps = makeTestDeps({ now, workshops: [{ ...w1, id: 'w2', hidden: true }] });
  expect(await reserveSeats(deps, input({ workshopId: 'w2' }))).toEqual({ ok: false, reason: 'not_found' });
  expect(await reserveSeats(deps, input({ workshopId: 'nope' }))).toEqual({ ok: false, reason: 'not_found' });
});

test('Klix failure releases the hold', async () => {
  const deps = makeTestDeps({ now, workshops: [w1] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  deps.klix.failNextCreate = true;
  expect(await reserveSeats(deps, input())).toEqual({ ok: false, reason: 'payment_unavailable' });
  const rows = await deps.repo.listBookings();
  expect(rows).toHaveLength(1);
  expect(rows[0].status).toBe('expired');
  vi.restoreAllMocks();
});

test('two concurrent requests for the last seat: exactly one wins', async () => {
  const deps = makeTestDeps({ now, workshops: [w1], bookings: [paid(7)], delayMs: 5 });
  const rs = await Promise.all([deps.lock('w1').reserve(input()), deps.lock('w1').reserve(input())]);
  expect(rs.filter((r) => r.ok)).toHaveLength(1);
  expect(rs.find((r) => !r.ok)).toEqual({ ok: false, reason: 'insufficient', seatsLeft: 0 });
});
