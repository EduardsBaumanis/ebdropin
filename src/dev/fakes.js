// In-memory SheetsClient for tests and local dev. Row 1 of each tab is the header.
function colIndex(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

export function createFakeSheets(initial, { delayMs = 0 } = {}) {
  const tabs = structuredClone(initial);
  const wait = () => (delayMs ? new Promise((r) => setTimeout(r, delayMs)) : Promise.resolve());

  return {
    tabs,
    async getValues(range) {
      await wait();
      const tab = range.split('!')[0];
      if (!tabs[tab]) throw new Error(`Unknown tab ${tab}`);
      return structuredClone(tabs[tab]);
    },
    async appendRow(tab, values) {
      await wait();
      if (!tabs[tab]) throw new Error(`Unknown tab ${tab}`);
      tabs[tab].push(structuredClone(values));
    },
    async updateRange(range, values) {
      await wait();
      const m = /^(.+)!([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(range);
      if (!m) throw new Error(`Unsupported range ${range}`);
      const [, tab, c1, r1, , r2] = m;
      if (r2 && r2 !== r1) throw new Error('Fake supports single-row ranges only');
      if (!tabs[tab]) throw new Error(`Unknown tab ${tab}`);
      const rowIdx = Number(r1) - 1;
      while (tabs[tab].length <= rowIdx) tabs[tab].push([]);
      const row = tabs[tab][rowIdx];
      const start = colIndex(c1);
      values[0].forEach((v, i) => {
        while (row.length < start + i) row.push('');
        row[start + i] = v;
      });
    },
  };
}

export function createFakeKlix() {
  const fake = {
    purchases: [], refunds: [], failNextCreate: false, failNextRefund: false, signatureValid: true,
    async createPurchase(input) {
      if (fake.failNextCreate) { fake.failNextCreate = false; throw new Error('fake_create_failure'); }
      const id = 'p-' + input.bookingId;
      fake.purchases.push({ ...input, id });
      return { id, checkoutUrl: `${input.siteUrl}/api/dev/pay?booking=${input.bookingId}` };
    },
    async refund(purchaseId) {
      if (fake.failNextRefund) { fake.failNextRefund = false; return { ok: false, error: 'fake_refund_failure' }; }
      fake.refunds.push(purchaseId);
      return { ok: true };
    },
    async verify() { return fake.signatureValid; },
  };
  return fake;
}

export function createFakeEmail() {
  const fake = {
    sent: [], failNext: false,
    async send(msg) {
      if (fake.failNext) { fake.failNext = false; throw new Error('fake_email_failure'); }
      fake.sent.push(msg);
    },
  };
  return fake;
}
