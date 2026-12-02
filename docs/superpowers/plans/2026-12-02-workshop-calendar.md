# Pottery Workshop Calendar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Latvian-language page showing the next 30 days of pottery workshops. Visitors can book seats, pay with Klix and cancel themselves. It is backed by Google Sheets, runs on one Cloudflare Worker and is deployed from GitHub.

**Architecture:**
- A single Cloudflare Worker serves the static frontend from `public/` and a JSON API under `/api/*`.
- All seat-changing operations (reserve, confirm payment, cancel) run through a per-workshop `WorkshopLock` Durable Object, which serializes them with an in-memory mutex.
- Google Sheets is the only data store.
- Business logic lives in plain functions that take an injected `deps` object, so it is unit-tested in Node against in-memory fakes. Only the thin `src/index.js` / `src/lock-do.js` entry points touch Cloudflare-specific APIs.

**Tech Stack:**
- Cloudflare Workers with Static Assets and Durable Objects (SQLite class)
- Plain ES modules with no runtime npm dependencies
- Google Sheets REST API v4 (service account JWT via WebCrypto)
- Klix API v1, Resend, Cloudflare Turnstile
- Dev only: `wrangler`, `vitest`

**Spec:** `docs/superpowers/specs/2026-12-02-workshop-calendar-design.md`

## Global Constraints

- All user-facing text (page, emails, error messages) is in **Latvian**.
- All workshop dates and times are **Europe/Riga** local. The server compares UTC instants converted with `src/time.js`, and never uses the runtime's local time zone.
- Config values: `CAPACITY=8`, `HOLD_MINUTES=15` (Klix deadline), `HOLD_GRACE_MINUTES=2` (internal hold = 17 min), `REFUND_WINDOW_HOURS=48`, `DAYS_AHEAD=30` (today … today+29), `MAX_SEATS_PER_BOOKING=8`, `CALENDAR_CACHE_SECONDS=30`.
- **No API response ever contains an email, phone, cancel token or token hash.**
- Public names: only `paid` bookings, first name only, formatted `"Anna"` or `"Anna +2"` (seats − 1).
- Seat counting: taken = sum of `seats` where `status = paid`, plus `held` where `hold_expires_at > now`. Nothing else takes seats.
- Every reserve, confirm-payment and cancel operation runs under that workshop's lock.
- A failure to send email never rolls back a payment or a cancellation. Write `email_error` to the booking's `note` column instead.
- Money is in EUR. Klix amounts are integer cents (`Math.round(eur * 100)`).
- Frontend: plain HTML/CSS/JS ES modules, no framework, no build step.
  - Style: minimal and clean, with a neutral palette. Color is used only for groups, and the group name is always shown as text too.
- No runtime npm dependencies. Dev dependencies are only `wrangler` and `vitest`. Node ≥ 20 (for global `crypto.subtle`, `fetch`, `Request`, `Response`).
- Booking statuses (exact strings): `held`, `paid`, `expired`, `cancelled`, `refund_pending`, `refunded`.
- Booking notes (exact strings): `email_error`, `late_payment_no_seats`, `refund_failed`.

## Review Focus

1. **The owner types dates and times in the Sheet in different ways.** Possible forms: a date-formatted cell (which arrives as a serial number), `15.12.2026`, `9:00`, or a price written as `25,50`. These should all parse to the same workshop. A row that can't be parsed should be skipped, and the page should still load. Test: Task 3, `parses serial, Latvian and ISO formats` and `skips unparseable rows`.
2. **The owner deletes or inserts a row in `Bookings` while a booking is in flight.** The later status update must hit the right booking's row and never overwrite a neighbor. Test: Task 3, `updateBooking finds the row by id after rows shift`.
3. **Klix delivers the same paid callback twice, or two copies at once.** The result should be exactly one `paid` transition and one confirmation email. Test: Task 8, `concurrent duplicate callbacks send one email`.
4. **The customer double-clicks "Atcelt", or opens the link in two tabs.** The result should be exactly one Klix refund call. Test: Task 9, `concurrent cancels refund once`.
5. **A workshop falls on or near a daylight-saving change.** The 48-hour refund boundary is 48 real hours before the Riga start time, and booking closes at the real Riga start. Test: Task 1, `converts across DST`, and Task 9, `refund boundary across DST`.

---

## File Structure

```
package.json, vitest.config.js, wrangler.jsonc, .gitignore, .dev.vars.example, README.md
src/
  config.js            CONFIG constants
  time.js              Europe/Riga ⇄ UTC helpers
  ids.js               workshop ids, booking ids, cancel tokens, sha256
  seats.js             pure seat counting, public names, refund deadline
  sheets/auth.js       service-account JWT → Google access token (cached)
  sheets/client.js     thin Sheets REST client
  sheets/repo.js       row ⇄ object mapping, parsing, auto-ids, updateBooking
  calendar.js          buildCalendar (pure)
  validate.js          booking input validation
  turnstile.js         Turnstile verification
  mutex.js             promise-queue mutex
  booking.js           reserveSeats
  payment.js           confirmPayment, handleKlixEvent
  cancel.js            getCancelInfo, cancelBooking
  lock.js              createInProcessLock (used by tests and dev mode)
  lock-do.js           WorkshopLock Durable Object (prod)
  klix.js              Klix client + signature verification
  email/resend.js      Resend sender
  email/templates.js   Latvian email templates
  app.js               createApp(deps): router for /api/*
  index.js             Worker entry: makeDeps(env) → createApp
  dev/fakes.js         in-memory Sheets/Klix/Email fakes
  dev/seed.js          sample data for local dev mode
public/
  index.html, noteikumi.html, atcelt.html
  css/style.css
  js/format.js         Latvian formatting (shared with Worker emails)
  js/grid.js           week grid builder (pure)
  js/api.js, js/render.js, js/booking-dialog.js, js/app.js, js/cancel-page.js
scripts/register-klix-webhook.mjs
test/  *.test.js, helpers.js
```

**Shared types:**

```js
// Workshop
{ id, date: 'YYYY-MM-DD', start: 'HH:MM', end: 'HH:MM', group, priceEur: number,
  hidden: boolean, startsAt: Date, label: '2026-12-15 16:00 Bērni', rowNumber }
// Group
{ name, ages, color }
// Booking
{ bookingId, workshopId, workshopLabel, firstName, seats: number, email, phone,
  amountEur: number, status, holdExpiresAt, klixPurchaseId, cancelTokenHash,
  createdAt, paidAt, cancelledAt, consentAt, note, rowNumber }   // timestamps are ISO strings or ''
// deps (passed to every core function)
{ repo, klix, email, verifyTurnstile(token, ip) → Promise<boolean>, lock(workshopId) → LockApi,
  now() → Date, config: CONFIG, siteUrl, business: {name, regNo, address, email, phone, vat},
  turnstileSiteKey, cache: Cache|null }
// LockApi
{ reserve(input) → ReserveResult, confirmPayment({bookingId, purchaseId}) → {result},
  cancel(tokenHash) → {result} }
```

---

### Task 1: Scaffold, config, time helpers

**Files:**
- Create: `package.json`, `vitest.config.js`, `.gitignore`, `src/config.js`, `src/time.js`
- Test: `test/time.test.js`

**Interfaces:**
- Produces:
  - `CONFIG` with the Global Constraints values plus `TZ: 'Europe/Riga'`.
  - `rigaToUtc(date: string, time: string) → Date`
  - `rigaDateOf(instant: Date) → 'YYYY-MM-DD'`
  - `addDays(date: string, n: number) → 'YYYY-MM-DD'`
  - `rigaTimeOf(instant: Date) → 'HH:MM'`

