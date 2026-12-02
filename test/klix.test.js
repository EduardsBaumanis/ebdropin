import { createKlixClient, verifyKlixSignature, _resetKlixCache } from '../src/klix.js';
import { createFakeKlix } from '../src/dev/fakes.js';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const enc = (s) => new TextEncoder().encode(s);

async function makeKeys() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify']);
  const spki = await crypto.subtle.exportKey('spki', pair.publicKey);
  const lines = b64(spki).match(/.{1,64}/g).join('\n');
  return { pair, pem: `-----BEGIN PUBLIC KEY-----\n${lines}\n-----END PUBLIC KEY-----\n` };
}
const sign = async (pair, text) => b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, enc(text)));

beforeEach(() => _resetKlixCache());

describe('createPurchase', () => {
  test('posts the purchase and returns id + checkoutUrl', async () => {
    const fetch = vi.fn(async () => json(201, { id: 'pur_1', checkout_url: 'https://checkout.example/x' }));
    const klix = createKlixClient({ brandId: 'brand', secretKey: 'sk', fetch });
    const res = await klix.createPurchase({
      bookingId: 'K7F3Q', email: 'a@b.lv', productName: 'Bērni 2026-12-15 16:00', priceEur: 25, seats: 2,
      dueUnix: 1796206500, siteUrl: 'https://keramika.test',
    });
    expect(res).toEqual({ id: 'pur_1', checkoutUrl: 'https://checkout.example/x' });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://portal.klix.app/api/v1/purchases/');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer sk');
    expect(JSON.parse(init.body)).toEqual({
      brand_id: 'brand', reference: 'K7F3Q', client: { email: 'a@b.lv' },
      purchase: { products: [{ name: 'Bērni 2026-12-15 16:00', price: 2500, quantity: 2 }], language: 'lv', due_strict: true },
      due: 1796206500,
      success_redirect: 'https://keramika.test/?booking=K7F3Q',
      failure_redirect: 'https://keramika.test/?booking=K7F3Q&result=failed',
      cancel_redirect: 'https://keramika.test/?booking=K7F3Q&result=cancelled',
      success_callback: 'https://keramika.test/api/klix/callback',
    });
  });

  test('throws on a non-2xx response', async () => {
    const fetch = vi.fn(async () => json(400, { error: 'bad' }));
    const klix = createKlixClient({ brandId: 'b', secretKey: 'sk', fetch });
    await expect(klix.createPurchase({ bookingId: 'X', email: 'a@b.lv', productName: 'n', priceEur: 1, seats: 1, dueUnix: 1, siteUrl: 'https://s' }))
      .rejects.toThrow(/400/);
  });
});

describe('refund', () => {
  test('200 -> ok, posts client_name', async () => {
    const fetch = vi.fn(async () => json(200, { id: 'pur_1' }));
    const klix = createKlixClient({ brandId: 'b', secretKey: 'sk', fetch });
    expect(await klix.refund('pur_1')).toEqual({ ok: true });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://portal.klix.app/api/v1/purchases/pur_1/refund/');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ client_name: 'Klients' });
  });

  test('truncates client_name to 70 chars', async () => {
    const fetch = vi.fn(async () => json(200, {}));
    const klix = createKlixClient({ brandId: 'b', secretKey: 'sk', fetch });
    await klix.refund('p', 'x'.repeat(100));
    expect(JSON.parse(fetch.mock.calls[0][1].body).client_name).toHaveLength(70);
  });

  test('400 -> ok:false with body', async () => {
    const fetch = vi.fn(async () => json(400, { code: 'purchase_refund_error' }));
    const klix = createKlixClient({ brandId: 'b', secretKey: 'sk', fetch });
    const res = await klix.refund('pur_1');
    expect(res.ok).toBe(false);
    expect(res.error).toEqual({ code: 'purchase_refund_error' });
  });
});

