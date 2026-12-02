// Latvian formatting helpers. No imports: also loaded directly in the browser.
const WEEKDAYS = ['svētdiena', 'pirmdiena', 'otrdiena', 'trešdiena', 'ceturtdiena', 'piektdiena', 'sestdiena'];
const MONTHS = ['janvāris', 'februāris', 'marts', 'aprīlis', 'maijs', 'jūnijs', 'jūlijs', 'augusts',
  'septembris', 'oktobris', 'novembris', 'decembris'];

const isSingular = (n) => n % 10 === 1 && n % 100 !== 11;

export function formatDateLv(date) {
  const [y, m, d] = date.split('-');
  return `${d}.${m}.${y}`;
}

export function formatDayHeading(date) {
  const [y, m, d] = date.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday}, ${d}. ${MONTHS[m - 1]}`;
}

export function formatPrice(eur) {
  return `${eur.toFixed(2).replace('.', ',')} €`;
}

export function formatSeats(n) {
  return `${n} ${isSingular(n) ? 'vieta' : 'vietas'}`;
}

export function formatSeatsLeft(n) {
  if (n <= 0) return 'Pilns';
  return `${n} ${isSingular(n) ? 'brīva vieta' : 'brīvas vietas'}`;
}

export function formatName(firstName, seats) {
  return seats > 1 ? `${firstName} +${seats - 1}` : firstName;
}
