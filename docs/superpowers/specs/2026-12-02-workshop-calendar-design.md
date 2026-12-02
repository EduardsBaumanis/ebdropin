# Pottery Workshop Calendar & Registration — Design

Date: 2026-12-02
Status: Draft, awaiting owner approval

## 1. Intent

A pottery studio needs one public page where people see what workshops are on in the next 30 days, see who else is coming, and book and pay for seats. The owner runs everything from a Google Sheet and does not want an admin UI. The site is in **Latvian**.

This repo is a new standalone site. The calendar page is its first and main page. A terms page (`/noteikumi`) supports it, because online payment requires one (see §9.1).

## 2. Goals, non-goals, anti-goals

**Goals**
- Show the next 30 days of workshops. There are 0–3 per day.
- Each workshop belongs to one of three age groups. Each group has its own color.
- Each workshop shows its time, price, seats left and the first names of booked participants.
- People can book 1+ seats and pay online through **Klix**.
- People can cancel themselves through an emailed link. The refund is automatic if they cancel ≥48 h before the start.
- The owner manages workshops and sees all bookings in Google Sheets.
- The source code lives on GitHub. Hosting is on Cloudflare.

**Non-goals (v1)**
- Admin UI. The Sheet is the admin.
- Waitlists.
- Partial cancellation, for example cancelling 1 of 3 seats. Cancellation is all-or-nothing per booking.
- Automatic handling when the owner cancels a whole workshop. The owner refunds in the Klix portal and contacts people manually.
- Notification emails to the owner. The owner checks the Sheet.
- Multiple languages. The site is Latvian only.
- Recurring/template workshops. The owner adds each workshop as a row.

**Anti-goals.** Any of these counts as a failure, even if the rest works.
- Overbooking: more than 8 seats taken for a workshop. This must be impossible, including when two people race for the last seat.
- Someone is charged but has no seat, or has a seat but wasn't charged. The exception is the explicit "pay later" case, which this design does not have.
- Emails or phone numbers become visible to the public or reach the browser of anyone except the person who entered them.
- Last names or other identifying details of children become visible publicly.

## 3. Decisions made with the owner

| Topic | Decision |
|---|---|
| Groups | **Bērni (8–12)**, **Jaunieši (13–16)**, **Vakara grupa (17+)**, each with its own color |
| Capacity | Fixed **8 seats** for every workshop |
| Price | Varies per workshop and is set in the Sheet, in EUR |
| Form fields | Contact email, contact phone, participant first name, number of seats |
| Minors | For the Bērni and Jaunieši groups, a parent registers. The parent's email and phone are stored, and the child's first name is shown publicly |
| Public names | **First name only**. Extra seats show as "+N", e.g. "Anna +2" |
| Multi-seat | Allowed. Only the seat count is recorded for extra seats, not the extra people's names |
| Payment | Klix, online, at booking time |
| Seat hold | Seats are held **15 min** during checkout and released if unpaid |
| Cancellation | A self-cancel link is sent by email. **Full refund if ≥48 h before start**. Under 48 h the seat is freed with no refund |
| Emails | The participant gets a booking confirmation (with the cancel link) and a cancellation confirmation. The owner gets no emails |
| Booking cutoff | Booking closes at the workshop's start time |
| Layout | Month-style grid on desktop, day list on mobile |
| Shown per workshop | Start–end time, price, seats left (plus names) |
| Style | Minimal and clean. Neutral palette, with color used only for the groups |
| Frontend | Plain HTML/CSS/JS with no build step |
| Backend | A Cloudflare Worker with a Google service account. Credentials never reach the browser |
| Domain | The owner's domain is on Cloudflare |

## 4. Approaches considered

**A. Worker + Durable Object seat lock in front of the Sheet (chosen)**
A Durable Object (DO) serializes booking attempts per workshop, so two people can never both get the last seat. The Sheet remains the only data store. Cost: about 100 extra lines of code. DOs on SQLite storage run on Cloudflare's free plan.

