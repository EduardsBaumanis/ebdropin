import { formatDateLv, formatDayHeading, formatPrice, formatSeats, formatSeatsLeft, formatName } from '../public/js/format.js';

test('formatDateLv', () => {
  expect(formatDateLv('2026-12-15')).toBe('15.12.2026');
  expect(formatDateLv('2026-01-05')).toBe('05.01.2026');
});

test('formatDayHeading', () => {
  expect(formatDayHeading('2026-12-15')).toBe('otrdiena, 15. decembris');
  expect(formatDayHeading('2026-12-20')).toBe('svētdiena, 20. decembris');
  expect(formatDayHeading('2026-12-14')).toBe('pirmdiena, 14. decembris');
});

test('formatPrice', () => {
  expect(formatPrice(25)).toBe('25,00 €');
  expect(formatPrice(25.5)).toBe('25,50 €');
});

test('formatSeats', () => {
  expect([1, 2, 11, 21].map(formatSeats)).toEqual(['1 vieta', '2 vietas', '11 vietas', '21 vieta']);
});

test('formatSeatsLeft', () => {
  expect([0, 1, 2, 8, 21].map(formatSeatsLeft)).toEqual(['Pilns', '1 brīva vieta', '2 brīvas vietas', '8 brīvas vietas', '21 brīva vieta']);
  expect(formatSeatsLeft(11)).toBe('11 brīvas vietas');
});

test('formatName', () => {
  expect(formatName('Anna', 1)).toBe('Anna');
  expect(formatName('Anna', 3)).toBe('Anna +2');
});