- [ ] **Step 1: Scaffold the project**
  - `package.json`: `"type": "module"`, scripts `"test": "vitest run"` and `"dev": "wrangler dev --var USE_FAKES:true"`; devDependencies `wrangler` and `vitest` (latest).
  - `vitest.config.js`: `environment: 'node'`, `include: ['test/**/*.test.js']`.
  - `.gitignore`: `node_modules/`, `.dev.vars`, `.wrangler/`.
  - Run `npm install`.

- [ ] **Step 2: Write the failing tests** `test/time.test.js`

```js
import { rigaToUtc, rigaDateOf, addDays, rigaTimeOf } from '../src/time.js';
test('winter time is UTC+2', () =>
  expect(rigaToUtc('2026-12-15', '16:00').toISOString()).toBe('2026-12-15T14:00:00.000Z'));
test('summer time is UTC+3', () =>
  expect(rigaToUtc('2026-07-01', '10:00').toISOString()).toBe('2026-07-01T07:00:00.000Z'));
test('converts across DST', () => {
  expect(rigaToUtc('2026-03-29', '02:00').toISOString()).toBe('2026-03-29T00:00:00.000Z');
  expect(rigaToUtc('2026-03-29', '04:00').toISOString()).toBe('2026-03-29T01:00:00.000Z');
});
test('rigaDateOf crosses midnight', () =>
  expect(rigaDateOf(new Date('2026-12-02T22:30:00Z'))).toBe('2026-12-03'));
test('rigaTimeOf', () => expect(rigaTimeOf(new Date('2026-12-15T14:00:00Z'))).toBe('16:00'));
test('addDays across year end', () => expect(addDays('2026-12-31', 1)).toBe('2027-01-01'));
```

- [ ] **Step 3: Run** `npx vitest run test/time.test.js`. Expected: FAIL (module not found).

- [ ] **Step 4: Implement `src/config.js` and `src/time.js`**
  - Use `Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Riga', hourCycle: 'h23', year/month/day/hour/minute: 'numeric'/'2-digit' }).formatToParts` to get the zone's offset at an instant.
  - `rigaToUtc` guesses UTC = local − offset(guess), then corrects once with the offset at the corrected instant.
  - `addDays` works on UTC dates (`Date.UTC`) to avoid local-zone effects.

- [ ] **Step 5: Run** `npx vitest run test/time.test.js`. Expected: PASS.

- [ ] **Step 6: Commit** `git add -A && git commit -m "chore: scaffold project with config and Riga time helpers"`

---

### Task 2: IDs and seat rules

**Files:**
- Create: `src/ids.js`, `src/seats.js`
- Test: `test/ids.test.js`, `test/seats.test.js`

**Interfaces:**
- Consumes: `CONFIG` (Task 1).
- Produces:
  - `newWorkshopId(existing: Set<string>, randomBytes?) → 'w-' + 6 chars [a-z0-9]`
  - `newBookingId(existing: Set<string>, randomBytes?) → 5 chars from 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'`
  - `newCancelToken() → 22-char base64url (16 random bytes)`
  - `sha256Hex(s: string) → Promise<string>`
  - `seatsTaken(bookings, workshopId, now: Date, excludeBookingId?) → number`
  - `seatsLeft(bookings, workshopId, now, capacity) → number` (never below 0)
  - `publicNames(bookings, workshopId) → string[]` (paid only, ordered by `paidAt`)
  - `refundDeadline(workshop) → Date` (`startsAt − 48h`)
  - `isRefundEligible(workshop, now) → boolean` (`now <= refundDeadline`)
  - `randomBytes` defaults to `(n) => crypto.getRandomValues(new Uint8Array(n))`. Each byte maps to `alphabet[b % alphabet.length]`, retrying on collision.

- [ ] **Step 1: Write the failing tests**

```js
// test/ids.test.js
test('booking id avoids existing ids', () => {
  let calls = 0;
  const rnd = (n) => new Uint8Array(n).fill(calls++ === 0 ? 0 : 1);
  expect(newBookingId(new Set(['AAAAA']), rnd)).toBe('BBBBB');
});
test('formats', async () => {
  expect(newWorkshopId(new Set())).toMatch(/^w-[a-z0-9]{6}$/);
  expect(newCancelToken()).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

// test/seats.test.js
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
  const withId = bookings.map((x, i) => ({ ...x, bookingId: 'B' + i }));   // B1 = the active 1-seat hold
  expect(seatsTaken(withId, 'w1', now, 'B1')).toBe(3);
});
test('seatsLeft', () => expect(seatsLeft(bookings, 'w1', now, 8)).toBe(4));
test('publicNames paid only, ordered by paidAt', () => expect(publicNames(bookings, 'w1')).toEqual(['Jānis', 'Anna +1']));
test('refund eligibility is inclusive at 48h', () => {
  const w = { startsAt: new Date('2026-12-04T10:00:00Z') };
  expect(isRefundEligible(w, new Date('2026-12-02T10:00:00Z'))).toBe(true);
  expect(isRefundEligible(w, new Date('2026-12-02T10:00:01Z'))).toBe(false);
});
```

- [ ] **Step 2: Run** `npx vitest run test/ids.test.js test/seats.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** `src/ids.js` and `src/seats.js` with the signatures above.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `git add -A && git commit -m "feat: id generation and seat counting rules"`

---

### Task 3: Google Sheets layer (auth, client, repo, fake)

**Files:**
- Create: `src/sheets/auth.js`, `src/sheets/client.js`, `src/sheets/repo.js`, `src/dev/fakes.js`
- Test: `test/sheets-auth.test.js`, `test/sheets-client.test.js`, `test/repo.test.js`

**Interfaces:**
- Consumes: `rigaToUtc` (Task 1); `newWorkshopId` (Task 2).
- Produces:
  - `getAccessToken({ serviceAccount: {client_email, private_key}, fetch, now }) → Promise<string>`, cached per `client_email` until `exp − 60s`. `_resetTokenCache()` is exported for tests.
  - `createSheetsClient({ spreadsheetId, getToken, fetch }) → SheetsClient`, with these methods. Each throws `SheetsError` (with `.status`) on a non-2xx response.
    - `getValues(range) → any[][]`
    - `appendRow(tab, values)`
    - `updateRange(range, values: any[][])`
  - `createFakeSheets(tabs: {[tab]: any[][]}, { delayMs = 0 } = {}) → SheetsClient & { tabs }`
    - Row 1 of each tab is the header.
    - `getValues` returns a deep copy of the whole tab, regardless of the column range.
    - `updateRange` supports `Tab!<COL><ROW>` and `Tab!<COL><ROW>:<COL><ROW>` on a single row.
    - It awaits `delayMs` before every call.
  - `createRepo(sheets) → { listWorkshops, listGroups, listBookings, getWorkshop(id), appendBooking(b), findBooking(pred), updateBooking(bookingId, patch) → Booking }`
    - `updateBooking` throws `BookingNotFoundError`.
  - Column order (header row 1, data from row 2). Repo reads by position:
    - `Workshops` A–G: `id, date, start, end, group, price_eur, hidden`
    - `Groups` A–C: `name, ages, color`
    - `Bookings` A–Q: `booking_id, workshop_id, workshop_label, first_name, seats, email, phone, amount_eur, status, hold_expires_at, klix_purchase_id, cancel_token_hash, created_at, paid_at, cancelled_at, consent_at, note`
  - Exported constants `WORKSHOP_HEADERS`, `GROUP_HEADERS`, `BOOKING_HEADERS`.

- [ ] **Step 1: Write the failing auth test** `test/sheets-auth.test.js`
  - Generate an RSA key with `crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5', modulusLength:2048, publicExponent:new Uint8Array([1,0,1]), hash:'SHA-256'}, true, ['sign','verify'])`, export it as PKCS#8 and wrap it as a PEM `-----BEGIN PRIVATE KEY-----`.
  - Stub `fetch` to record its calls and return `{ access_token: 'tok', expires_in: 3600 }`.
  - Assert:
    - The POST goes to `https://oauth2.googleapis.com/token`.
    - The form body has `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer`.
    - The `assertion` is a JWT with header `{alg:'RS256',typ:'JWT'}` and a payload of `iss` = client_email, `scope` = `https://www.googleapis.com/auth/spreadsheets`, `aud` = `https://oauth2.googleapis.com/token`, `exp − iat === 3600`.
    - The signature verifies with the public key.
    - Calling twice within the hour → `fetch` called once and both return `'tok'`.

