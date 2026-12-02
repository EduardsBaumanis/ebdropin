import { CONFIG } from './config.js';
import { createRepo } from './sheets/repo.js';
import { createSheetsClient } from './sheets/client.js';
import { getAccessToken } from './sheets/auth.js';
import { createKlixClient } from './klix.js';
import { createResendSender } from './email/resend.js';
import { verifyTurnstile } from './turnstile.js';
import { createFakeSheets, createFakeKlix, createFakeEmail } from './dev/fakes.js';
import { createInProcessLock } from './lock.js';
import { seedDevData } from './dev/seed.js';

let devDeps = null;

function makeDevDeps(env) {
  const sheets = createFakeSheets(seedDevData(new Date()));
  const email = createFakeEmail();
  const send = email.send;
  email.send = async (msg) => {
    await send(msg);
    console.log(`[dev email] to=${msg.to} subject=${msg.subject}\n${msg.text}`);
  };
  const deps = {
    sheets,
    repo: createRepo(sheets),
    klix: createFakeKlix(),
    email,
    verifyTurnstile: async () => true,
    now: () => new Date(),
    config: CONFIG,
    siteUrl: env.SITE_URL,
    business: businessFrom(env),
    turnstileSiteKey: '1x00000000000000000000AA', // Cloudflare's always-pass test key
    cache: null,
    devMode: true,
  };
  deps.lock = createInProcessLock(() => deps);
  return deps;
}

const businessFrom = (env) => ({
  name: env.BUSINESS_NAME, regNo: env.BUSINESS_REG_NO, address: env.BUSINESS_ADDRESS,
  email: env.BUSINESS_EMAIL, phone: env.BUSINESS_PHONE, vat: env.BUSINESS_VAT,
});

export function makeDeps(env, ctx, request) {
  if (env.USE_FAKES === 'true') {
    devDeps ??= makeDevDeps(env);
    // Dev mode: links (checkout, cancel) must point at whatever origin the browser is using.
    if (request) devDeps.siteUrl = new URL(request.url).origin;
    return devDeps;
  }
  const sheets = createSheetsClient({
    spreadsheetId: env.SPREADSHEET_ID,
    getToken: () => getAccessToken({ serviceAccount: JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON), fetch }),
    fetch,
  });
  return {
    repo: createRepo(sheets),
    klix: createKlixClient({
      brandId: env.KLIX_BRAND_ID, secretKey: env.KLIX_SECRET_KEY, webhookPublicKey: env.KLIX_WEBHOOK_PUBLIC_KEY, fetch,
    }),
    email: createResendSender({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM, fetch }),
    verifyTurnstile: (token, ip) => verifyTurnstile({ token, ip, secret: env.TURNSTILE_SECRET, fetch }),
    lock: (id) => env.WORKSHOP_LOCK.get(env.WORKSHOP_LOCK.idFromName(id)),
    now: () => new Date(),
    config: CONFIG,
    cache: caches.default,
    waitUntil: ctx ? (p) => ctx.waitUntil(p) : undefined,
    business: businessFrom(env),
    siteUrl: env.SITE_URL,
    turnstileSiteKey: env.TURNSTILE_SITE_KEY,
  };
}
