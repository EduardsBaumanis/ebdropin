import { buildCalendar } from '../src/calendar.js';
import { CONFIG } from '../src/config.js';
import { rigaToUtc } from '../src/time.js';
import { DEFAULT_GROUPS } from './helpers.js';

const now = new Date('2026-12-02T10:00:00Z');
const ws = (id, date, start, group = 'Bērni', hidden = false) =>
  ({ id, date, start, end: '23:00', group, priceEur: 25, hidden, startsAt: rigaToUtc(date, start) });
const bk = (bookingId, workshopId, extra) => ({ bookingId, workshopId, firstName: 'Anna', seats: 1, status: 'paid',
  holdExpiresAt: '', paidAt: '2026-12-01T10:00:00Z', email: 'anna@example.com', phone: '+371 2000 0000',
  cancelTokenHash: 'abc', ...extra });
const run = (workshops, bookings = []) =>
  buildCalendar({ workshops, groups: DEFAULT_GROUPS, bookings, now, config: CONFIG });

test('window, started, hidden and unknown group filtering', () => {
  const cal = run([
    ws('a', '2026-12-02', '11:00'), ws('b', '2026-12-02', '18:00'), ws('d', '2027-01-01', '10:00'),
    ws('c', '2026-12-31', '10:00'), ws('h', '2026-12-03', '10:00', 'Bērni', true),
    ws('u', '2026-12-03', '12:00', 'Nezināms'),
  ]);
  expect(cal.from).toBe('2026-12-02');
  expect(cal.to).toBe('2026-12-31');
  expect(cal.workshops.map((w) => w.date + ' ' + w.start)).toEqual(['2026-12-02 18:00', '2026-12-31 10:00']);
  expect(cal.groups).toEqual(DEFAULT_GROUPS);
});

test('seatsLeft, names and color', () => {
  const cal = run([ws('w1', '2026-12-10', '10:00')], [
    bk('b1', 'w1', { seats: 2 }), bk('b2', 'w1', { firstName: 'Jānis', seats: 1, status: 'cancelled' }),
    bk('b3', 'w1', { firstName: 'Pēteris', status: 'held', holdExpiresAt: '2026-12-02T10:10:00Z', paidAt: '' }),
    bk('b4', 'w1', { firstName: 'Liene', status: 'held', holdExpiresAt: '2026-12-02T09:00:00Z', paidAt: '' }),
    bk('b5', 'other'),
  ]);
  const w = cal.workshops[0];
  expect(w.seatsLeft).toBe(5);
  expect(w.names).toEqual(['Anna +1']);
  expect(w.color).toBe('#E8A33D');
});

test('never leaks contact data', () => {
  const cal = run([ws('w1', '2026-12-10', '10:00')], [bk('b1', 'w1')]);
  expect(JSON.stringify(cal)).not.toMatch(/anna@example\.com|\+371 2000 0000|cancelTokenHash|email|phone/);
});