- [ ] **Step 2: Write the failing client test** `test/sheets-client.test.js`. With a stub `fetch`, assert:
  - `getValues('Workshops!A1:G')` → GET `https://sheets.googleapis.com/v4/spreadsheets/SID/values/Workshops!A1%3AG?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER` with `Authorization: Bearer tok`, returning `json.values ?? []`.
  - `appendRow('Bookings', [...])` → POST `…/values/Bookings!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS` with body `{values:[[...]]}`.
  - `updateRange('Bookings!A5:Q5', [[...]])` → PUT `…/values/Bookings!A5%3AQ5?valueInputOption=RAW`.
  - A 500 response → rejects with `SheetsError` and `status === 500`.

- [ ] **Step 3: Write the failing repo tests** `test/repo.test.js`

```js
const H = { Workshops: WORKSHOP_HEADERS, Groups: GROUP_HEADERS, Bookings: BOOKING_HEADERS };
test('parses serial, Latvian and ISO formats', async () => {
  const sheets = createFakeSheets({ ...emptyTabs(H), Workshops: [H.Workshops,
    ['', 46371, 0.6666666667, 0.7291666667, 'Bērni', 25, ''],
    ['w-b', '15.12.2026', '9:00', '10:30', 'Jaunieši', '25,50', ''],
    ['w-c', '2026-12-16', '18:00', '20:30', 'Vakara grupa', 35, 'TRUE']] });
  const [a, b, c] = await createRepo(sheets).listWorkshops();
  expect(a).toMatchObject({ date: '2026-12-15', start: '16:00', end: '17:30', priceEur: 25, hidden: false,
    label: '2026-12-15 16:00 Bērni' });
  expect(a.id).toMatch(/^w-[a-z0-9]{6}$/);
  expect(sheets.tabs.Workshops[1][0]).toBe(a.id);          // id written back to A2
  expect(a.startsAt.toISOString()).toBe('2026-12-15T14:00:00.000Z');
  expect(b).toMatchObject({ date: '2026-12-15', start: '09:00', priceEur: 25.5 });
  expect(c.hidden).toBe(true);
});
test('skips unparseable rows', async () => {
  // rows with date 'rīt', start '', price '' or price 0 → omitted, no throw; valid row still returned
});
test('appendBooking + findBooking round-trip', async () => { /* all 17 fields survive; seats/amountEur are numbers */ });
test('updateBooking finds the row by id after rows shift', async () => {
  // Bookings has K1, K2; appendBooking(K3); then sheets.tabs.Bookings.splice(1, 1) (owner deletes K1)
  await repo.updateBooking('K3', { status: 'paid' });
  // expect K2 row unchanged, K3 row status 'paid', only one row has bookingId K3
});
test('updateBooking throws for unknown id', async () =>
  await expect(repo.updateBooking('NOPE', {})).rejects.toBeInstanceOf(BookingNotFoundError));
```

Fill in the stubbed tests with concrete rows and assertions as their comments describe. `emptyTabs(H)` maps each tab to `[headers]`.

- [ ] **Step 4: Run** `npx vitest run test/sheets-auth.test.js test/sheets-client.test.js test/repo.test.js`. Expected: FAIL.

- [ ] **Step 5: Implement** the four files.
  - **auth.js:** build the JWT with base64url JSON segments, import the PEM via `crypto.subtle.importKey('pkcs8', …)`, and sign with `RSASSA-PKCS1-v1_5`.
  - **Parsing in repo.js** (exported for reuse):
    - `parseSheetDate(v)`: numbers are serial days from 1899-12-30. Strings may be `YYYY-MM-DD` or `D.M.YYYY`/`DD.MM.YYYY`. Return `null` for anything else.
    - `parseSheetTime(v)`: a number is a day fraction (`v % 1`, rounded to the minute). A string may be `H:MM`/`HH:MM`.
    - `parsePrice(v)`: a number, or a string with `,` or `.` as the decimal separator. It must be > 0.
    - `hidden`: true for `true`, `'TRUE'`, `'true'` or `'jā'`.
    - Invalid rows are skipped with `console.warn`.
  - **Workshop ids:** blank ids get `newWorkshopId(existingIds)`, written back with `updateRange('Workshops!A<row>', [[id]])`.
  - **updateBooking:** re-read `Bookings`, locate the row whose column A equals `bookingId`, merge the patch, then write the full row `A<row>:Q<row>`.

- [ ] **Step 6: Run** the same command. Expected: PASS.
- [ ] **Step 7: Commit** `git add -A && git commit -m "feat: Google Sheets auth, client and repository"`

---

### Task 4: Calendar endpoint and app router

**Files:**
- Create: `src/calendar.js`, `src/app.js`, `test/helpers.js`
- Test: `test/calendar.test.js`, `test/app-calendar.test.js`

**Interfaces:**
- Consumes: `seatsLeft`, `publicNames` (Task 2); repo and `createFakeSheets` (Task 3); `rigaDateOf`, `addDays` (Task 1).
- Produces:
  - `buildCalendar({ workshops, groups, bookings, now, config }) → { from, to, groups: [{name, ages, color}], workshops: [{ id, date, start, end, group, color, priceEur, seatsLeft, names }] }`
    - `from` = Riga today. `to` = `from + DAYS_AHEAD − 1`.
    - Includes only workshops where `!hidden`, the date is in `[from, to]`, `startsAt > now`, and the group is known.
    - Sorted by `date`, then `start`.
  - `createApp(deps) → { fetch(request: Request) → Promise<Response> }`
    - `json(status, body)` helper.
    - Unknown `/api/*` → `404 {error:'not_found'}`.
    - `GET /api/calendar` → `200 { ...buildCalendar(...), turnstileSiteKey }` with header `Cache-Control: public, max-age=30`.
    - When `deps.cache` is set and the URL has no `fresh=1`, serve from and store to `deps.cache`, keyed by the URL without the query string.
  - `makeTestDeps({ now, workshops = [], groups = DEFAULT_GROUPS, bookings = [], delayMs = 0 }) → deps` in `test/helpers.js`.
    - Builds the fake Sheets and repo, and `config: CONFIG`.
    - `siteUrl: 'https://keramika.test'`, `business: TEST_BUSINESS`, `turnstileSiteKey: 'test-site-key'`, `cache: null`.
    - `verifyTurnstile: async () => true`, `now: () => now`.
    - `klix`, `email` and `lock` are filled in by later tasks.
    - Workshops/bookings are given as objects and converted to rows with `BOOKING_HEADERS` order.
  - `DEFAULT_GROUPS` = Bērni 8–12 `#E8A33D`, Jaunieši 13–16 `#3D8FE8`, Vakara grupa 17+ `#7A4FD1`.

- [ ] **Step 1: Write the failing tests**

