# Keramika workshop booking site

A workshop calendar with online booking and payment for a pottery studio. It runs as a Cloudflare Worker with static pages. Bookings are stored in a Google Sheet. Payments go through Klix, confirmation emails through Resend, and bot protection is Cloudflare Turnstile.

This guide is written for the studio owner and whoever helps with the deployment. Latvian interface terms are quoted where useful.

Contents: 1 Local development, 2 Google, 3 Klix, 4 Resend, 5 Turnstile, 6 Business details, 7 Deploy, 8 Daily use, 9 Free-plan note.

---

## 1. Local development

You need Node.js 22 or newer (wrangler requires it).

```bash
npm install
npm test
npm run dev
```

`npm run dev` starts the site in **fake mode**. No accounts or credentials are needed. Open http://localhost:8787.

In fake mode:

- The calendar is filled with sample workshops, groups and bookings.
- The "Klix" checkout does not charge anything. It immediately marks the booking as paid (through `/api/dev/pay`).
- Emails are not sent. They are printed in the terminal, including the cancellation link.

If port 8787 is busy:

```bash
npm run dev -- --port 8791
```

---

## 2. Google (spreadsheet storage)

1. Go to https://console.cloud.google.com and create a project (for example "keramika").
2. In that project, open **APIs & Services > Library**, search for **Google Sheets API** and click **Enable**.
3. Open **APIs & Services > Credentials > Create credentials > Service account**. Give it any name and finish.
4. Open the new service account, go to the **Keys** tab, choose **Add key > Create new key > JSON**. A `.json` file is downloaded. Keep it private.
5. Store the key in Cloudflare. The key file has many lines, so do **not** paste it at the prompt (only the first line may be stored). Feed the file in instead. Do this after the Worker exists (see section 7), from the project folder:

   Git Bash / macOS / Linux:
   ```bash
   npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_JSON < /path/to/key.json
   ```
   PowerShell:
   ```powershell
   Get-Content -Raw C:\path\to\key.json | npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_JSON
   ```

   Keep the JSON file **outside** the repository folder, never commit it, and delete it (or store it safely) after uploading.
6. Create a new Google Sheet with three tabs named exactly `Workshops`, `Groups` and `Bookings` (capital first letter, English spelling).
7. Put the header row in **row 1** of each tab, exactly as below (one word per column, starting in column A).

   **Workshops** (columns A-G)

   | id | date | start | end | group | price_eur | hidden |
   |----|------|-------|-----|-------|-----------|--------|

   **Groups** (columns A-C)

   | name | ages | color |
   |------|------|-------|

   **Bookings** (columns A-Q)

   | booking_id | workshop_id | workshop_label | first_name | seats | email | phone | amount_eur | status | hold_expires_at | klix_purchase_id | cancel_token_hash | created_at | paid_at | cancelled_at | consent_at | note |
   |---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|

   The `Bookings` tab is filled in by the site. Only the header row is needed.

8. Fill in `Groups`. Example rows (the colors are placeholders, change them to taste):

   | name | ages | color |
   |------|------|-------|
   | Bērni | 8–12 | #E8A33D |
   | Jaunieši | 13–16 | #3D8FE8 |
   | Vakara grupa | 17+ | #7A4FD1 |

9. Click **Share** on the spreadsheet and add the service account's email address (the `client_email` in the JSON file, looks like `name@project.iam.gserviceaccount.com`) as **Editor**. Untick "Notify people" if you like.
10. Copy the spreadsheet ID from its address, `https://docs.google.com/spreadsheets/d/<THIS PART>/edit`, and put it in `wrangler.jsonc` as `SPREADSHEET_ID`.

**Rules for editing `Workshops`:**

- Leave `id` blank for new rows. It is filled in automatically the first time the site reads the sheet.
- Never change an `id` once bookings exist for that workshop.
- `hidden` = `TRUE` hides the workshop from the calendar.
- Times (`start`, `end`, as `17:00`) are Riga local time.
- `date` can be typed as `2026-12-15` or `15.12.2026`, or be a real date cell.
- `price_eur` is the price per seat in euro, for example `25`.
- `group` must match a `name` in `Groups`.
- Rows with a missing or invalid date, time, price or group are skipped.

---

## 3. Klix (payments)

Klix is the payment provider (Citadele). The site talks to `https://portal.klix.app/api/v1`.

1. Get a **Brand ID** and a **Secret Key** from your Klix portal / account manager. Ask Klix whether they can give you a **sandbox** (test) account so you can try payments without real money. This is recommended before going live.
2. Store both as secrets:
   ```bash
   npx wrangler secret put KLIX_BRAND_ID
   npx wrangler secret put KLIX_SECRET_KEY
   ```
