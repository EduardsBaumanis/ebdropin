import { buildCalendar } from './calendar.js';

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
    const hit = await deps.cache.match(cacheKey);
    if (hit) return hit;
  }
  const now = deps.now();
  const [workshops, groups, bookings] = await Promise.all([
    deps.repo.listWorkshops(), deps.repo.listGroups(), deps.repo.listBookings(),
  ]);
  const body = { ...buildCalendar({ workshops, groups, bookings, now, config: deps.config }),
    turnstileSiteKey: deps.turnstileSiteKey };
  const res = json(200, body, { 'Cache-Control': `public, max-age=${deps.config.CALENDAR_CACHE_SECONDS}` });
  if (deps.cache) await deps.cache.put(cacheKey, res.clone());
  return res;
}

// Add routes here: [method, path, handler(request, deps, params)].
const routes = [
  ['GET', '/api/calendar', getCalendar],
];

export function createApp(deps) {
  return {
    async fetch(request) {
      const { pathname } = new URL(request.url);
      for (const [method, path, handler] of routes) {
        if (request.method === method && pathname === path) return handler(request, deps);
      }
      return json(404, { error: 'not_found' });
    },
  };
}
