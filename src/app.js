import { buildCalendar } from './calendar.js';
import { validateBookingInput } from './validate.js';
import { handleKlixEvent } from './payment.js';
import { getCancelInfo } from './cancel.js';
import { sha256Hex } from './ids.js';

export function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

async function getCalendar(request, deps) {
  const url = new URL(request.url);
  const useCache = deps.cache && url.searchParams.get('fresh') !== '1';
  const cacheKey = new Request(url.origin + url.pathname);
  if (useCache) {
    try {
      const hit = await deps.cache.match(cacheKey);
      if (hit) return hit;
    } catch (err) {
      console.warn('Calendar cache match failed', err);
    }
  }
  const now = deps.now();
  const [workshops, groups, bookings] = await Promise.all([
    deps.repo.listWorkshops(), deps.repo.listGroups(), deps.repo.listBookings(),
  ]);
  const body = { ...buildCalendar({ workshops, groups, bookings, now, config: deps.config }),
    turnstileSiteKey: deps.turnstileSiteKey };
  const res = json(200, body, { 'Cache-Control': `public, max-age=0, s-maxage=${deps.config.CALENDAR_CACHE_SECONDS}` });
  if (deps.cache) {
    const put = Promise.resolve()
      .then(() => deps.cache.put(cacheKey, res.clone()))
      .catch((err) => console.warn('Calendar cache put failed', err));
    if (deps.waitUntil) deps.waitUntil(put); else await put;
  }
  return res;
}

async function postBooking(request, deps) {
  let body;
  try { body = await request.json(); } catch { return json(400, { errors: { body: 'invalid' } }); }
  const v = validateBookingInput(body);
  if (!v.ok) return json(400, { errors: v.errors });
  const ip = request.headers.get('CF-Connecting-IP') ?? '';
  if (!(await deps.verifyTurnstile(v.value.turnstileToken, ip))) return json(403, { error: 'turnstile' });
  const r = await deps.lock(v.value.workshopId).reserve(v.value);
  if (r.ok) return json(201, { bookingId: r.bookingId, checkoutUrl: r.checkoutUrl });
  if (r.reason === 'not_found') return json(404, { error: 'not_found' });
  if (r.reason === 'payment_unavailable') return json(502, { error: 'payment_unavailable' });
  const out = { error: r.reason };
  if (r.seatsLeft !== undefined) out.seatsLeft = r.seatsLeft;
  return json(409, out);
}

async function getBookingStatus(request, deps, { id }) {
  const booking = await deps.repo.findBooking((b) => b.bookingId === id);
  if (!booking) return json(404, { error: 'not_found' });
  const w = await deps.repo.getWorkshop(booking.workshopId);
  if (!w) return json(404, { error: 'not_found' });
  return json(200, { status: booking.status, workshop: { group: w.group, date: w.date, start: w.start, end: w.end } });
}

async function klixCallback(request, deps) {
  const raw = await request.arrayBuffer();
  if (!(await deps.klix.verify(raw, request.headers.get('X-Signature') || ''))) return json(401, { error: 'invalid_signature' });
  let payload;
  try { payload = JSON.parse(new TextDecoder().decode(raw)); } catch { return json(400, { error: 'invalid_json' }); }
  await handleKlixEvent(deps, payload);
  return json(200, { ok: true });
}

async function getCancel(request, deps) {
  const r = await getCancelInfo(deps, new URL(request.url).searchParams.get('t') ?? '');
  return r.ok ? json(200, r.info) : json(404, { error: 'not_found' });
}

async function postCancel(request, deps) {
  let body;
  try { body = await request.json(); } catch { return json(400, { error: 'invalid' }); }
  if (typeof body?.t !== 'string' || body.t.trim() === '') return json(400, { error: 'invalid' });
  const hash = await sha256Hex(body.t);
  const booking = await deps.repo.findBooking((b) => b.cancelTokenHash !== '' && b.cancelTokenHash === hash);
  if (!booking) return json(404, { error: 'not_found' });
  const { result } = await deps.lock(booking.workshopId).cancel(hash);
  return result === 'not_found' ? json(404, { error: 'not_found' }) : json(200, { result });
}

async function devPay(request, deps) {
  if (!deps.devMode) return json(404, { error: 'not_found' });
  const id = new URL(request.url).searchParams.get('booking') ?? '';
  const booking = await deps.repo.findBooking((b) => b.bookingId === id);
  if (!booking) return json(404, { error: 'not_found' });
  await deps.lock(booking.workshopId).confirmPayment({ bookingId: id, purchaseId: booking.klixPurchaseId });
  return new Response(null, { status: 302, headers: { Location: `/?booking=${encodeURIComponent(id)}` } });
}

// Add routes here: [method, path pattern (":name" segments become params), handler(request, deps, params)].
const routes = [
  ['GET', '/api/calendar', getCalendar],
  ['POST', '/api/bookings', postBooking],
  ['GET', '/api/bookings/:id/status', getBookingStatus],
  ['POST', '/api/klix/callback', klixCallback],
  ['GET', '/api/cancel', getCancel],
  ['POST', '/api/cancel', postCancel],
  ['GET', '/api/dev/pay', devPay],
];

function matchPath(pattern, pathname) {
  const p = pattern.split('/');
  const a = pathname.split('/');
  if (p.length !== a.length) return null;
  const params = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) {
      if (!a[i]) return null;
      params[p[i].slice(1)] = decodeURIComponent(a[i]);
    } else if (p[i] !== a[i]) return null;
  }
  return params;
}

export function createApp(deps) {
  return {
    async fetch(request) {
      try {
        const { pathname } = new URL(request.url);
        for (const [method, path, handler] of routes) {
          if (request.method !== method) continue;
          const params = matchPath(path, pathname);
          if (params) return await handler(request, deps, params);
        }
        return json(404, { error: 'not_found' });
      } catch (err) {
        console.error('Unhandled error', err);
        return json(500, { error: 'server_error' });
      }
    },
  };
}