3. After the site is deployed on its final address (section 7, steps 1-5), register the refund webhook. It tells the site when Klix has finished (or failed) a refund. Run this from the project folder:

   Git Bash / macOS / Linux:
   ```bash
   KLIX_SECRET_KEY=your-secret-key KLIX_BRAND_ID=your-brand-id node scripts/register-klix-webhook.mjs https://your-domain.lv
   ```
   PowerShell:
   ```powershell
   $env:KLIX_SECRET_KEY="your-secret-key"; $env:KLIX_BRAND_ID="your-brand-id"; node scripts/register-klix-webhook.mjs https://your-domain.lv
   ```
4. The script prints the **public key as a single line**. Store it:
   ```bash
   npx wrangler secret put KLIX_WEBHOOK_PUBLIC_KEY
   ```
   and paste that whole single line when asked (it starts with `-----BEGIN` and ends with `-----END ... -----`).
5. Running the script again creates a **duplicate** webhook. If you re-run it (for example after a domain change), remove the old webhooks in the Klix portal.

How events work: a successful payment arrives through the `success_callback` set on each purchase. Refund results (`payment.refunded`, `purchase.refund_failure`) arrive through the webhook registered above, which also subscribes to `purchase.paid` as a backup for `success_callback` (duplicates are harmless). All go to `/api/klix/callback`, and each is verified with Klix's public key.

---

## 4. Resend (email)

1. Create an account at https://resend.com and open **Domains > Add Domain**. Enter your domain.
2. Resend shows DNS records (SPF, DKIM, and so on). Add them in the Cloudflare dashboard under your domain's **DNS**, then click **Verify** in Resend.
3. Create an API key in Resend (**API Keys**) and store it:
   ```bash
   npx wrangler secret put RESEND_API_KEY
   ```
4. Set `EMAIL_FROM` in `wrangler.jsonc` to an address on the verified domain, for example `pieteikumi@your-domain.lv`.

---

## 5. Turnstile (bot protection)

1. In the Cloudflare dashboard open **Turnstile > Add widget**. Enter your site's domain and create the widget.
2. Put the **Site key** into `wrangler.jsonc` as `TURNSTILE_SITE_KEY`.
3. Store the **Secret key**:
   ```bash
   npx wrangler secret put TURNSTILE_SECRET
   ```

---

## 6. Business details and legal text

1. In `wrangler.jsonc`, replace the `BUSINESS_*` values: `BUSINESS_NAME`, `BUSINESS_REG_NO`, `BUSINESS_ADDRESS`, `BUSINESS_EMAIL`, `BUSINESS_PHONE`, `BUSINESS_VAT`. Also set `SITE_URL` and `EMAIL_FROM`.
2. Replace every `[...]` placeholder in these files:

   | File | Placeholders |
   |------|--------------|
   | `wrangler.jsonc` | `[UZŅĒMUMA NOSAUKUMS]`, `[REĢ. NR.]`, `[ADRESE]`, `[E-PASTS]`, `[TĀLRUNIS]`, `[PVN STATUSS]` |
   | `public/index.html` | `[STUDIJAS NOSAUKUMS]`; footer: `[UZŅĒMUMA NOSAUKUMS]`, `Reģ. Nr. [...]`, `[e-pasts]`, `[tālrunis]` |
   | `public/atcelt.html` | `[STUDIJAS NOSAUKUMS]`; same footer placeholders as above |
   | `public/noteikumi.html` | `[STUDIJAS NOSAUKUMS]`, `[UZŅĒMUMA NOSAUKUMS]`, `[REĢ. NR.]`, `[JURIDISKĀ ADRESE]`, `[E-PASTS]`, `[TĀLRUNIS]`, `[PVN STATUSS]` (several places, including the price sentence "[PVN STATUSS: cenās ir iekļauts PVN / PVN netiek piemērots]" where you keep one option), `[STUDIJAS NOTEIKUMI]`, `[GLABĀŠANAS TERMIŅŠ]`, footer |

   Tip: search each file for `[` to find what is left.
3. **Terms page (`public/noteikumi.html`).** The text is a **draft, not legal advice**. Have a lawyer review it, especially the withdrawal rights and privacy sections. Before going live:
   - The HTML comment at the very top ("PROJEKTS (DRAFT) ...") is invisible to visitors. It can stay or go.
   - The **visible** inline owner note in the body, "[Īpašniekam: lūdzu, pārbaudiet ... ar juristu]" (around line 52), must be removed before going live.
   - Replace the "piemēram" hint after `[STUDIJAS NOTEIKUMI]` ("piemēram, apģērbs, māla radītie netīrumi, ...") with your real rules.
   - Re-read the whole page against how your studio actually works.