```js
// test/calendar.test.js   now = 2026-12-02T10:00:00Z (Riga 12:00)
// workshops: today 11:00 (started) | today 18:00 | 2026-12-31 10:00 | 2027-01-01 10:00 | hidden | group 'Nezināms'
test('window, started, hidden and unknown group filtering', () => {
  const cal = buildCalendar({ ... });
  expect(cal.from).toBe('2026-12-02'); expect(cal.to).toBe('2026-12-31');
  expect(cal.workshops.map(w => w.date + ' ' + w.start)).toEqual(['2026-12-02 18:00', '2026-12-31 10:00']);
});
test('seatsLeft, names and color', () => { /* 2 paid (Anna 2 seats) + 1 active hold → seatsLeft 5, names ['Anna +1'], color '#E8A33D' */ });
test('never leaks contact data', () => {
  expect(JSON.stringify(cal)).not.toMatch(/anna@example\.com|\+371 2000 0000|cancelTokenHash|email|phone/);
});
// test/app-calendar.test.js
test('GET /api/calendar', async () => {
  const res = await createApp(deps).fetch(new Request('https://keramika.test/api/calendar'));
  expect(res.status).toBe(200);
  expect(res.headers.get('Cache-Control')).toBe('public, max-age=30');
  expect((await res.json()).turnstileSiteKey).toBe('test-site-key');
});
test('unknown api route → 404', async () => { /* GET /api/nope → 404 {error:'not_found'} */ });
```

- [ ] **Step 2: Run** `npx vitest run test/calendar.test.js test/app-calendar.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** `src/calendar.js`, `src/app.js` and `test/helpers.js`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `git add -A && git commit -m "feat: calendar API"`

---

### Task 5: Klix client

**Files:**
- Create: `src/klix.js`
- Modify: `src/dev/fakes.js` (add `createFakeKlix`), `test/helpers.js` (add `klix: createFakeKlix()`)
- Test: `test/klix.test.js`

**Interfaces:**
- Produces:
  - `createKlixClient({ brandId, secretKey, webhookPublicKey, fetch, baseUrl = 'https://portal.klix.app/api/v1' })` with these methods:
    - `createPurchase({ bookingId, email, productName, priceEur, seats, dueUnix, siteUrl }) → { id, checkoutUrl }`
    - `refund(purchaseId) → { ok: true } | { ok: false, error }`
    - `getPublicKey() → PEM` (cached in the module)
    - `verify(rawBody: ArrayBuffer, signatureB64: string) → Promise<boolean>`: tries the success-callback public key first, then `webhookPublicKey`.
  - `verifyKlixSignature(rawBody, signatureB64, publicKeyPem) → Promise<boolean>`. Never throws.
  - `createFakeKlix() → { purchases: [], refunds: [], failNextCreate: false, failNextRefund: false, signatureValid: true, createPurchase, refund, verify }`
    - The fake purchase id is `'p-' + bookingId`.
    - The fake `checkoutUrl` is `` `${siteUrl}/api/dev/pay?booking=${bookingId}` ``.

- [ ] **Step 1: Write the failing tests** `test/klix.test.js`
  - `createPurchase` sends POST `https://portal.klix.app/api/v1/purchases/` with `Authorization: Bearer sk`. The JSON body matches:

```js
{ brand_id: 'brand', reference: 'K7F3Q', client: { email: 'a@b.lv' },
  purchase: { products: [{ name: 'Bērni 2026-12-15 16:00', price: 2500, quantity: 2 }], language: 'lv', due_strict: true },
  due: 1796206500,   // 2026-12-02T10:15:00Z
  success_redirect: 'https://keramika.test/?booking=K7F3Q',
  failure_redirect: 'https://keramika.test/?booking=K7F3Q&result=failed',
  cancel_redirect: 'https://keramika.test/?booking=K7F3Q&result=cancelled',
  success_callback: 'https://keramika.test/api/klix/callback' }
```

  It returns `{ id: 'pur_1', checkoutUrl: 'https://checkout…' }` from `{ id, checkout_url }`.
  - `refund('pur_1')` → POST `…/purchases/pur_1/refund/`. A 200 → `{ok:true}`; a 400 → `{ok:false, error: <body>}`.
  - `verifyKlixSignature`: generate an RSA key pair and sign `'{"a":1}'` with RSASSA-PKCS1-v1_5/SHA-256 → `true`. A tampered body → `false`. A signature of `'garbage'` → `false`.
  - `getPublicKey` is fetched once (GET `…/public_key/`) across two `verify` calls.

- [ ] **Step 2: Run** `npx vitest run test/klix.test.js`. Expected: FAIL.

- [ ] **Step 3: Implement** `src/klix.js` and `createFakeKlix`.
  - **Before finalizing**, open `https://portal.klix.app/api/schema/v1/`. Confirm where `due`, `due_strict` and `refund`'s required body (`client_name`?) belong, and adjust the body shape and the test to match the schema.
  - The public key is PEM `-----BEGIN PUBLIC KEY-----` (SPKI). Import it with `importKey('spki', …, {name:'RSASSA-PKCS1-v1_5', hash:'SHA-256'})`.

- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `git add -A && git commit -m "feat: Klix client and callback signature verification"`

---

### Task 6: Booking (validation, Turnstile, lock, reserve, routes)

**Files:**
- Create: `src/validate.js`, `src/turnstile.js`, `src/mutex.js`, `src/booking.js`, `src/lock.js`
- Modify: `src/app.js` (routes), `test/helpers.js` (`deps.lock = createInProcessLock(() => deps)`)
- Test: `test/validate.test.js`, `test/mutex.test.js`, `test/booking.test.js`, `test/app-booking.test.js`

**Interfaces:**
- Consumes: repo (Task 3); `seatsTaken`, `newBookingId` (Task 2); `deps.klix.createPurchase` (Task 5).
- Produces:
  - `validateBookingInput(body) → { ok: true, value: { workshopId, firstName, seats, email, phone, consent: true, turnstileToken } } | { ok: false, errors: { [field]: 'required'|'invalid' } }`
  - `verifyTurnstile({ token, ip, secret, fetch }) → Promise<boolean>`. It POSTs form data to `https://challenges.cloudflare.com/turnstile/v0/siteverify` and returns `json.success === true`. A network error → `false`.
  - `class Mutex { run(fn) → Promise }`: FIFO; `fn` runs only after the previous one settles, including when it rejects.
  - `reserveSeats(deps, input) → { ok: true, bookingId, checkoutUrl } | { ok: false, reason: 'not_found'|'closed'|'insufficient'|'payment_unavailable', seatsLeft? }`
  - `createInProcessLock(getDeps) → (workshopId) → LockApi`: one `Mutex` per workshopId. `reserve(input)` → `reserveSeats(getDeps(), input)` (`confirmPayment` and `cancel` are added in Tasks 8 and 9).
  - Routes:
    - `POST /api/bookings` → `400 {errors}` | `403 {error:'turnstile'}` | `404 {error:'not_found'}` | `409 {error:'closed'|'insufficient', seatsLeft?}` | `502 {error:'payment_unavailable'}` | `201 {bookingId, checkoutUrl}`
    - `GET /api/bookings/:id/status` → `200 { status, workshop: { group, date, start, end } }` | `404`

- [ ] **Step 1: Write the failing tests**

