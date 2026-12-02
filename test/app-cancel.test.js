import { createApp } from '../src/app.js';
import { sha256Hex } from '../src/ids.js';
import { makeTestDeps } from './helpers.js';

const now = new Date('2026-12-02T10:00:00Z');
const w1 = { id: 'w1', date: '2026-12-15', start: '16:00', end: '17:30', group: 'Bērni', priceEur: 25, hidden: false };
const k1 = async () => ({ bookingId: 'K1', workshopId: 'w1', firstName: 'Anna', seats: 2, email: 'anna@example.com',
  phone: '+37120000000', amountEur: 50, status: 'paid', klixPurchaseId: 'p-K1', cancelTokenHash: await sha256Hex('TOKEN') });
const mk = async () => makeTestDeps({ now, workshops: [w1], bookings: [await k1()] });
const get = (deps, qs) => createApp(deps).fetch(new Request(`https://keramika.test/api/cancel${qs}`));
const post = (deps, body) => createApp(deps).fetch(new Request('https://keramika.test/api/cancel', {
  method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }));

test('GET with a valid token → 200 info', async () => {
  const res = await get(await mk(), '?t=TOKEN');
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ bookingId: 'K1', canCancel: true, refundEligible: true });
});

test('GET bad, missing or blank token → 404', async () => {
  const deps = await mk();
  for (const qs of ['?t=BAD', '', '?t=', '?t=%20']) {
    const res = await get(deps, qs);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  }
});

test('POST valid token → 200 {result} and refunds', async () => {
  const deps = await mk();
  const res = await post(deps, { t: 'TOKEN' });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ result: 'refund_pending' });
  expect(deps.klix.refunds).toEqual(['p-K1']);
});

test('POST unknown token → 404', async () => {
  const res = await post(await mk(), { t: 'NOPE' });
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: 'not_found' });
});

test('POST invalid JSON or missing t → 400', async () => {
  const deps = await mk();
  for (const body of ['{oops', {}, { t: '' }, { t: 5 }]) {
    const res = await post(deps, body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid' });
  }
});
