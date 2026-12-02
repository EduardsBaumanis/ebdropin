import { Mutex } from '../src/mutex.js';

test('serializes and survives rejection', async () => {
  const m = new Mutex(); const log = [];
  const job = (n, fail) => m.run(async () => { log.push('s' + n); await new Promise((r) => setTimeout(r, 5)); log.push('e' + n); if (fail) throw new Error(); });
  await Promise.allSettled([job(1, true), job(2)]);
  expect(log).toEqual(['s1', 'e1', 's2', 'e2']);
});

test('returns the function result', async () => {
  expect(await new Mutex().run(async () => 42)).toBe(42);
});
