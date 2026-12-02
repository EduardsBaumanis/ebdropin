import { CONFIG } from './config.js';

const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: CONFIG.TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

function parts(instant) {
  const p = {};
  for (const { type, value } of fmt.formatToParts(instant)) p[type] = value;
  return p;
}

// Riga offset from UTC, in milliseconds, at the given instant.
function offsetMs(instant) {
  const p = parts(instant);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return asUtc - Math.floor(instant.getTime() / 60000) * 60000;
}

export function rigaToUtc(date, time) {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const local = Date.UTC(y, mo - 1, d, h, mi);
  const guess = new Date(local - offsetMs(new Date(local)));
  return new Date(local - offsetMs(guess));
}

export function rigaDateOf(instant) {
  const p = parts(instant);
  return `${p.year}-${p.month}-${p.day}`;
}

export function rigaTimeOf(instant) {
  const p = parts(instant);
  return `${p.hour}:${p.minute}`;
}

export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