**B. Worker only: write the hold, re-count, roll back if over capacity**
This is simpler, but there is a sub-second race window in which two people can both get the last seat. That leads to a real customer being charged and then needing a refund and an apology. It was rejected because it violates the overbooking anti-goal.

**C. Cloudflare D1 database as the source of truth, with the Sheet as a mirror**
This was rejected. The owner edits the Sheet directly, so two-way sync would create conflicts and complexity.

The owner chose **A** to remove the one failure that hurts a customer.

## 5. Architecture

```
Browser (static HTML/CSS/JS)
   │  fetch /api/*
   ▼
Cloudflare Worker (static assets + API)  ── serves the page too
   ├── WorkshopLock Durable Object (one instance per workshop id) — mutex for seat-taking
   ├── Google Sheets API (service account, JWT → OAuth token, cached)
   ├── Klix API (create purchase, refund, verify callbacks)
   └── Resend API (transactional email from the owner's domain)
```

- **Deployment (my call):** a single Cloudflare **Worker with Static Assets** and the DO, deployed from GitHub with Workers Builds (it auto-deploys on push to `main`). This is used instead of Cloudflare Pages because Pages Functions cannot define Durable Objects themselves. Static assets and the API on one Worker keep everything in one deploy. The site is served on the owner's domain.
- **Cloudflare plan (my call):** build for the **free Workers plan**, which allows 10 ms of CPU time per request. To stay within it:
  - Cache the Google access token (for its ~1 h lifetime) and the Klix public key.
  - Read only the columns needed, in bounded ranges.
  - Compute seat counts only for workshops in the visible 30-day window.
  - Paid and cancelled bookings older than ~90 days can be moved to an `Archive` tab, either by the owner or by a scheduled job left to the builder.

  If CPU limits are still hit, the fallback is the $5/month Workers Paid plan, with no code changes.
- **Time zone:** all times are **Europe/Riga**. The Sheet holds local times, and the Worker converts them when comparing to "now".

## 6. Google Sheet structure

The spreadsheet is shared with the service account's email as Editor. There are three tabs, and the header row is fixed.

**`Workshops`** (owner-edited)

| Column | Example | Notes |
|---|---|---|
| `id` | `w-7f3a` | Unique and stable. **The Worker fills it in if blank** (my call), so the owner never invents ids. The owner must not change it once bookings exist |
| `date` | `2026-12-15` | |
| `start` | `16:00` | |
| `end` | `17:30` | |
| `group` | `Bērni` | Must match a name in `Groups` |
| `price_eur` | `25` | Price per seat |
| `hidden` | `TRUE` / blank | Lets the owner hide a workshop without deleting its row (my call) |

Rows that are invalid (bad date, unknown group, missing price) are skipped and logged, and the page does not break.

**`Bookings`** (written by the Worker; the owner reads it and may edit it)

