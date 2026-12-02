import { createApp } from '../src/app.js';
import { makeTestDeps } from './helpers.js';

const now = new Date('2026-12-02T10:00:00Z');
const workshop = { id: 'w-1', date: '2026-12-10', start: '10:00', end: '12:00', group: 'Bērni', priceEur: 25, hidden: false };
const get = (app, path) => app.fetch(new Request('https://keramika.test' + path));

function fakeCache() {
  const store = new Map();
  return {
    store, matches: 0,
    async match(req) { const r = store.get(req.url); if (r) this.matches++; return r?.clone(); },
    async put(req, res) { store.set(req.url, res); },
  };
}

test('GET /api/calendar', async () => {
  const res = await get(createApp(makeTestDeps({ now, workshops: [workshop] })), '/api/calendar');
  expect(res.status).toBe(200);
  expect(res.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=30');
  const body = await res.json();
  expect(body.turnstileSiteKey).toBe('test-site-key');
  expect(body.workshops.map((w) => w.id)).toEqual(['w-1']);
});

test('unknown api route → 404', async () => {
  const res = await get(createApp(makeTestDeps({ now })), '/api/nope');
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: 'not_found' });
});

test('calendar is cached by URL without query; fresh=1 bypasses cache', async () => {
  const cache = fakeCache();
  const deps = makeTestDeps({ now, workshops: [workshop], cache });
  const app = createApp(deps);
  await get(app, '/api/calendar?x=1');
  expect([...cache.store.keys()]).toEqual(['https://keramika.test/api/calendar']);
  deps.sheets.tabs.Workshops.push(['w-2', '2026-12-11', '10:00', '12:00', 'Bērni', 25, '']);
  const second = await (await get(app, '/api/calendar')).json();
  expect(cache.matches).toBe(1);
  expect(second.workshops).toHaveLength(1);
  const fresh = await (await get(app, '/api/calendar?fresh=1')).json();
  expect(cache.matches).toBe(1);
  expect(fresh.workshops).toHaveLength(2);
});