```js
// test/validate.test.js — valid: { workshopId:'w1', firstName:'Anna', seats:2, email:'a@b.lv', phone:'+371 2000 0000', consent:true, turnstileToken:'t' }
// firstName: '' → required; 'A'.repeat(31) → invalid; 'Anna-Marija' and "O'Brien" and 'Ērika' → ok; '<b>' → invalid
// seats: 0, 9, 1.5, '2' → invalid ('2' is a string); email 'x@' → invalid; phone '123' → invalid (needs ≥8 digits, only [0-9 +()-])
// consent false → required; firstName/email/phone are trimmed in value

// test/mutex.test.js
test('serializes and survives rejection', async () => {
  const m = new Mutex(); const log = [];
  const job = (n, fail) => m.run(async () => { log.push('s' + n); await new Promise(r => setTimeout(r, 5)); log.push('e' + n); if (fail) throw new Error(); });
  await Promise.allSettled([job(1, true), job(2)]);
  expect(log).toEqual(['s1', 'e1', 's2', 'e2']);
});

// test/booking.test.js — now 2026-12-02T10:00:00Z; workshop w1 2026-12-15 16:00 Bērni €25
test('reserves and creates a Klix purchase', async () => {
  // 5 paid seats; reserve 3
  const r = await reserveSeats(deps, input({ seats: 3 }));
  expect(r).toMatchObject({ ok: true, checkoutUrl: expect.stringContaining(r.bookingId) });
  const row = await deps.repo.findBooking(b => b.bookingId === r.bookingId);
  expect(row).toMatchObject({ status: 'held', seats: 3, amountEur: 75, holdExpiresAt: '2026-12-02T10:17:00.000Z',
    consentAt: '2026-12-02T10:00:00.000Z', klixPurchaseId: 'p-' + r.bookingId, workshopLabel: '2026-12-15 16:00 Bērni' });
  expect(deps.klix.purchases[0]).toMatchObject({ dueUnix: Date.parse('2026-12-02T10:15:00Z') / 1000, seats: 3, priceEur: 25 });
});
test('insufficient counts active holds', async () => { /* 5 paid + held 2 active → reserve 2 → {ok:false, reason:'insufficient', seatsLeft:1} */ });
test('expired holds do not block', async () => { /* 5 paid + held 3 expired → reserve 3 ok */ });
test('closed once started', async () => { /* now = workshop.startsAt → reason 'closed' */ });
test('hidden or unknown workshop → not_found', async () => {});
test('Klix failure releases the hold', async () => {
  deps.klix.failNextCreate = true;
  expect(await reserveSeats(deps, input())).toEqual({ ok: false, reason: 'payment_unavailable' });
  // the appended row now has status 'expired'
});
test('two concurrent requests for the last seat: exactly one wins', async () => {
  const deps = makeTestDeps({ now, workshops: [w1], bookings: paid(7), delayMs: 5 });
  const rs = await Promise.all([deps.lock('w1').reserve(input()), deps.lock('w1').reserve(input())]);
  expect(rs.filter(r => r.ok)).toHaveLength(1);
  expect(rs.find(r => !r.ok)).toEqual({ ok: false, reason: 'insufficient', seatsLeft: 0 });
});

// test/app-booking.test.js — POST /api/bookings: invalid → 400 with errors.email; verifyTurnstile false → 403;
// ok → 201 {bookingId, checkoutUrl}; full → 409 {error:'insufficient', seatsLeft:0}
// GET /api/bookings/:id/status → {status:'held', workshop:{group:'Bērni', date:'2026-12-15', start:'16:00', end:'17:30'}}
//   and JSON.stringify(body) contains neither the email nor the phone; unknown id → 404
```

- [ ] **Step 2: Run** `npx vitest run test/validate.test.js test/mutex.test.js test/booking.test.js test/app-booking.test.js`. Expected: FAIL.

- [ ] **Step 3: Implement.** Order inside `reserveSeats`:
  1. Load the workshop; a missing or hidden workshop → `not_found`. `startsAt <= now` → `closed`.
  2. Load the bookings; `CAPACITY − seatsTaken < seats` → `insufficient` with `seatsLeft`.
  3. Append a `held` row: `holdExpiresAt = now + (HOLD_MINUTES + HOLD_GRACE_MINUTES)`, `amountEur = seats × priceEur`, `createdAt = consentAt = now`, `cancelTokenHash = ''`.
  4. Call `klix.createPurchase` with `dueUnix = floor((now + HOLD_MINUTES) / 1000)` and `productName = `` `${group} ${date} ${start}` `` (e.g. `Bērni 2026-12-15 16:00`).
  5. On error → `updateBooking(status: 'expired')` and return `payment_unavailable`.
  6. `updateBooking(klixPurchaseId)`.

  The route takes the client IP from the `CF-Connecting-IP` header.

- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `git add -A && git commit -m "feat: seat reservation with per-workshop lock and booking API"`

---

### Task 7: Latvian formatting and emails

**Files:**
- Create: `public/js/format.js`, `src/email/resend.js`, `src/email/templates.js`
- Modify: `src/dev/fakes.js` (add `createFakeEmail`), `test/helpers.js` (`email: createFakeEmail()`)
- Test: `test/format.test.js`, `test/email.test.js`

**Interfaces:**
- Consumes: `rigaDateOf`, `rigaTimeOf` (Task 1). `src/email/templates.js` imports `../../public/js/format.js`, so formatting is shared with the frontend.
- Produces:
  - In `public/js/format.js`, with no imports, so it works in the browser too:
    - `formatDateLv('2026-12-15') → '15.12.2026'`
    - `formatDayHeading('2026-12-15') → 'otrdiena, 15. decembris'`
    - `formatPrice(25) → '25,00 €'`
    - `formatSeats(n) → '1 vieta' | '2 vietas'`
    - `formatSeatsLeft(n) → 'Pilns' | '1 brīva vieta' | '3 brīvas vietas'`. Singular when `n % 10 === 1 && n % 100 !== 11`.
    - `formatName(firstName, seats) → 'Anna' | 'Anna +2'`. `publicNames` in Task 2 may switch to this.
  - `createResendSender({ apiKey, from, fetch }) → { send({ to, subject, html, text }) }`: POSTs to `https://api.resend.com/emails` with a Bearer token and throws on a non-2xx response.
  - `createFakeEmail() → { sent: [], failNext: false, send }`. When `failNext` is set, `send` throws once.
  - Templates, each returning `{ subject, html, text }`. `html` escapes all interpolated values, and both versions end with a footer containing the business name, registration number, VAT line, contact details and `${siteUrl}/noteikumi`.
    - `bookingConfirmation({ booking, workshop, cancelUrl, refundDeadline: Date, business, siteUrl })`
    - `cancellationConfirmation({ booking, workshop, refunded: boolean, business, siteUrl })`
    - `latePaymentRefund({ booking, workshop, business, siteUrl })`

- [ ] **Step 1: Write the failing tests**

```js
// test/format.test.js
expect(formatDayHeading('2026-12-15')).toBe('otrdiena, 15. decembris');
expect(formatDayHeading('2026-12-20')).toBe('svētdiena, 20. decembris');
expect(formatPrice(25.5)).toBe('25,50 €');
expect([0, 1, 2, 8, 21].map(formatSeatsLeft)).toEqual(['Pilns', '1 brīva vieta', '2 brīvas vietas', '8 brīvas vietas', '21 brīva vieta']);
expect(formatName('Anna', 3)).toBe('Anna +2');

// test/email.test.js — booking: Anna, 2 seats, €50; workshop 2026-12-15 16:00–17:30 Bērni
const m = bookingConfirmation({ ..., cancelUrl: 'https://keramika.test/atcelt?t=TOK', refundDeadline: new Date('2026-12-13T14:00:00Z') });
expect(m.subject).toBe('Pieteikums apstiprināts: Bērni, 15.12.2026 16:00');
for (const s of ['2 vietas', '50,00 €', 'https://keramika.test/atcelt?t=TOK', 'Bezmaksas atcelšana līdz 13.12.2026 16:00',
                 TEST_BUSINESS.name, TEST_BUSINESS.regNo, 'https://keramika.test/noteikumi']) expect(m.text).toContain(s);
expect(cancellationConfirmation({ ..., refunded: true }).text).toContain('Atmaksa 50,00 € tiks veikta');
expect(cancellationConfirmation({ ..., refunded: false }).text).toContain('Atmaksa netiek veikta');
expect(latePaymentRefund({ ... }).subject).toBe('Atvainojamies — vietas vairs nav pieejamas');
expect(bookingConfirmation({ ...firstName '<b>' }).html).toContain('&lt;b&gt;');
// resend: send() POSTs {from, to:[to], subject, html, text} with Authorization 'Bearer re_key'; 422 → rejects
```

