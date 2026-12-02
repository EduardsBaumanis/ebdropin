import { rigaDateOf, addDays } from '../time.js';
import { WORKSHOP_HEADERS, GROUP_HEADERS, BOOKING_HEADERS } from '../sheets/repo.js';

const GROUPS = [
  ['Bērni', '8–12', '#E8A33D'],
  ['Jaunieši', '13–16', '#3D8FE8'],
  ['Vakara grupa', '17+', '#7A4FD1'],
];

// [day offset from Riga today, start, end, group, price, hidden]
const SLOTS = [
  [1, '16:00', '17:30', 'Bērni', 25],
  [3, '17:00', '18:30', 'Jaunieši', 28],
  [3, '19:00', '21:00', 'Vakara grupa', 35],
  [5, '11:00', '12:30', 'Bērni', 25],
  [8, '10:00', '11:30', 'Bērni', 25],
  [8, '14:00', '15:30', 'Jaunieši', 28],
  [8, '18:30', '20:30', 'Vakara grupa', 35],
  [12, '17:00', '18:30', 'Jaunieši', 28],
  [15, '16:00', '17:30', 'Bērni', 25],
  [19, '19:00', '21:00', 'Vakara grupa', 35],
  [24, '16:00', '17:30', 'Jaunieši', 28],
  [27, '11:00', '12:30', 'Bērni', 25, true],
];

const BOOKING_FIELDS = ['bookingId', 'workshopId', 'workshopLabel', 'firstName', 'seats', 'email', 'phone',
  'amountEur', 'status', 'holdExpiresAt', 'klixPurchaseId', 'cancelTokenHash', 'createdAt', 'paidAt',
  'cancelledAt', 'consentAt', 'note'];

export function seedDevData(now) {
  const today = rigaDateOf(now);
  const workshops = SLOTS.map(([offset, start, end, group, priceEur, hidden], i) => ({
    id: `w-dev${String(i + 1).padStart(2, '0')}`, date: addDays(today, offset), start, end, group, priceEur,
    hidden: !!hidden,
  }));

  const nowIso = now.toISOString();
  let n = 0;
  const booking = (w, firstName, seats, status = 'paid', extra = {}) => {
    n += 1;
    const id = `D${String(n).padStart(4, '0')}`;
    return {
      bookingId: id, workshopId: w.id, workshopLabel: `${w.date} ${w.start} ${w.group}`, firstName, seats,
      email: `${firstName.toLowerCase()}${n}@example.com`, phone: `+3712000${String(1000 + n)}`,
      amountEur: seats * w.priceEur, status, holdExpiresAt: '', klixPurchaseId: `p-${id}`, cancelTokenHash: '',
      createdAt: nowIso, paidAt: status === 'paid' ? nowIso : '', cancelledAt: '', consentAt: nowIso, note: '',
      ...extra,
    };
  };

  const [, w2, , , w5, , , , , , , w12] = workshops;
  const holdUntil = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
  const bookings = [
    // Full workshop: 8 paid seats.
    booking(workshops[0], 'Anna', 2), booking(workshops[0], 'Jānis', 1), booking(workshops[0], 'Līga', 3),
    booking(workshops[0], 'Mārtiņš', 2),
    // Mixed: paid with companions, an active hold, a cancelled and a refunded booking.
    booking(w5, 'Kristīne', 2), booking(w5, 'Edgars', 1),
    booking(w5, 'Ieva', 1, 'held', { holdExpiresAt: holdUntil }),
    booking(w5, 'Roberts', 2, 'cancelled', { cancelledAt: nowIso }),
    booking(w2, 'Laura', 1), booking(w2, 'Andris', 2, 'refunded', { cancelledAt: nowIso }),
    // Hidden workshop with a booking that must never surface.
    booking(w12, 'Dace', 1),
  ];

  const toRow = (b) => BOOKING_FIELDS.map((f) => b[f] ?? '');
  return {
    Workshops: [WORKSHOP_HEADERS, ...workshops.map((w) => [w.id, w.date, w.start, w.end, w.group, w.priceEur, w.hidden ? 'TRUE' : ''])],
    Groups: [GROUP_HEADERS, ...GROUPS],
    Bookings: [BOOKING_HEADERS, ...bookings.map(toRow)],
  };
}
