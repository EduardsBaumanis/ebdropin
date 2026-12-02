import { createSheetsClient, SheetsError } from '../src/sheets/client.js';

function make(respond) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, init });
    return respond ? respond(url, init) : new Response(JSON.stringify({}), { status: 200 });
  };
  const client = createSheetsClient({ spreadsheetId: 'SID', getToken: async () => 'tok', fetch });
  return { client, calls };
}
const BASE = 'https://sheets.googleapis.com/v4/spreadsheets/SID/values/';

test('getValues issues an authorised GET and returns values', async () => {
  const { client, calls } = make(() => new Response(JSON.stringify({ values: [['a', 1]] }), { status: 200 }));
  expect(await client.getValues('Workshops!A1:G')).toEqual([['a', 1]]);
  expect(calls[0].url).toBe(`${BASE}Workshops!A1%3AG?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
  expect(calls[0].init.headers.Authorization).toBe('Bearer tok');
  expect(calls[0].init.method ?? 'GET').toBe('GET');
});

test('getValues returns [] when the range is empty', async () => {
  const { client } = make();
  expect(await client.getValues('Groups!A1:C')).toEqual([]);
});

test('appendRow POSTs a single row', async () => {
  const { client, calls } = make();
  await client.appendRow('Bookings', ['K1', 2]);
  expect(calls[0].url).toBe(`${BASE}Bookings!A1:append?valueInputOption=RAW&insertDataOption=OVERWRITE`);
  expect(calls[0].init.method).toBe('POST');
  expect(JSON.parse(calls[0].init.body)).toEqual({ values: [['K1', 2]] });
  expect(calls[0].init.headers.Authorization).toBe('Bearer tok');
});

test('updateRange PUTs values', async () => {
  const { client, calls } = make();
  await client.updateRange('Bookings!A5:Q5', [['x', 'y']]);
  expect(calls[0].url).toBe(`${BASE}Bookings!A5%3AQ5?valueInputOption=RAW`);
  expect(calls[0].init.method).toBe('PUT');
  expect(JSON.parse(calls[0].init.body)).toEqual({ values: [['x', 'y']] });
});

test('non-2xx responses reject with SheetsError carrying status', async () => {
  const { client } = make(() => new Response('boom', { status: 500 }));
  const err = await client.getValues('Workshops!A1:G').catch((e) => e);
  expect(err).toBeInstanceOf(SheetsError);
  expect(err.status).toBe(500);
});

test('retries 429 then succeeds', async () => {
  let n = 0;
  const delays = [];
  const f = async () => (++n < 3 ? new Response('quota', { status: 429 }) : new Response(JSON.stringify({ values: [['ok']] }), { status: 200 }));
  const client = createSheetsClient({ spreadsheetId: 'SID', getToken: async () => 'tok', fetch: f, sleep: async (ms) => { delays.push(ms); } });
  expect(await client.getValues('A1:B')).toEqual([['ok']]);
  expect(n).toBe(3);
  expect(delays).toEqual([500, 1500]);
});

test('gives up after two retries with SheetsError', async () => {
  let n = 0;
  const f = async () => { n++; return new Response('busy', { status: 503 }); };
  const client = createSheetsClient({ spreadsheetId: 'SID', getToken: async () => 'tok', fetch: f, sleep: async () => {} });
  const err = await client.getValues('A1:B').catch((e) => e);
  expect(err).toBeInstanceOf(SheetsError);
  expect(err.status).toBe(503);
  expect(n).toBe(3);
});

test('does not retry other errors', async () => {
  let n = 0;
  const f = async () => { n++; return new Response('x', { status: 400 }); };
  const client = createSheetsClient({ spreadsheetId: 'SID', getToken: async () => 'tok', fetch: f, sleep: async () => {} });
  await expect(client.getValues('A1:B')).rejects.toBeInstanceOf(SheetsError);
  expect(n).toBe(1);
});