- [ ] **Step 2: Run** `npx vitest run test/format.test.js test/email.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** the files. Use your own Latvian weekday and month arrays, not `Intl` (output must be deterministic across runtimes).
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `git add -A && git commit -m "feat: Latvian formatting and email templates"`

---

### Task 8: Payment confirmation and Klix callback

**Files:**
- Create: `src/payment.js`
- Modify: `src/lock.js` (add `confirmPayment`), `src/app.js` (route `POST /api/klix/callback`)
- Test: `test/payment.test.js`, `test/app-callback.test.js`

**Interfaces:**
- Consumes: `seatsTaken`, `refundDeadline` (Task 2); `newCancelToken`, `sha256Hex` (Task 2); templates (Task 7); `deps.klix.refund`/`verify` (Task 5).
- Produces:
  - `confirmPayment(deps, { bookingId, purchaseId }) → { result: 'paid'|'already'|'late_refunded'|'not_found' }`
    - **Already handled:** a status other than `held`/`expired` → `already`.
    - **Pays:** if `held` and the hold is still valid, **or** `CAPACITY − seatsTaken(excluding this booking) ≥ seats`:
      1. Generate a token and set `status: 'paid'`, `paidAt: now`, `cancelTokenHash: sha256Hex(token)`.
      2. Send `bookingConfirmation` with `cancelUrl = ${siteUrl}/atcelt?t=${token}`.
      3. If sending fails, set `note: 'email_error'`.
    - **No seats left:** call `klix.refund(purchaseId)`, set `status: 'refund_pending'` and `note: 'late_payment_no_seats'` (`'refund_failed'` if the refund fails), then send `latePaymentRefund`.
  - `handleKlixEvent(deps, payload) → Promise<void>`
    - `purchase.paid` with `payload.status === 'paid'` → `deps.lock(workshopId).confirmPayment({ bookingId: payload.reference, purchaseId: payload.id })`.
    - `payment.refunded` → the booking found by `klixPurchaseId` → `status: 'refunded'`.
    - `purchase.refund_failure` → `note: 'refund_failed'`.
    - An unknown event or booking → no-op.
    - `purchaseIdFromEvent(payload)`: `payload.id` for `purchase.*` events. For `payment.refunded`, take the related purchase id field named in the Klix schema (verify it; the fixture follows the schema).
  - Route `POST /api/klix/callback`:
    - Read the raw body as an `ArrayBuffer`. If `deps.klix.verify(raw, request.headers.get('X-Signature'))` fails → `401`.
    - Otherwise `handleKlixEvent` → `200 {ok:true}`. A thrown error → `500` (so Klix retries).
  - `LockApi.confirmPayment` → `confirmPayment(getDeps(), args)` under the workshop mutex.

- [ ] **Step 1: Write the failing tests**

```js
// test/payment.test.js — now 2026-12-02T10:05:00Z; booking K1 held 2 seats, holdExpiresAt 10:17, klixPurchaseId 'p-K1'
test('valid hold becomes paid and emails a working cancel link', async () => {
  expect(await confirmPayment(deps, { bookingId: 'K1', purchaseId: 'p-K1' })).toEqual({ result: 'paid' });
  const [mail] = deps.email.sent; const token = mail.text.match(/atcelt\?t=([A-Za-z0-9_-]{22})/)[1];
  expect(await find('K1')).toMatchObject({ status: 'paid', paidAt: '2026-12-02T10:05:00.000Z', cancelTokenHash: await sha256Hex(token) });
  expect(mail.to).toBe('anna@example.com');
});
test('concurrent duplicate callbacks send one email', async () => {
  const rs = await Promise.all([1, 2].map(() => deps.lock('w1').confirmPayment({ bookingId: 'K1', purchaseId: 'p-K1' })));
  expect(rs.map(r => r.result).sort()).toEqual(['already', 'paid']); expect(deps.email.sent).toHaveLength(1);
});
test('late payment with seats still free is honoured', async () => { /* holdExpiresAt 10:00, status expired, 6 paid others → paid */ });
test('late payment with no seats is refunded', async () => {
  // holdExpiresAt 10:00, 7 paid others + 1 active hold → result 'late_refunded', klix.refunds = ['p-K1'],
  // status 'refund_pending', note 'late_payment_no_seats', email subject 'Atvainojamies — vietas vairs nav pieejamas'
});
test('email failure keeps the payment', async () => { /* email.failNext → result 'paid', status 'paid', note 'email_error' */ });

// test/app-callback.test.js
// klix.signatureValid=false → 401 and booking unchanged
// {event_type:'purchase.paid', id:'p-K1', reference:'K1', status:'paid'} → 200, K1 paid
// unknown reference → 200; payment.refunded fixture for p-K1 → status 'refunded'; purchase.refund_failure → note 'refund_failed'
// repo.listBookings throwing → 500
```

- [ ] **Step 2: Run** `npx vitest run test/payment.test.js test/app-callback.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** `src/payment.js` and the lock and route changes.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `git add -A && git commit -m "feat: Klix payment confirmation with late-payment refund"`

---

### Task 9: Cancellation

**Files:**
- Create: `src/cancel.js`
- Modify: `src/lock.js` (add `cancel`), `src/app.js` (routes)
- Test: `test/cancel.test.js`, `test/app-cancel.test.js`

**Interfaces:**
- Consumes: `isRefundEligible`, `refundDeadline`, `sha256Hex` (Task 2); `cancellationConfirmation` (Task 7); `klix.refund` (Task 5).
- Produces:
  - `getCancelInfo(deps, token) → { ok: true, info: { bookingId, group, date, start, end, seats, amountEur, status, refundEligible, refundDeadline: ISO, canCancel } } | { ok: false }`
    - `canCancel = status === 'paid' && startsAt > now`.
  - `cancelBooking(deps, tokenHash) → { result: 'refund_pending'|'cancelled'|'already_cancelled'|'too_late'|'not_paid'|'not_found' }`
    - A status of `cancelled`, `refund_pending` or `refunded` → `already_cancelled`.
    - Any other non-`paid` status → `not_paid`.
    - `startsAt <= now` → `too_late`.
    - **Eligible for a refund:**
      1. Call `klix.refund(klixPurchaseId)`.
      2. Set `status: 'refund_pending'`, `cancelledAt: now`, and on failure `note: 'refund_failed'`.
      3. Send the email with `refunded: true`.
    - **Not eligible:** set `status: 'cancelled'`, `cancelledAt`, and send the email with `refunded: false`.
    - A failure to send email → `note: 'email_error'`.
  - `LockApi.cancel(tokenHash)` runs under the workshop mutex.
  - Routes:
    - `GET /api/cancel?t=` → `200 info` | `404`. Read-only.
    - `POST /api/cancel` with body `{t}`:
      1. Hash the token.
      2. Find the booking to get its `workshopId`; not found → `404`.
      3. Call `deps.lock(workshopId).cancel(hash)` → `200 {result}`.

- [ ] **Step 1: Write the failing tests**

```js
// test/cancel.test.js — now 2026-12-02T10:00:00Z; paid booking K1 with cancelTokenHash = sha256Hex('TOKEN')
test('≥48h before: refund + refund_pending', async () => {
  // workshop 2026-12-15 16:00 → result 'refund_pending', klix.refunds ['p-K1'], cancelledAt set, email contains 'Atmaksa 50,00 € tiks veikta'
});
test('<48h before: cancelled, no refund', async () => { /* workshop 2026-12-03 16:00 → 'cancelled', klix.refunds [], email 'Atmaksa netiek veikta' */ });
test('refund boundary across DST', async () => {
  // workshop 2026-03-30 10:00 Riga (= 07:00Z); now 2026-03-28T07:00:00Z → 'refund_pending'; now 07:00:01Z → 'cancelled'
});
test('started → too_late; second cancel → already_cancelled; held → not_paid', async () => {});
test('refund failure still cancels and flags the owner', async () => { /* failNextRefund → 'refund_pending', note 'refund_failed' */ });
test('concurrent cancels refund once', async () => {
  const rs = await Promise.all([1, 2].map(() => deps.lock('w1').cancel(hash)));
  expect(rs.map(r => r.result).sort()).toEqual(['already_cancelled', 'refund_pending']); expect(deps.klix.refunds).toHaveLength(1);
});
test('cancelling frees the seats', async () => { /* seatsLeft from buildCalendar rises by booking.seats */ });
test('getCancelInfo has no side effects', async () => {
  // info.refundEligible true, refundDeadline '2026-12-13T14:00:00.000Z', canCancel true; booking still 'paid'; no email/phone in info
});
// test/app-cancel.test.js — GET bad token → 404; POST {t:'TOKEN'} → 200 {result:'refund_pending'}; POST unknown → 404
```

