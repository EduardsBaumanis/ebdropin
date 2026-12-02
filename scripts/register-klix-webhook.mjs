// Registers the Klix webhook that reports refunds back to the site.
// Usage: KLIX_SECRET_KEY=... KLIX_BRAND_ID=... node scripts/register-klix-webhook.mjs https://your-domain.lv
const API = 'https://portal.klix.app/api/v1/webhooks/';

const secretKey = process.env.KLIX_SECRET_KEY;
const brandId = process.env.KLIX_BRAND_ID;
const siteUrlArg = process.argv[2];

const fail = (msg) => { console.error(`Error: ${msg}`); process.exit(1); };

if (!secretKey) fail('KLIX_SECRET_KEY is not set in the environment.');
if (!brandId) fail('KLIX_BRAND_ID is not set in the environment.');
if (!siteUrlArg) fail('Missing SITE_URL. Usage: node scripts/register-klix-webhook.mjs https://your-domain.lv');

let siteUrl;
try {
  const u = new URL(siteUrlArg);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('bad protocol');
  siteUrl = u.origin;
} catch {
  fail(`SITE_URL "${siteUrlArg}" is not a valid URL (example: https://your-domain.lv).`);
}

const body = {
  title: 'Keramika refunds',
  all_events: false,
  events: ['payment.refunded', 'purchase.refund_failure', 'purchase.paid'],
  callback: `${siteUrl}/api/klix/callback`,
};

let res;
try {
  res = await fetch(API, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
} catch (e) {
  fail(`Could not reach Klix: ${e.message}`);
}

const text = await res.text();
if (!res.ok) {
  console.error(`Klix responded with HTTP ${res.status}:\n${text}`);
  process.exit(1);
}

let data;
try { data = JSON.parse(text); } catch { fail(`Unexpected (non-JSON) response from Klix:\n${text}`); }
if (!data.public_key) fail(`Webhook created but no public_key in the response:\n${text}`);

console.log(`Webhook registered (callback: ${body.callback}).\n`);
// One line, so it can be pasted at the interactive prompt of `wrangler secret put`.
const oneLine = data.public_key.trim().split(/\s*\r?\n\s*/).join(' ');
console.log('Public key (single line, copy all of it):\n');
console.log(oneLine);
console.log('\nNow store it as a secret. Run this and paste the single line above when asked:\n');
console.log('  npx wrangler secret put KLIX_WEBHOOK_PUBLIC_KEY');
