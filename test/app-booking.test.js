import { createApp } from '../src/app.js';
import { makeTestDeps } from './helpers.js';

const now = new Date('2026-12-02T10:00:00Z');
const w1 = { id: 'w1', date: '2026-12-15', start: '16:00', end: '17:30', group: 'Bērni', priceEur: 25, hidden: false };
const body = { workshopId: 'w1', firstName: 'Anna', seats: 1, email: 'anna@secret.lv', phone: '+371 20000000', consent: true, turnstileToken: 't' };
const post = (app, b, headers = {}) => app.fetch(new Request('https://keramika.test/api/bookings', {
  method: 'POST', headers, body: typeof b === 'string' ? b : JSON.stringify(b) }));

test('invalid input → 400 with field errors', async () => {
  const res = await post(createApp(makeTestDeps({ now, workshops: [w1] })), { ...body, email: 'x@' });
  expect(res.status).toBe(400);
  expect((await res.json()).errors.email).toBe('invalid');
});

test('invalid JSON → 400', async () => {
  const res = await post(createApp(makeTestDeps({ now, workshops: [w1] })), '{nope');
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ errors: { body: 'invalid' } });
});

test('turnstile failure → 403, ip passed from CF-Connecting-IP', async () => {
  const verifyTurnstile = vi.fn(async () => false);
  const res = await post(createApp(makeTestDeps({ now, workshops: [w1], verifyTurnstile })), body, { 'CF-Connecting-IP': '9.9.9.9' });
  expect(res.status).toBe(403);
  expect(await res.json()).toEqual({ error: 'turnstile' });
  expect(verifyTurnstile).toHaveBeenCalledWith('t', '9.9.9.9');
});

test('ok → 201 with bookingId and checkoutUrl', async () => {
  const res = await post(createApp(makeTestDeps({ now, workshops: [w1] })), body);
  expect(res.status).toBe(201);
  const j = await res.json();
  expect(j.bookingId).toBeTruthy();
  expect(j.checkoutUrl).toContain(j.bookingId);
});

test('full → 409 insufficient with seatsLeft', async () => {
  const bookings = [{ bookingId: 'P8', workshopId: 'w1', firstName: 'X', seats: 8, status: 'paid', paidAt: '2026-12-01T10:00:00.000Z' }];
  const res = await post(createApp(makeTestDeps({ now, workshops: [w1], bookings })), body);
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({ error: 'insufficient', seatsLeft: 0 });
});

test('unknown workshop → 404; Klix failure → 502', async () => {
  const deps = makeTestDeps({ now, workshops: [w1] });
  const app = createApp(deps);
  expect((await post(app, { ...body, workshopId: 'nope' })).status).toBe(404);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  deps.klix.failNextCreate = true;
  const res = await post(app, body);
  expect(res.status).toBe(502);
  expect(await res.json()).toEqual({ error: 'payment_unavailable' });
  vi.restoreAllMocks();
});

test('GET status returns status and workshop only, 404 for unknown', async () => {
  const deps = makeTestDeps({ now, workshops: [w1] });
  const app = createApp(deps);
  const { bookingId } = await (await post(app, body)).json();
  const res = await app.fetch(new Request(`https://keramika.test/api/bookings/${bookingId}/status`));
  expect(res.status).toBe(200);
  const j = await res.json();
  expect(j).toEqual({ status: 'held', workshop: { group: 'Bērni', date: '2026-12-15', start: '16:00', end: '17:30' } });
  const text = JSON.stringify(j);
  expect(text).not.toContain('anna@secret.lv');
  expect(text).not.toContain('20000000');
  const miss = await app.fetch(new Request('https://keramika.test/api/bookings/ZZZZZ/status'));
  expect(miss.status).toBe(404);
});

test('thrown handler error → 500 server_error', async () => {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  const deps = makeTestDeps({ now, workshops: [w1] });
  deps.repo.listWorkshops = async () => { throw new Error('boom'); };
  const res = await createApp(deps).fetch(new Request('https://keramika.test/api/calendar'));
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ error: 'server_error' });
  expect(spy).toHaveBeenCalled();
  vi.restoreAllMocks();
});