- [ ] **Step 2: Run** `npx vitest run test/cancel.test.js test/app-cancel.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** `src/cancel.js` and the lock and route changes.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `git add -A && git commit -m "feat: self-service cancellation with 48h refund rule"`

---

### Task 10: Worker entry, Durable Object, local dev mode

**Files:**
- Create: `src/index.js`, `src/lock-do.js`, `src/dev/seed.js`, `wrangler.jsonc`, `.dev.vars.example`
- Modify: `src/app.js` (route `GET /api/dev/pay`, enabled only when `deps.devMode`)

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `export default { fetch(request, env, ctx) }` → `createApp(makeDeps(env)).fetch(request)`. `export { WorkshopLock }`.
  - `makeDeps(env)`:
    - **Production:**
      - `repo` = `createRepo(createSheetsClient({ spreadsheetId: env.SPREADSHEET_ID, getToken: () => getAccessToken({ serviceAccount: JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON), fetch, now: new Date() }), fetch }))`
      - `klix` = `createKlixClient({ brandId: env.KLIX_BRAND_ID, secretKey: env.KLIX_SECRET_KEY, webhookPublicKey: env.KLIX_WEBHOOK_PUBLIC_KEY, fetch })`
      - `email` = `createResendSender({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM, fetch })`
      - `verifyTurnstile` uses `env.TURNSTILE_SECRET`
      - `lock: (id) => env.WORKSHOP_LOCK.get(env.WORKSHOP_LOCK.idFromName(id))`
      - `cache: caches.default`
      - `business` comes from the `BUSINESS_NAME`, `BUSINESS_REG_NO`, `BUSINESS_ADDRESS`, `BUSINESS_EMAIL`, `BUSINESS_PHONE` and `BUSINESS_VAT` vars
      - `siteUrl: env.SITE_URL`, `turnstileSiteKey: env.TURNSTILE_SITE_KEY`
    - **`env.USE_FAKES === 'true'`:** a module-level singleton of fake deps seeded by `seedDevData(now)`, with `createInProcessLock`, `cache: null`, `devMode: true` and `verifyTurnstile: async () => true`. The fake email also `console.log`s each message's text, so cancel links are visible in the terminal.
  - `class WorkshopLock extends DurableObject` (from `cloudflare:workers`): RPC methods `reserve`, `confirmPayment` and `cancel`, each `this.mutex.run(() => coreFn(makeDeps(this.env), arg))`.
  - `seedDevData(now)` → 3 groups, plus about 12 workshops across the 30 days:
    - every group represented
    - one day with 3 workshops
    - one full workshop (8 paid)
    - one with mixed bookings and names
    - one hidden
  - `GET /api/dev/pay?booking=ID` (dev mode only) → `confirmPayment` via the lock, then `302` to `/?booking=ID`.
  - `wrangler.jsonc`:
    - `name: "keramika"`, `main: "src/index.js"`, a current `compatibility_date`
    - `assets: { directory: "./public", html_handling: "auto-trailing-slash", not_found_handling: "404-page" }`
    - DO binding `WORKSHOP_LOCK` → `WorkshopLock`, migration `{ tag: "v1", new_sqlite_classes: ["WorkshopLock"] }`
    - `vars` for `SITE_URL`, `SPREADSHEET_ID`, `EMAIL_FROM`, `TURNSTILE_SITE_KEY` and the `BUSINESS_*` placeholders
  - `.dev.vars.example` lists the secrets: `GOOGLE_SERVICE_ACCOUNT_JSON`, `KLIX_BRAND_ID`, `KLIX_SECRET_KEY`, `KLIX_WEBHOOK_PUBLIC_KEY`, `RESEND_API_KEY`, `TURNSTILE_SECRET`.

- [ ] **Step 1: Write a failing test** in `test/app-devpay.test.js`:
  - With `devMode: true`, `GET /api/dev/pay?booking=K1` → 302 to `/?booking=K1`, and K1 becomes `paid`.
  - With `devMode` unset → 404.
- [ ] **Step 2: Run** `npx vitest run test/app-devpay.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** the files above.
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Smoke-test** with `npm run dev`, then `curl -s localhost:8787/api/calendar`.
  Expected: JSON with about 11 workshops (the hidden one excluded) and no `@` characters in the output.
- [ ] **Step 6: Commit** `git add -A && git commit -m "feat: worker entry, WorkshopLock durable object and local fake mode"`

---

### Task 11: Calendar page

**Files:**
- Create: `public/index.html`, `public/css/style.css`, `public/js/grid.js`, `public/js/api.js`, `public/js/render.js`, `public/js/booking-dialog.js`, `public/js/app.js`
- Test: `test/grid.test.js`

**Interfaces:**
- Consumes: the `/api/calendar`, `/api/bookings` and `/api/bookings/:id/status` contracts (Tasks 4 and 6); `public/js/format.js` (Task 7).
- Produces:
  - `buildWeeks(from, to) → (string|null)[][]`: Monday-start weeks, with `null` outside `[from, to]`.
  - `api.getCalendar({ fresh }) → Promise<Calendar>`, `api.createBooking(body) → Promise<{ status, body }>`, `api.getStatus(id) → Promise<{ status, body }>`.

- [ ] **Step 1: Write the failing test** `test/grid.test.js`

```js
const w = buildWeeks('2026-12-02', '2026-12-31');
expect(w).toHaveLength(5);
expect(w[0]).toEqual([null, null, '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
expect(w[4]).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null]);
```

- [ ] **Step 2: Run** `npx vitest run test/grid.test.js`. Expected: FAIL. Implement `grid.js`. Run again. Expected: PASS.

