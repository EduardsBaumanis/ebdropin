import { seatsTaken, seatsLeft, publicNames, refundDeadline, isRefundEligible } from '../src/seats.js';

const now = new Date('2026-12-02T10:00:00Z');
const b = (status, seats, extra = {}) => ({ workshopId: 'w1', status, seats, firstName: 'X', paidAt: '', holdExpiresAt: '', ...extra });
const bookings = [
  b('paid', 2, { firstName: 'Anna', paidAt: '2026-12-01T10:00:00Z' }),
  b('held', 1, { holdExpiresAt: '2026-12-02T10:05:00Z' }),
  b('held', 3, { holdExpiresAt: '2026-12-02T09:59:00Z' }),
  b('cancelled', 2), b('refund_pending', 1), b('refunded', 1), b('expired', 1),
  b('paid', 1, { firstName: 'Jānis', paidAt: '2026-11-30T10:00:00Z' }),
  b('paid', 5, { workshopId: 'w2' }),
];

test('seatsTaken counts paid + active holds only', () => expect(seatsTaken(bookings, 'w1', now)).toBe(4));
test('seatsTaken can exclude one booking', () => {
  const withId = bookings.map((x, i) => ({ ...x, bookingId: 'B' + i }));
  expect(seatsTaken(withId, 'w1', now, 'B1')).toBe(3);
});
test('seatsLeft', () => expect(seatsLeft(bookings, 'w1', now, 8)).toBe(4));
test('seatsLeft never below 0', () => expect(seatsLeft(bookings, 'w1', now, 2)).toBe(0));
test('publicNames paid only, ordered by paidAt', () => expect(publicNames(bookings, 'w1')).toEqual(['Jānis', 'Anna +1']));
test('refundDeadline is start minus 48h', () => {
  const w = { startsAt: new Date('2026-12-04T10:00:00Z') };
  expect(refundDeadline(w).toISOString()).toBe('2026-12-02T10:00:00.000Z');
});
test('refund eligibility is inclusive at 48h', () => {
  const w = { startsAt: new Date('2026-12-04T10:00:00Z') };
  expect(isRefundEligible(w, new Date('2026-12-02T10:00:00Z'))).toBe(true);
  expect(isRefundEligible(w, new Date('2026-12-02T10:00:01Z'))).toBe(false);
});
