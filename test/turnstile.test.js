import { verifyTurnstile } from '../src/turnstile.js';

const mk = (impl) => vi.fn(impl);

test('posts form data and returns success flag', async () => {
  const fetch = mk(async () => new Response(JSON.stringify({ success: true })));
  expect(await verifyTurnstile({ token: 't', ip: '1.2.3.4', secret: 's', fetch })).toBe(true);
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
  expect(init.method).toBe('POST');
  expect(init.body.get('secret')).toBe('s');
  expect(init.body.get('response')).toBe('t');
  expect(init.body.get('remoteip')).toBe('1.2.3.4');
});

test('false on unsuccessful response or network error', async () => {
  const no = mk(async () => new Response(JSON.stringify({ success: false })));
  expect(await verifyTurnstile({ token: 't', secret: 's', fetch: no })).toBe(false);
  const boom = mk(async () => { throw new Error('net'); });
  expect(await verifyTurnstile({ token: 't', secret: 's', fetch: boom })).toBe(false);
});
