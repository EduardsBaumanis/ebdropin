import { newWorkshopId, newBookingId, newCancelToken, sha256Hex } from '../src/ids.js';

test('booking id avoids existing ids', () => {
  let calls = 0;
  const rnd = (n) => new Uint8Array(n).fill(calls++ === 0 ? 0 : 1);
  expect(newBookingId(new Set(['AAAAA']), rnd)).toBe('BBBBB');
});

test('workshop id avoids existing ids', () => {
  let calls = 0;
  const rnd = (n) => new Uint8Array(n).fill(calls++ === 0 ? 0 : 1);
  expect(newWorkshopId(new Set(['w-aaaaaa']), rnd)).toBe('w-bbbbbb');
});

test('formats', async () => {
  expect(newWorkshopId(new Set())).toMatch(/^w-[a-z0-9]{6}$/);
  expect(newBookingId(new Set())).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/);
  expect(newCancelToken()).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
