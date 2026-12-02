import { CONFIG } from '../src/config.js';
import { createFakeSheets, createFakeKlix, createFakeEmail } from '../src/dev/fakes.js';
import { createInProcessLock } from '../src/lock.js';
import { createRepo, WORKSHOP_HEADERS, GROUP_HEADERS, BOOKING_HEADERS } from '../src/sheets/repo.js';

export const TEST_BUSINESS = {
  name: 'Keramikas Studija SIA', regNo: '40000000000', address: 'Rīga, Testa iela 1',
  email: 'info@keramika.test', phone: '+371 20000000', vat: 'nav PVN maksātājs',
};

export const DEFAULT_GROUPS = [
  { name: 'Bērni', ages: '8–12', color: '#E8A33D' },
  { name: 'Jaunieši', ages: '13–16', color: '#3D8FE8' },
  { name: 'Vakara grupa', ages: '17+', color: '#7A4FD1' },
];

const BOOKING_FIELDS = ['bookingId', 'workshopId', 'workshopLabel', 'firstName', 'seats', 'email', 'phone',
  'amountEur', 'status', 'holdExpiresAt', 'klixPurchaseId', 'cancelTokenHash', 'createdAt', 'paidAt',
  'cancelledAt', 'consentAt', 'note'];

const workshopRow = (w) => [w.id, w.date, w.start, w.end, w.group, w.priceEur, w.hidden ? 'TRUE' : ''];
const groupRow = (g) => [g.name, g.ages, g.color];
const bookingRow = (b) => BOOKING_FIELDS.map((f) => b[f] ?? '');

// `overrides` is merged last so later tasks can add/replace klix, email, lock, devMode, cache, etc.
export function makeTestDeps({ now, workshops = [], groups = DEFAULT_GROUPS, bookings = [], delayMs = 0, ...overrides }) {
  const sheets = createFakeSheets({
    Workshops: [WORKSHOP_HEADERS, ...workshops.map(workshopRow)],
    Groups: [GROUP_HEADERS, ...groups.map(groupRow)],
    Bookings: [BOOKING_HEADERS, ...bookings.map(bookingRow)],
  }, { delayMs });
  const deps = {
    sheets,
    repo: createRepo(sheets),
    config: CONFIG,
    siteUrl: 'https://keramika.test',
    business: TEST_BUSINESS,
    turnstileSiteKey: 'test-site-key',
    cache: null,
    verifyTurnstile: async () => true,
    now: () => now,
    klix: createFakeKlix(),
    email: createFakeEmail(),
    ...overrides,
  };
  if (!overrides.lock) deps.lock = createInProcessLock(() => deps);
  return deps;
}