---

## 7. Deploy

The site deploys automatically from GitHub using Cloudflare Workers Builds.

1. Push this repository to GitHub.
2. In the Cloudflare dashboard go to **Workers & Pages > Create > Import a repository** (Workers Builds) and pick the GitHub repository.
3. Set the production branch to `main`. Leave the build command empty. The deploy command is `npx wrangler deploy`.
4. Add a custom domain under **Settings > Domains & Routes**, and set `SITE_URL` in `wrangler.jsonc` to the same address (`https://your-domain.lv`, no trailing slash). Commit and push so it redeploys.
5. Now that the Worker exists, set the secrets (sections 2-5): `GOOGLE_SERVICE_ACCOUNT_JSON`, `KLIX_BRAND_ID`, `KLIX_SECRET_KEY`, `RESEND_API_KEY`, `TURNSTILE_SECRET`. Use `npx wrangler secret put NAME` (after `npx wrangler login` on your computer) or the dashboard under the Worker's **Settings > Variables and Secrets**.
6. Last, register the Klix webhook (section 3, steps 3-5). This produces the final secret, `KLIX_WEBHOOK_PUBLIC_KEY`.
7. Make a real test booking (use the Klix sandbox if you have one), check that the row appears in `Bookings`, the email arrives, and the cancel link works.

To check that the project bundles without deploying: `npx wrangler deploy --dry-run`.

---

## 8. Owner's daily use

**Adding a workshop:** add a row at the bottom of `Workshops` with date, start, end, group and price. Leave `id` blank. Set `hidden` to `TRUE` to hide a workshop. Changes appear on the site within about 30 seconds.

**Seeing who is coming:** in `Bookings`, filter the `status` column by `paid`.

**Capacity and holds:** each workshop has 8 seats. When someone starts a booking, the seats are held for 15 minutes while they pay.

**Booking statuses**

| status | meaning |
|--------|---------|
| `held` | Seats reserved, waiting for payment (about 15 minutes). |
| `paid` | Paid and confirmed. |
| `expired` | Only written when creating the Klix payment failed, so the customer never got a payment page. Abandoned checkouts are not marked: they stay `held` with a `hold_expires_at` in the past, and they take no seats. |
| `cancelled` | Cancelled by the customer. |
| `refund_pending` | A refund was requested from Klix and is not confirmed yet. |
| `refunded` | Klix confirmed the refund. |

**Cancellations:** customers cancel through the link in their confirmation email. Cancelling at least 48 hours before the workshop refunds automatically through Klix. Closer than that, there is no automatic refund.

**The `note` column.** Rows with a value here may need your attention:

| note | meaning | what to do |
|------|---------|------------|
| `email_error` | The booking is fine but the confirmation email could not be sent. | Contact the customer by phone or email and send them the details. The cancel link cannot be re-sent (only its hash is stored). If the customer wants to cancel, cancel by hand: set `status` to `cancelled`, and refund in the Klix portal if the workshop is 48 hours or more away. |
| `late_payment_no_seats` | The customer paid after their hold had expired and the seats were already gone. | The site has already requested the refund and Klix accepted it. Do **not** refund again; just check that the Klix portal shows it as refunded. Tell the customer. |
| `refund_failed` | Klix did not complete the refund. This is the only note that needs a manual refund. | Open the purchase in the Klix portal (find it using `klix_purchase_id`) and refund it by hand. Then set `status` to `refunded` and clear the note. |

**Housekeeping:** you can move old rows to an `Archive` tab (create it yourself, with the same header row). Copy the rows to `Archive`, then remove them from `Bookings` with right-click, **Delete row** (do not cut and paste, which leaves blank rows). Do not delete the header row. You may filter `Bookings` but never sort it. Archive at quiet times, not while customers are booking. Never edit the `Bookings` columns of active bookings by hand, except as described above.

---

## 9. Free-plan note

The Cloudflare free plan is enough to start. If Cloudflare reports CPU-limit errors, switch the account to **Workers Paid** ($5/month). No code changes are needed.

Google Sheets allows 60 reads per minute per user, and the service account counts as one user. The site retries briefly on quota errors (HTTP 429) and the page polls payment status every 3 seconds, which is fine for a small workshop; heavy traffic could still hit the limit.
