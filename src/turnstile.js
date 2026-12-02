const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export async function verifyTurnstile({ token, ip, secret, fetch: fetchFn = fetch }) {
  try {
    const form = new FormData();
    form.set('secret', secret);
    form.set('response', token);
    if (ip) form.set('remoteip', ip);
    const res = await fetchFn(VERIFY_URL, { method: 'POST', body: form });
    const json = await res.json();
    return json.success === true;
  } catch {
    return false;
  }
}
