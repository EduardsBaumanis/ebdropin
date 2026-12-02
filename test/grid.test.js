import { buildWeeks } from '../public/js/grid.js';

describe('buildWeeks', () => {
  test('Monday-start weeks with null outside the range', () => {
    const w = buildWeeks('2026-12-02', '2026-12-31');
    expect(w).toHaveLength(5);
    expect(w[0]).toEqual([null, null, '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(w[4]).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null]);
  });

  test('a range starting on Monday and ending on Sunday has no nulls', () => {
    const w = buildWeeks('2026-12-07', '2026-12-13');
    expect(w).toEqual([['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']]);
  });

  test('a Sunday start gives a first week with six leading nulls', () => {
    const w = buildWeeks('2026-12-06', '2026-12-07');
    expect(w).toEqual([
      [null, null, null, null, null, null, '2026-12-06'],
      ['2026-12-07', null, null, null, null, null, null],
    ]);
  });
});