| Column | Notes |
|---|---|
| `booking_id` | Short, human-readable id, e.g. `K7F3Q` |
| `workshop_id` | Links to `Workshops.id` |
| `workshop_label` | Denormalized label for the owner to read, e.g. `2026-12-15 16:00 Bērni` |
| `first_name` | The name shown publicly |
| `seats` | 1…available |
| `email`, `phone` | Contact (the parent, for kids' groups) |
| `amount_eur` | seats × price at the time of booking |
| `status` | `held` → `paid` → (`cancelled` \| `refund_pending` → `refunded`) ; or `held` → `expired` |
| `hold_expires_at` | ISO timestamp, now + 15 min |
| `klix_purchase_id` | |
| `cancel_token_hash` | SHA-256 of the cancel token. The raw token exists only in the email |
| `created_at`, `paid_at`, `cancelled_at` | ISO timestamps |
| `consent_at` | When the privacy/consent box was ticked |

**Seat counting rule:** taken seats = the sum of `seats` where `status = paid`, plus `held` rows where `hold_expires_at > now`. Cancelled, refund_pending, refunded and expired bookings take no seats. Holds expire lazily (they simply stop counting). A row's status may be rewritten to `expired` later, but nothing depends on that.

If the owner manually deletes or changes a booking row, the change takes effect on the next count. The Sheet is the truth.

**`Groups`** (owner-edited, rarely)

| `name` | `ages` | `color` |
|---|---|---|
| Bērni | 8–12 | e.g. `#E8A33D` |
| Jaunieši | 13–16 | e.g. `#3D8FE8` |
| Vakara grupa | 17+ | e.g. `#7A4FD1` |

The colors are placeholders (my call). The owner can change them in the Sheet.

**Config (Worker variables, not the Sheet):** `CAPACITY=8`, `HOLD_MINUTES=15` (Klix deadline), `HOLD_GRACE_MINUTES=2` (internal hold = 17 min), `REFUND_WINDOW_HOURS=48`, `DAYS_AHEAD=30`, `MAX_SEATS_PER_BOOKING=8` (also limited by availability).

## 7. Flows

### 7.1 View calendar
1. The page loads and calls `GET /api/calendar`.
2. The Worker reads `Workshops`, `Groups` and `Bookings`. It returns the workshops from today to today+30 that are not hidden and have not started, with these fields: `id, date, start, end, group, color, price_eur, seats_left, names[]`.
   - `names[]` contains **paid bookings only**, formatted as `"Anna"` or `"Anna +2"`. Held bookings reduce `seats_left` but are not named.
   - The response is cached at the edge for **~30 s**. This stays inside the Sheets API quota (300 reads/min) and keeps the page fast. The cache is skipped right after a booking or cancel, so that user sees their own change.
3. The response contains no emails, phones or tokens.

### 7.2 Book
1. The user clicks "Pieteikties" (sign up) on a workshop. A dialog shows the group, date, time and price, plus a form:
   - first name
   - number of seats (1…seats_left)
   - email
   - phone
   - a required consent checkbox
   - **Cloudflare Turnstile** (my call). This stops bots from holding all the seats for 15 minutes at a time.
2. `POST /api/bookings` → the Worker validates the input and verifies Turnstile, then calls the workshop's **DO**:
   - Inside the DO (serialized per workshop), it re-reads the bookings for that workshop and computes the seats taken.
     - If there aren't enough seats, it returns `409` with the current seats left.
     - If the workshop has started, it returns `409 closed`.
   - It appends a `held` row with `hold_expires_at = now+15m` and generates the `booking_id` and cancel token.
3. Still inside the DO's critical section, the Worker creates the Klix purchase (`POST /api/v1/purchases/`) with:
   - products: workshop label × seats at `price_eur`
   - `client.email`
   - `reference = booking_id`
   - `due = hold_expires_at`, with `due_strict: true` (Klix rejects payment after the hold ends)
   - `language: "lv"`
   - success/failure/cancel redirects back to the site with `?booking=<booking_id>`
   - `success_callback` pointing to `/api/klix/callback`

   It writes `klix_purchase_id` to the row and returns `checkout_url`.
4. The browser redirects to Klix checkout.
5. **Payment confirmation:** Klix calls `POST /api/klix/callback`.
   - The Worker verifies the `X-Signature` header: RSA PKCS#1 v1.5 over SHA-256 of the raw body, checked against the Klix public key from `GET /api/v1/public_key/`, which is cached.
   - Klix delivers callbacks at least once, so they are handled **idempotently**:
     - if the row is already `paid`, return 200 and do nothing
     - otherwise set `status=paid` and `paid_at`, then send the confirmation email
   - **Late payments (my call):** the callback goes through the workshop's DO, the same lock used for booking.
     - If the hold is still valid, or it has expired but enough seats are still free, the booking becomes `paid`.
     - If the hold expired and the seats have been taken since, the Worker immediately issues a full Klix refund, sets the status to `refund_pending` with the note `late_payment_no_seats`, and emails the customer an apology with the refund confirmation.
   - **Grace period (my call):** the Klix `due` is set to hold start + 15 min, but internally the hold counts for **17 min**. A payment that starts just before the deadline and finishes just after it still lands on a reserved seat. This makes the refund case above very rare.
6. **Return page:** the user lands on `/?booking=K7F3Q`.
   - The page polls `GET /api/bookings/K7F3Q/status` for up to about 30 s and shows "Apmaksāts ✓" (paid), "Gaida apmaksu…" (waiting for payment) or "Apmaksa neizdevās" (payment failed).
   - This status response returns only `status` and the public workshop info, never contact data.
7. If the user abandons checkout or payment fails, the hold simply expires after 15 minutes and the seats are free again. A cancel or failure redirect may also mark the row `expired` straight away (an optimization, not required).

### 7.3 Cancel
1. The confirmation email contains `https://<domain>/atcelt?t=<token>`. The token is 128-bit, random and URL-safe. Only its hash is stored.
2. `GET /api/cancel?t=…` → returns the booking summary: workshop, seats and amount, plus whether a refund applies (`now ≤ start − 48h`). The page shows this with an "Atcelt pieteikumu" (cancel booking) button. The GET has no side effects, so email link scanners can't cancel bookings.
3. `POST /api/cancel` with the token:
   - **≥48 h before the start:** the Worker calls Klix `POST /api/v1/purchases/{id}/refund/` with no amount, which means a full refund.
     - It sets `status=refund_pending`, which frees the seats immediately.
     - It sends the cancellation email: "atmaksa €X tiks veikta" (a refund of €X will be made).
     - The `payment.refunded` webhook moves the row to `refunded`.
     - If the refund fails (`400 purchase_refund_error` or a `purchase.refund_failure` webhook), the row keeps the `refund_pending` status plus a note in the Sheet, so the owner can handle it manually.
   - **<48 h before the start:** it sets `status=cancelled` and sends the cancellation email: "atmaksa netiek veikta" (no refund).
   - **After the workshop has started:** it returns a "can no longer cancel" message.
   - It is idempotent: a booking that is already cancelled shows "already cancelled".

### 7.4 Owner workflow
- Add a workshop: add a row to `Workshops` (date, start, end, group, price) and leave `id` blank. It appears on the site within about 30 s.
- See who's coming: filter `Bookings` by workshop and `status=paid`.
- Hide a workshop: set `hidden=TRUE`. Existing bookings are not refunded automatically; refund them in the Klix portal.

## 8. Emails (Resend)

- They are sent from an address on the owner's domain, e.g. `pieteikumi@<domain>`. This needs Resend's SPF/DKIM DNS records added in Cloudflare DNS.
- **Booking confirmation:** group, date, time, seats, amount paid, booking id, and the cancel link with the refund rule ("bezmaksas atcelšana līdz <datetime>" = free cancellation until <datetime>).
- **Cancellation confirmation:** workshop, seats, and the refund outcome.
- Both emails have a footer with the business name, registration number, VAT status/number and contact details, plus a link to `/noteikumi`. The booking confirmation also states the amount paid and the VAT line (or "nav PVN maksātājs"). The Klix receipt is the payment receipt; the email is not a formal invoice.
- Both are in Latvian and plain/simple HTML. The exact wording is left to the builder, and the owner reviews it.
- A failure to send email must **not** roll back a payment or a cancellation. The failure is logged, and an `email_error` note is written to the row.

## 9. Page design

- One page, `index.html`, with a few small JS modules and one CSS file. There is no framework and no build step.
- **Desktop (≥ ~768px):** a weekly-row grid from today to today+30, with Monday-start weeks and Latvian day/month names. Each day cell lists its 0–3 workshops as small colored blocks (`16:00 Bērni · 3 brīvas`). Clicking a block opens a dialog with full details, names and the booking form.
- **Mobile:** a list of only the days that have workshops. Each workshop shows time, group (as a color chip), price, seats left, names and a "Pieteikties" button.
- **States:** "Pilns" (full; button disabled), "Pieteikšanās slēgta" (registration closed; started), and an empty state when there are no workshops in the next 30 days.
- There is a legend with the three groups, their ages and colors. A short privacy note is linked from the consent checkbox.
- Accessibility: color is never the only signal (the group name is always shown as text), there is keyboard-usable dialog behavior, and contrast is sufficient.
- The footer on every page shows the business name, registration number, contact email/phone, and a link to `/noteikumi`.

### 9.1 Terms page — `/noteikumi`

The owner had no legal or merchant content. Klix onboarding and EU/Latvian distance-selling rules expect it, so a static page is added. It uses the same minimal style and is plain HTML. Its sections are:

1. **Pakalpojuma sniedzējs** (service provider): business name, registration number, legal address, email, phone, and VAT status (VAT number, or "nav PVN maksātājs" = not VAT-registered).
2. **Pieteikšanās un apmaksa** (booking and payment): how booking works, the 15-minute seat hold, payment through Klix, prices in EUR including any VAT, when the booking is confirmed (on successful payment), and the 8-seat limit.
3. **Atcelšana un atmaksa** (cancellation and refunds): free cancellation with a full refund ≥48 h before the start through the emailed link; under 48 h, no refund; how long refunds take; what happens if the studio cancels a workshop (full refund, handled by the owner).
   - The page should state that the 14-day right of withdrawal does not apply to leisure services booked for a specific date (Consumer Rights Directive Art. 16(l), as adopted into Latvian law). **The owner should verify this.**
4. **Dalībnieki** (participants): the age groups, that a parent or guardian registers minors, and any studio rules (clothing, clay being messy, etc.; the owner supplies these).
5. **Privātuma politika** (privacy policy): the data stored (contact email, phone, participant first name), the purpose (booking, contact, payment), that the first name is shown publicly on the calendar, the processors (Google, Cloudflare, Klix, Resend), the retention period, and how to request deletion. The consent checkbox in the booking form links to this section.

The builder drafts all the text in Latvian from the facts in this document, with **placeholders** for the business details. **The owner fills in the placeholders and reviews the text before going live.** This is a practical draft, not legal advice.

## 10. Security & privacy

- **Secrets are stored as Worker secrets:**
  - Google service account key
  - Klix Brand ID and Secret Key
  - Resend API key
  - Turnstile secret
- Contact data is only ever written to the Sheet and never returned by any API.
- Klix callbacks are trusted only after the signature check passes.
- Cancel tokens are stored hashed. The cancel GET is read-only.
- Input is validated server-side: name length/characters, email format, phone format, seats range.
- GDPR: a required consent checkbox linking to the privacy section of `/noteikumi` (§9.1). **The owner approves the privacy text.**

## 11. What the owner must provide before go-live

1. A Klix merchant account, plus the **Brand ID and Secret Key**. Also ask Klix whether a **sandbox/test** environment exists.
2. A Resend account, plus the DNS records added for the sending domain.
3. A Google Cloud project with the Sheets API enabled, a service account and its JSON key, and the spreadsheet shared with that service account.
4. **Business details** for the terms page, the footer and the emails: legal name, registration number, legal address, contact email/phone, and VAT status. Then a **review of the drafted `/noteikumi` text**, including studio rules and the data retention period. Klix may require this page to be live before approving the merchant account. Final group colors, if the placeholders aren't wanted.
5. The domain/subdomain the site should be served on.

## 12. Left to the builder

- Code structure and file layout, and the testing approach.
- The exact visual design within "minimal & clean".
- The wording of the Latvian UI copy and emails (the owner reviews it).
- The Google auth implementation (signing the JWT with WebCrypto in the Worker).
- How the Klix public key is cached, and the retry/backoff behavior on Sheets API errors.
- Whether the Klix redirect also marks failed holds as `expired` straight away.