- [ ] **Step 3: Build the page.**
  - `index.html`:
    - `<html lang="lv">`
    - header: studio name placeholder and the title "Nodarbību kalendārs"
    - a legend of the groups (name, ages, color swatch), rendered from `calendar.groups`
    - `#desktop` grid and `#mobile` list containers; CSS shows one or the other at the `768px` breakpoint
    - `#status-banner`
    - a `<dialog id="booking">`
    - the footer: business details placeholders `[UZŅĒMUMA NOSAUKUMS] · Reģ. Nr. [...] · [e-pasts] · [tālrunis] · <a href="/noteikumi">Noteikumi</a>`
    - the Turnstile script `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit`
  - Desktop grid:
    - columns headed `P O T C Pk S Sv`
    - each cell shows its day number, plus one block per workshop: a group-colored left border and the text `16:00 Bērni · 3 brīvas`
    - each block is a `<button>`
  - Mobile list: only days with workshops, under `formatDayHeading`. Each workshop shows:
    - time `start–end`
    - a group chip with the name as text
    - `formatPrice`, `formatSeatsLeft`, and the names joined with `, `
    - a "Pieteikties" button, disabled and labeled "Pilns" when full
  - Empty state: `Tuvāko 30 dienu laikā nodarbību nav.`
  - Booking dialog:
    - details, then the names list
    - form fields: `Dalībnieka vārds` (for Bērni/Jaunieši: `Bērna vārds` with the hint `Tiks parādīts kalendārā`), `Vietu skaits` (select 1…min(seatsLeft, 8)), `E-pasts` / `Tālrunis` (for kids' groups: `Vecāka e-pasts` / `Vecāka tālrunis`)
    - a consent checkbox: `Piekrītu <a href="/noteikumi#privatums" target="_blank">noteikumiem un privātuma politikai</a>`
    - a Turnstile widget and a submit button `Pāriet uz apmaksu`
  - Submitting the form:
    - `201` → `location.href = checkoutUrl`
    - `400` → show the error under each field (`Lūdzu, aizpildiet` / `Nepareizs formāts`)
    - `409 insufficient` → `Diemžēl atlikušas tikai N vietas.` (with N = 0: `Diemžēl vietas vairs nav.`) and refresh the calendar with `fresh: true`
    - `409 closed` → `Pieteikšanās šai nodarbībai ir slēgta.`
    - `502` → `Maksājumu sistēma pašlaik nav pieejama. Lūdzu, mēģiniet vēlāk.`
    - `403` → `Lūdzu, apstipriniet, ka neesat robots.`
  - Returning with `?booking=ID[&result=…]`:
    - poll the status every 2 s for up to 30 s
    - `paid` → `Apmaksāts ✓ Apstiprinājums nosūtīts uz e-pastu.`
    - while `held` → `Gaida apmaksas apstiprinājumu…`
    - `expired`, `result=failed|cancelled` or a timeout → `Apmaksa neizdevās. Vietas ir atbrīvotas.`
    - then load the calendar with `fresh: true`
  - Style:
    - system font stack, white background, `#222` text, light gray grid lines
    - group colors appear only as left borders and chips
    - the dialog is keyboard-usable (native `<dialog>`, focus on the first field, Esc closes)
    - visible focus outlines
    - text contrast ≥ 4.5:1

- [ ] **Step 4: Verify manually** with `npm run dev`:
  - At 1200 px wide, the grid shows 5 weeks and the 3-workshop day fits.
  - At 375 px wide, the list shows only days with workshops.
  - The full workshop shows "Pilns" with a disabled button.
  - Book 2 seats → fake pay → the banner shows `Apmaksāts ✓` and the name appears with `+1`.
  - Tab through the page and the dialog using only the keyboard.
- [ ] **Step 5: Commit** `git add -A && git commit -m "feat: calendar page with booking dialog"`

---

### Task 12: Cancel page and terms page

**Files:**
- Create: `public/atcelt.html`, `public/js/cancel-page.js`, `public/noteikumi.html`
- Modify: `public/css/style.css`

**Interfaces:**
- Consumes: `GET`/`POST /api/cancel` (Task 9); `format.js` (Task 7).

- [ ] **Step 1: Build `atcelt.html` and `cancel-page.js`.**
  - Read `t` from the query string, `GET /api/cancel?t=` and render:
    - the group, `formatDayHeading(date)`, `start–end`, `formatSeats(seats)` and `formatPrice(amountEur)`
    - the refund line: `Atceļot tagad, atmaksa X € tiks veikta.` or `Līdz nodarbībai palikušas mazāk nekā 48 stundas — atmaksa netiek veikta.`
  - Show the button `Atcelt pieteikumu` only when `canCancel`, and ask for confirmation via a second click: `Jā, atcelt`.
  - Messages for each POST result:
    - `refund_pending` → `Pieteikums atcelts. Atmaksa tiks veikta dažu dienu laikā.`
    - `cancelled` → `Pieteikums atcelts.`
    - `already_cancelled` → `Šis pieteikums jau ir atcelts.`
    - `too_late` → `Nodarbība jau ir sākusies — atcelt vairs nav iespējams.`
    - 404 → `Saite nav derīga.`

- [ ] **Step 2: Build `noteikumi.html`** with spec §9.1's five sections and anchors `#sniedzejs`, `#pieteiksanas`, `#atcelsana`, `#dalibnieki`, `#privatums`.
  - Draft the Latvian text from the spec's facts:
    - the 15-minute hold, Klix, payment confirming the booking, 8 seats
    - the ≥48 h full refund, the <48 h no-refund rule, and that a workshop cancelled by the studio is refunded in full
    - the statement that the 14-day withdrawal right does not apply to leisure services on a specific date
    - age groups, and that a parent registers minors
    - data stored, purpose, the first name shown publicly, processors Google/Cloudflare/Klix/Resend, and the deletion-request contact
  - Use `[KVADRĀTIEKAVĀS]` placeholders for every business fact, the retention period and the studio rules.
  - Add the same footer as `index.html`.

- [ ] **Step 3: Verify manually** in `npm run dev`:
  - Book and fake-pay, then copy the cancel link from the terminal's fake-email log.
  - On the cancel page, cancel → the banner shows the refund message → the calendar shows the seats freed.
  - Reopening the link shows `Šis pieteikums jau ir atcelts.`
  - The consent link opens `/noteikumi#privatums`.
- [ ] **Step 4: Commit** `git add -A && git commit -m "feat: cancellation page and terms page"`

---

### Task 13: Setup docs, Klix webhook script, deploy readiness

**Files:**
- Create: `README.md`, `scripts/register-klix-webhook.mjs`

- [ ] **Step 1: Write `scripts/register-klix-webhook.mjs`.**
  - Run it as `node scripts/register-klix-webhook.mjs <SITE_URL>`, with `KLIX_SECRET_KEY` and `KLIX_BRAND_ID` set in the environment.
  - It POSTs to `https://portal.klix.app/api/v1/webhooks/` with `callback: ${SITE_URL}/api/klix/callback` and `events: ['payment.refunded', 'purchase.refund_failure']` (field names per the Klix schema).
  - It prints the returned `public_key`, which you then store with `wrangler secret put KLIX_WEBHOOK_PUBLIC_KEY`.

- [ ] **Step 2: Write `README.md`** in Latvian or English (the owner's choice; default English with Latvian UI terms). It should cover:
  1. **Local development:** `npm install`, `npm test`, `npm run dev` (fake mode, no credentials needed).
  2. **Google:**
     - create a project and enable the Sheets API
     - create a service account and its JSON key, then run `wrangler secret put GOOGLE_SERVICE_ACCOUNT_JSON`
     - create the spreadsheet with tabs `Workshops`, `Groups` and `Bookings`, using the exact header rows from `src/sheets/repo.js`
     - share the spreadsheet with the service-account email as Editor
     - set `SPREADSHEET_ID`
  3. **Klix:** Brand ID and Secret Key as secrets; run the webhook script; ask Klix about a sandbox.
  4. **Resend:** add the domain, add the DNS records in Cloudflare, `RESEND_API_KEY`, `EMAIL_FROM`.
  5. **Turnstile:** create a widget for the domain; `TURNSTILE_SITE_KEY` var and `TURNSTILE_SECRET` secret.
  6. **Business details:**
     - set the `BUSINESS_*` vars in `wrangler.jsonc`
     - replace every `[…]` placeholder in `public/index.html`, `public/atcelt.html` and `public/noteikumi.html`
     - review the terms text
  7. **Deploy:** in the Cloudflare dashboard → Workers → Create → Import a GitHub repository (Workers Builds), production branch `main`; set the custom domain and `SITE_URL`.
  8. **Owner's daily use:**
     - add a workshop row with the id left blank
     - filter `Bookings` by `status = paid`
     - `hidden = TRUE` to hide a workshop
     - handle rows with `note = refund_failed` in the Klix portal
     - optionally move old rows to an `Archive` tab
  9. **Free-plan note:** if Cloudflare reports CPU-limit errors, switch to Workers Paid ($5/month); no code changes are needed.

- [ ] **Step 3: Final verification.**
  - Run `npm test` → all PASS.
  - Run `npx wrangler deploy --dry-run` → bundles with no errors.
- [ ] **Step 4: Commit** `git add -A && git commit -m "docs: setup guide and Klix webhook registration script"`