describe('verifyKlixSignature', () => {
  test('valid, tampered and garbage signatures', async () => {
    const { pair, pem } = await makeKeys();
    const body = '{"a":1}';
    const sig = await sign(pair, body);
    expect(await verifyKlixSignature(enc(body).buffer, sig, pem)).toBe(true);
    expect(await verifyKlixSignature(enc('{"a":2}').buffer, sig, pem)).toBe(false);
    expect(await verifyKlixSignature(enc(body).buffer, 'garbage', pem)).toBe(false);
    expect(await verifyKlixSignature(enc(body).buffer, sig, 'not a pem')).toBe(false);
  });
});

describe('client.verify', () => {
  test('fetches the public key once across two verifies', async () => {
    const { pair, pem } = await makeKeys();
    const fetch = vi.fn(async () => new Response(pem, { status: 200 }));
    const klix = createKlixClient({ brandId: 'b', secretKey: 'sk', fetch });
    const body = enc('{"a":1}').buffer;
    const sig = await sign(pair, '{"a":1}');
    expect(await klix.verify(body, sig)).toBe(true);
    expect(await klix.verify(body, sig)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe('https://portal.klix.app/api/v1/public_key/');
  });

  test('parses the JSON-encoded PEM Klix actually serves', async () => {
    const { pair, pem } = await makeKeys();
    const fetch = vi.fn(async () => json(200, pem));
    const klix = createKlixClient({ brandId: 'b', secretKey: 'sk', fetch });
    const sig = await sign(pair, '{"a":1}');
    expect(await klix.verify(enc('{"a":1}').buffer, sig)).toBe(true);
  });

  test('an invalid key body is not cached; the next verify refetches', async () => {
    const { pair, pem } = await makeKeys();
    let body = 'garbage';
    const fetch = vi.fn(async () => new Response(body, { status: 200 }));
    const klix = createKlixClient({ brandId: 'b', secretKey: 'sk', fetch });
    const sig = await sign(pair, '{"a":1}');
    expect(await klix.verify(enc('{"a":1}').buffer, sig)).toBe(false);
    body = JSON.stringify(pem);
    expect(await klix.verify(enc('{"a":1}').buffer, sig)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('falls back to webhookPublicKey', async () => {
    const callbackKeys = await makeKeys();
    const webhookKeys = await makeKeys();
    const fetch = vi.fn(async () => new Response(callbackKeys.pem, { status: 200 }));
    const klix = createKlixClient({ brandId: 'b', secretKey: 'sk', webhookPublicKey: webhookKeys.pem, fetch });
    const sig = await sign(webhookKeys.pair, '{"a":1}');
    expect(await klix.verify(enc('{"a":1}').buffer, sig)).toBe(true);
  });

  test('returns false when neither key matches or key fetch fails', async () => {
    const { pair } = await makeKeys();
    const fetch = vi.fn(async () => new Response('nope', { status: 500 }));
    const klix = createKlixClient({ brandId: 'b', secretKey: 'sk', fetch });
    expect(await klix.verify(enc('{"a":1}').buffer, await sign(pair, '{"a":1}'))).toBe(false);
  });
});

describe('createFakeKlix', () => {
  test('records purchases and refunds, supports one-shot failures', async () => {
    const f = createFakeKlix();
    const res = await f.createPurchase({ bookingId: 'B1', siteUrl: 'https://s' });
    expect(res).toEqual({ id: 'p-B1', checkoutUrl: 'https://s/api/dev/pay?booking=B1' });
    expect(f.purchases).toHaveLength(1);
    f.failNextCreate = true;
    await expect(f.createPurchase({ bookingId: 'B2', siteUrl: 'https://s' })).rejects.toThrow();
    expect(f.failNextCreate).toBe(false);
    expect(await f.refund('p-B1')).toEqual({ ok: true });
    f.failNextRefund = true;
    expect(await f.refund('p-B1')).toEqual({ ok: false, error: 'fake_refund_failure' });
    expect(f.refunds).toEqual(['p-B1']);
    f.signatureValid = false;
    expect(await f.verify(new ArrayBuffer(0), 'x')).toBe(false);
  });
});
