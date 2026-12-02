import { getAccessToken, _resetTokenCache } from '../src/sheets/auth.js';

function b64(buf) {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
}
function unb64url(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
const dec = (s) => JSON.parse(new TextDecoder().decode(unb64url(s)));

async function setup() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify']);
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  const pem = `-----BEGIN PRIVATE KEY-----\n${b64(pkcs8).match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }), { status: 200 });
  };
  return { pair, serviceAccount: { client_email: 'svc@x.iam.gserviceaccount.com', private_key: pem }, calls, fetch };
}

beforeEach(() => _resetTokenCache());

test('posts a signed JWT assertion to the token endpoint', async () => {
  const { pair, serviceAccount, calls, fetch } = await setup();
  const tok = await getAccessToken({ serviceAccount, fetch, now: () => 1_700_000_000_000 });
  expect(tok).toBe('tok');
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe('https://oauth2.googleapis.com/token');
  expect(calls[0].init.method).toBe('POST');
  const form = new URLSearchParams(calls[0].init.body);
  expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
  const [h, p, s] = form.get('assertion').split('.');
  expect(dec(h)).toEqual({ alg: 'RS256', typ: 'JWT' });
  const payload = dec(p);
  expect(payload).toMatchObject({
    iss: 'svc@x.iam.gserviceaccount.com',
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
  });
  expect(payload.exp - payload.iat).toBe(3600);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pair.publicKey, unb64url(s),
    new TextEncoder().encode(`${h}.${p}`));
  expect(ok).toBe(true);
});

test('caches the token within its lifetime', async () => {
  const { serviceAccount, calls, fetch } = await setup();
  const now = () => 1_700_000_000_000;
  expect(await getAccessToken({ serviceAccount, fetch, now })).toBe('tok');
  expect(await getAccessToken({ serviceAccount, fetch, now: () => now() + 3000_000 })).toBe('tok');
  expect(calls).toHaveLength(1);
});

test('refreshes once within 60s of expiry', async () => {
  const { serviceAccount, calls, fetch } = await setup();
  await getAccessToken({ serviceAccount, fetch, now: () => 1_700_000_000_000 });
  await getAccessToken({ serviceAccount, fetch, now: () => 1_700_000_000_000 + 3541_000 });
  expect(calls).toHaveLength(2);
});

test('throws when the token endpoint fails', async () => {
  const { serviceAccount } = await setup();
  const fetch = async () => new Response('nope', { status: 401 });
  await expect(getAccessToken({ serviceAccount, fetch, now: () => 0 })).rejects.toThrow(/401/);
});
