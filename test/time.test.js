import { rigaToUtc, rigaDateOf, addDays, rigaTimeOf } from '../src/time.js';
test('winter time is UTC+2', () =>
  expect(rigaToUtc('2026-12-15', '16:00').toISOString()).toBe('2026-12-15T14:00:00.000Z'));
test('summer time is UTC+3', () =>
  expect(rigaToUtc('2026-07-01', '10:00').toISOString()).toBe('2026-07-01T07:00:00.000Z'));
test('converts across DST', () => {
  expect(rigaToUtc('2026-03-29', '02:00').toISOString()).toBe('2026-03-29T00:00:00.000Z');
  expect(rigaToUtc('2026-03-29', '04:00').toISOString()).toBe('2026-03-29T01:00:00.000Z');
});
test('rigaDateOf crosses midnight', () =>
  expect(rigaDateOf(new Date('2026-12-02T22:30:00Z'))).toBe('2026-12-03'));
test('rigaTimeOf', () => expect(rigaTimeOf(new Date('2026-12-15T14:00:00Z'))).toBe('16:00'));
test('addDays across year end', () => expect(addDays('2026-12-31', 1)).toBe('2027-01-01'));
