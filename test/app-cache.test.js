import { createApp } from '../src/app.js';
import { makeTestDeps } from './helpers.js';

const now = new Date('2026-12-02T10:00:00Z');
const run = (deps) => createApp(deps).fetch(new Request('https://keramika.test/api/calendar'));

test('cache.match failure falls back to an uncached 200', async () => {
  const cache = { match: async () => { throw new Error('boom'); }, put: async () => {} };
  expect((await run(makeTestDeps({ now, cache }))).status).toBe(200);
});

test('cache.put failure does not 500', async () => {
  const cache = { match: async () => undefined, put: async () => { throw new Error('boom'); } };
  expect((await run(makeTestDeps({ now, cache }))).status).toBe(200);
});

test('put goes through waitUntil when available', async () => {
  const puts = [];
  const waited = [];
  const cache = { match: async () => undefined, put: async (k, r) => { puts.push(r); } };
  const res = await run(makeTestDeps({ now, cache, waitUntil: (p) => waited.push(p) }));
  expect(res.status).toBe(200);
  expect(waited).toHaveLength(1);
  await waited[0];
  expect(puts).toHaveLength(1);
});

test('a rejected waitUntil put is swallowed', async () => {
  const cache = { match: async () => undefined, put: async () => { throw new Error('boom'); } };
  const waited = [];
  await run(makeTestDeps({ now, cache, waitUntil: (p) => waited.push(p) }));
  await expect(waited[0]).resolves.toBeUndefined();
});
