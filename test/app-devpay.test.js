import { createApp } from '../src/app.js';
import { makeTestDeps } from './helpers.js';

const now = new Date('2026-12-02T10:00:00Z');
const w1 = { id: 'w1', date: '2026-12-15', start: '16:00', end: '17:30', group: 'Bērni', priceEur: 25, hidden: false };
const held = { bookingId: 'K1', workshopId: 'w1', workshopLabel: '2026-12-15 16:00 Bērni', firstName: 'Anna', seats: 2,
  email: 'anna@example.com', phone: '+37120000000', amountEur: 50, status: 'held',
  holdExpiresAt: '2026-12-02T10:17:00.000Z', klixPurchaseId: 'p-K1', createdAt: '2026-12-02T10:00:00.000Z' };
const mk = (extra = {}) => makeTestDeps({ now, workshops: [w1], bookings: [held], ...extra });
const get = (deps, qs) => createApp(deps).fetch(new Request(`https://keramika.test/api/dev/pay${qs}`));

test('devMode: pays the booking and redirects to /?booking=ID', async () => {
  const deps = mk({ devMode: true });
  const res = await get(deps, '?booking=K1');
  expect(res.status).toBe(302);
  expect(res.headers.get('Location')).toBe('/?booking=K1');
  expect((await deps.repo.findBooking((b) => b.bookingId === 'K1')).status).toBe('paid');
});

test('devMode: unknown booking → 404', async () => {
  const res = await get(mk({ devMode: true }), '?booking=NOPE');
  expect(res.status).toBe(404);
});

test('without devMode → 404 and nothing is paid', async () => {
  const deps = mk();
  const res = await get(deps, '?booking=K1');
  expect(res.status).toBe(404);
  expect((await deps.repo.findBooking((b) => b.bookingId === 'K1')).status).toBe('held');
});
