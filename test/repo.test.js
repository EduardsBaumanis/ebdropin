import { createRepo, BookingNotFoundError, WORKSHOP_HEADERS, GROUP_HEADERS, BOOKING_HEADERS,
  parseSheetDate, parseSheetTime, parsePrice } from '../src/sheets/repo.js';
import { createFakeSheets } from '../src/dev/fakes.js';

const H = { Workshops: WORKSHOP_HEADERS, Groups: GROUP_HEADERS, Bookings: BOOKING_HEADERS };
const emptyTabs = (h) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k, [v]]));

const booking = (id, extra = {}) => ({
  bookingId: id, workshopId: 'w-aaaaaa', workshopLabel: '2026-12-15 16:00 Bērni', firstName: 'Anna',
  seats: 2, email: 'a@b.lv', phone: '+37120000000', amountEur: 50, status: 'pending',
  holdExpiresAt: '2026-12-02T10:00:00.000Z', klixPurchaseId: 'kp1', cancelTokenHash: 'abc',
  createdAt: '2026-12-02T09:45:00.000Z', paidAt: '', cancelledAt: '', consentAt: '2026-12-02T09:45:00.000Z',
  note: 'hi', ...extra,
});

test('parses serial, Latvian and ISO formats', async () => {
  const sheets = createFakeSheets({ ...emptyTabs(H), Workshops: [H.Workshops,
    ['', 46371, 0.6666666667, 0.7291666667, 'Bērni', 25, ''],
    ['w-b', '15.12.2026', '9:00', '10:30', 'Jaunieši', '25,50', ''],
    ['w-c', '2026-12-16', '18:00', '20:30', 'Vakara grupa', 35, 'TRUE']] });
  const [a, b, c] = await createRepo(sheets).listWorkshops();
  expect(a).toMatchObject({ date: '2026-12-15', start: '16:00', end: '17:30', priceEur: 25, hidden: false,
    label: '2026-12-15 16:00 Bērni', rowNumber: 2 });
  expect(a.id).toMatch(/^w-[a-z0-9]{6}$/);
  expect(sheets.tabs.Workshops[1][0]).toBe(a.id);
  expect(a.startsAt.toISOString()).toBe('2026-12-15T14:00:00.000Z');
  expect(b).toMatchObject({ id: 'w-b', date: '2026-12-15', start: '09:00', end: '10:30', priceEur: 25.5 });
  expect(c.hidden).toBe(true);
});

test('skips unparseable rows', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const sheets = createFakeSheets({ ...emptyTabs(H), Workshops: [H.Workshops,
    ['w-1', 'rīt', '16:00', '17:30', 'Bērni', 25, ''],
    ['w-2', '2026-12-15', '', '17:30', 'Bērni', 25, ''],
    ['w-3', '2026-12-15', '16:00', '17:30', 'Bērni', '', ''],
    ['w-4', '2026-12-15', '16:00', '17:30', 'Bērni', 0, ''],
    ['w-ok', '2026-12-15', '16:00', '17:30', 'Bērni', 25, '']] });
  const list = await createRepo(sheets).listWorkshops();
  expect(list.map((w) => w.id)).toEqual(['w-ok']);
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
});

test('hidden accepts true, TRUE and jā', async () => {
  const row = (id, h) => [id, '2026-12-15', '16:00', '17:30', 'G', 10, h];
  const sheets = createFakeSheets({ ...emptyTabs(H), Workshops: [H.Workshops,
    row('w-1', true), row('w-2', 'true'), row('w-3', 'jā'), row('w-4', 'FALSE'), row('w-5', '')] });
  const list = await createRepo(sheets).listWorkshops();
  expect(list.map((w) => w.hidden)).toEqual([true, true, true, false, false]);
});

