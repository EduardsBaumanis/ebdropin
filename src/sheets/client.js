export class SheetsError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'SheetsError';
    this.status = status;
  }
}

const RETRY_DELAYS_MS = [500, 1500];

export function createSheetsClient({ spreadsheetId, getToken, fetch: f = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/`;

  async function call(url, method, body) {
    const init = { method, headers: { Authorization: `Bearer ${await getToken()}` } };
    if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    let res = await f(url, init);
    for (const delay of RETRY_DELAYS_MS) {
      if (res.status !== 429 && res.status !== 503) break;
      await sleep(delay);
      res = await f(url, init);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new SheetsError(`Sheets API ${method} failed: ${res.status} ${text}`.trim(), res.status);
    }
    return res.json();
  }

  return {
    async getValues(range) {
      const json = await call(
        `${base}${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`,
        'GET');
      return json.values ?? [];
    },
    async appendRow(tab, values) {
      await call(`${base}${encodeURIComponent(`${tab}!A1`)}:append?valueInputOption=RAW&insertDataOption=OVERWRITE`,
        'POST', { values: [values] });
    },
    async updateRange(range, values) {
      await call(`${base}${encodeURIComponent(range)}?valueInputOption=RAW`, 'PUT', { values });
    },
  };
}
