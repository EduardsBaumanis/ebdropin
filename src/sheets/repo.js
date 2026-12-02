import { rigaToUtc } from '../time.js';
import { newWorkshopId } from '../ids.js';

export const WORKSHOP_HEADERS = ['id', 'date', 'start', 'end', 'group', 'price_eur', 'hidden'];
export const GROUP_HEADERS = ['name', 'ages', 'color'];
export const BOOKING_HEADERS = ['booking_id', 'workshop_id', 'workshop_label', 'first_name', 'seats', 'email',
  'phone', 'amount_eur', 'status', 'hold_expires_at', 'klix_purchase_id', 'cancel_token_hash', 'created_at',
  'paid_at', 'cancelled_at', 'consent_at', 'note'];

export const BOOKING_FIELDS = ['bookingId', 'workshopId', 'workshopLabel', 'firstName', 'seats', 'email', 'phone',
  'amountEur', 'status', 'holdExpiresAt', 'klixPurchaseId', 'cancelTokenHash', 'createdAt', 'paidAt',
  'cancelledAt', 'consentAt', 'note'];

export class BookingNotFoundError extends Error {
  constructor(id) {
    super(`Booking not found: ${id}`);
    this.name = 'BookingNotFoundError';
  }
}

const pad = (n) => String(n).padStart(2, '0');

function validYmd(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function parseSheetDate(v) {
  if (typeof v === 'number' && Number.isFinite(v)) {
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000).toISOString().slice(0, 10);
  }
  if (typeof v !== 'string') return null;
  const s = v.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return validYmd(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  if (m) return validYmd(+m[3], +m[2], +m[1]);
  return null;
}

export function parseSheetTime(v) {
  if (typeof v === 'number' && Number.isFinite(v)) {
    const mins = Math.round((v % 1) * 1440) % 1440;
    return `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
  }
  if (typeof v !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return `${pad(+m[1])}:${m[2]}`;
}

export function parsePrice(v) {
  let n = null;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && /^\s*\d+(?:[.,]\d+)?\s*$/.test(v)) n = Number(v.trim().replace(',', '.'));
  return n !== null && Number.isFinite(n) && n > 0 ? n : null;
}

const isHidden = (v) => v === true || v === 'TRUE' || v === 'true' || v === 'jā';
const str = (v) => (v === undefined || v === null ? '' : v);
const num = (v) => (v === '' || v === undefined || v === null ? 0 : Number(v));

function bookingFromRow(row, rowNumber) {
  const b = {};
  BOOKING_FIELDS.forEach((f, i) => { b[f] = str(row[i]); });
  b.seats = num(b.seats);
  b.amountEur = num(b.amountEur);
  b.rowNumber = rowNumber;
  return b;
}

const bookingToRow = (b) => BOOKING_FIELDS.map((f) => str(b[f]));

export function createRepo(sheets) {
  async function listWorkshops() {
    const rows = (await sheets.getValues('Workshops!A1:G')).slice(1);
    const existing = new Set(rows.map((r) => r[0]).filter((x) => x));
    const out = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const rowNumber = i + 2;
      if (r.every((c) => c === '' || c === undefined)) continue;
      const date = parseSheetDate(r[1]);
      const start = parseSheetTime(r[2]);
      const end = parseSheetTime(r[3]);
      const priceEur = parsePrice(r[5]);
      const group = String(str(r[4])).trim();
      if (!date || !start || !end || !priceEur || !group) {
        console.warn(`Skipping invalid Workshops row ${rowNumber}`);
        continue;
      }
      let id = r[0] ? String(r[0]) : '';
      if (!id) {
        id = newWorkshopId(existing);
        existing.add(id);
        await sheets.updateRange(`Workshops!A${rowNumber}`, [[id]]);
      }
      out.push({ id, date, start, end, group, priceEur, hidden: isHidden(r[6]),
        startsAt: rigaToUtc(date, start), label: `${date} ${start} ${group}`, rowNumber });
    }
    return out;
  }

  async function listGroups() {
    const rows = (await sheets.getValues('Groups!A1:C')).slice(1);
    return rows.filter((r) => str(r[0]) !== '')
      .map((r) => ({ name: String(r[0]), ages: str(r[1]), color: str(r[2]) }));
  }

  async function listBookings() {
    const rows = (await sheets.getValues('Bookings!A1:Q')).slice(1);
    const out = [];
    rows.forEach((r, i) => { if (str(r[0]) !== '') out.push(bookingFromRow(r, i + 2)); });
    return out;
  }

  return {
    listWorkshops,
    listGroups,
    listBookings,
    async getWorkshop(id) {
      return (await listWorkshops()).find((w) => w.id === id) ?? null;
    },
    async appendBooking(b) {
      await sheets.appendRow('Bookings', bookingToRow(b));
    },
    async findBooking(pred) {
      return (await listBookings()).find(pred) ?? null;
    },
    async updateBooking(bookingId, patch) {
      const existing = (await listBookings()).find((b) => b.bookingId === bookingId);
      if (!existing) throw new BookingNotFoundError(bookingId);
      const { rowNumber } = existing;
      const merged = { ...existing, ...patch, bookingId, rowNumber };
      await sheets.updateRange(`Bookings!A${rowNumber}:Q${rowNumber}`, [bookingToRow(merged)]);
      return merged;
    },
  };
}
