// Klix (Citadele) payment client. Web APIs only.
const DEFAULT_BASE = 'https://portal.klix.app/api/v1';

let cachedPublicKey = null;
export function _resetKlixCache() { cachedPublicKey = null; }

function pemToDer(pem) {
  const b64 = pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function verifyKlixSignature(rawBody, signatureB64, publicKeyPem) {
  try {
    const key = await crypto.subtle.importKey('spki', pemToDer(publicKeyPem),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const sigBin = atob(signatureB64);
    const sig = new Uint8Array(sigBin.length);
    for (let i = 0; i < sigBin.length; i++) sig[i] = sigBin.charCodeAt(i);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, rawBody);
  } catch {
    return false;
  }
}

export function createKlixClient({ brandId, secretKey, webhookPublicKey, fetch: fetchFn = fetch, baseUrl = DEFAULT_BASE }) {
  const headers = { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' };

  async function getPublicKey() {
    if (cachedPublicKey) return cachedPublicKey;
    const res = await fetchFn(`${baseUrl}/public_key/`, { method: 'GET', headers: { Authorization: headers.Authorization } });
    if (!res.ok) throw new Error(`Klix public_key failed: ${res.status}`);
    // Klix serves the key as a JSON string literal; accept a raw PEM body too.
    let pem = (await res.text()).trim();
    try { const parsed = JSON.parse(pem); if (typeof parsed === 'string') pem = parsed.trim(); } catch { /* raw PEM */ }
    if (!pem.includes('BEGIN PUBLIC KEY')) throw new Error('Klix public_key: unexpected body');
    cachedPublicKey = pem;
    return cachedPublicKey;
  }

  return {
    async createPurchase({ bookingId, email, productName, priceEur, seats, dueUnix, siteUrl }) {
      const booking = `${siteUrl}/?booking=${bookingId}`;
      const res = await fetchFn(`${baseUrl}/purchases/`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          brand_id: brandId,
          reference: bookingId,
          client: { email },
          purchase: {
            products: [{ name: productName, price: Math.round(priceEur * 100), quantity: seats }],
            language: 'lv',
            due_strict: true,
          },
          due: dueUnix,
          success_redirect: booking,
          failure_redirect: `${booking}&result=failed`,
          cancel_redirect: `${booking}&result=cancelled`,
          success_callback: `${siteUrl}/api/klix/callback`,
        }),
      });
      if (!res.ok) throw new Error(`Klix createPurchase failed: ${res.status}`);
      const data = await res.json();
      return { id: data.id, checkoutUrl: data.checkout_url };
    },

    async refund(purchaseId, clientName = 'Klients') {
      const res = await fetchFn(`${baseUrl}/purchases/${encodeURIComponent(purchaseId)}/refund/`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ client_name: String(clientName).slice(0, 70) }),
      });
      if (res.ok) return { ok: true };
      let error;
      try { error = await res.json(); } catch { error = `HTTP ${res.status}`; }
      return { ok: false, error };
    },

    getPublicKey,

    async verify(rawBody, signatureB64) {
      try {
        if (await verifyKlixSignature(rawBody, signatureB64, await getPublicKey())) return true;
      } catch { /* fall through to webhook key */ }
      return webhookPublicKey ? verifyKlixSignature(rawBody, signatureB64, webhookPublicKey) : false;
    },
  };
}
