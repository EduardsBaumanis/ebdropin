const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

const cache = new Map(); // client_email -> { token, exp (ms) }

export function _resetTokenCache() {
  cache.clear();
}

function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const enc = new TextEncoder();
const jsonSeg = (o) => b64url(enc.encode(JSON.stringify(o)));

function pemToDer(pem) {
  const body = pem
    .replace(/\\n/g, '\n')
    .replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
}

export async function getAccessToken({ serviceAccount, fetch: f = fetch, now = () => Date.now() }) {
  const nowMs = +now();
  const hit = cache.get(serviceAccount.client_email);
  if (hit && nowMs < hit.exp - 60_000) return hit.token;

  const iat = Math.floor(nowMs / 1000);
  const unsigned = `${jsonSeg({ alg: 'RS256', typ: 'JWT' })}.${jsonSeg({
    iss: serviceAccount.client_email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600,
  })}`;
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(serviceAccount.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned));
  const assertion = `${unsigned}.${b64url(new Uint8Array(sig))}`;

  const res = await f(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
  });
  if (!res.ok) throw new Error(`Token request failed: ${res.status}`);
  const { access_token, expires_in } = await res.json();
  cache.set(serviceAccount.client_email, { token: access_token, exp: nowMs + expires_in * 1000 });
  return access_token;
}
