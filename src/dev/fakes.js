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