test('listGroups maps rows and skips blanks', async () => {
  const sheets = createFakeSheets({ ...emptyTabs(H), Groups: [H.Groups,
    ['Bērni', '6-12', '#ff0000'], ['', '', ''], ['Jaunieši', '13-17']] });
  expect(await createRepo(sheets).listGroups()).toEqual([
    { name: 'Bērni', ages: '6-12', color: '#ff0000' },
    { name: 'Jaunieši', ages: '13-17', color: '' },
  ]);
});

test('parse helpers', () => {
  expect(parseSheetDate(46371)).toBe('2026-12-15');
  expect(parseSheetDate('1.2.2027')).toBe('2027-02-01');
  expect(parseSheetDate('2026-13-45')).toBeNull();
  expect(parseSheetTime('9:05')).toBe('09:05');
  expect(parseSheetTime('25:00')).toBeNull();
  expect(parsePrice('12.5')).toBe(12.5);
  expect(parsePrice('abc')).toBeNull();
});

test('appendBooking + findBooking round-trip', async () => {
  const sheets = createFakeSheets(emptyTabs(H));
  const repo = createRepo(sheets);
  await repo.appendBooking(booking('K1'));
  await repo.appendBooking(booking('K2', { seats: 1, amountEur: 25.5, status: 'paid' }));
  const found = await repo.findBooking((b) => b.bookingId === 'K1');
  expect(found).toEqual({ ...booking('K1'), rowNumber: 2 });
  expect(typeof found.seats).toBe('number');
  expect(typeof found.amountEur).toBe('number');
  const k2 = await repo.findBooking((b) => b.status === 'paid');
  expect(k2).toMatchObject({ bookingId: 'K2', seats: 1, amountEur: 25.5, rowNumber: 3 });
  expect(await repo.findBooking(() => false)).toBeNull();
  expect(await repo.listBookings()).toHaveLength(2);
});

test('updateBooking finds the row by id after rows shift', async () => {
  const sheets = createFakeSheets(emptyTabs(H));
  const repo = createRepo(sheets);
  await repo.appendBooking(booking('K1'));
  await repo.appendBooking(booking('K2'));
  await repo.appendBooking(booking('K3'));
  sheets.tabs.Bookings.splice(1, 1);
  const updated = await repo.updateBooking('K3', { status: 'paid', paidAt: '2026-12-02T10:00:00.000Z' });
  expect(updated).toMatchObject({ bookingId: 'K3', status: 'paid', rowNumber: 3 });
  const rows = sheets.tabs.Bookings;
  expect(rows).toHaveLength(3);
  expect(rows[1][0]).toBe('K2');
  expect(rows[1][8]).toBe('pending');
  expect(rows[2][0]).toBe('K3');
  expect(rows[2][8]).toBe('paid');
  expect(rows.filter((r) => r[0] === 'K3')).toHaveLength(1);
});

test('updateBooking throws for unknown id', async () => {
  const repo = createRepo(createFakeSheets(emptyTabs(H)));
  await expect(repo.updateBooking('NOPE', {})).rejects.toBeInstanceOf(BookingNotFoundError);
});

test('getWorkshop finds by id', async () => {
  const sheets = createFakeSheets({ ...emptyTabs(H), Workshops: [H.Workshops,
    ['w-x', '2026-12-15', '16:00', '17:30', 'Bērni', 25, '']] });
  const repo = createRepo(sheets);
  expect((await repo.getWorkshop('w-x')).group).toBe('Bērni');
  expect(await repo.getWorkshop('nope')).toBeNull();
});

test('fake sheets: delay and range updates', async () => {
  const sheets = createFakeSheets({ T: [['h'], ['a', 'b']] }, { delayMs: 1 });
  await sheets.updateRange('T!B2', [['z']]);
  await sheets.updateRange('T!A2:B2', [['x', 'y']]);
  const v = await sheets.getValues('T!A1:B');
  expect(v).toEqual([['h'], ['x', 'y']]);
  v[1][0] = 'mutated';
  expect(sheets.tabs.T[1][0]).toBe('x');
});
