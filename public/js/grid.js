// Calendar grid layout. Pure date arithmetic on YYYY-MM-DD strings (UTC), no time zones involved.
const DAY_MS = 86400000;

const toMs = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const toDate = (ms) => new Date(ms).toISOString().slice(0, 10);
const mondayIndex = (ms) => (new Date(ms).getUTCDay() + 6) % 7;

export function buildWeeks(from, to) {
  const start = toMs(from);
  const end = toMs(to);
  const weeks = [];
  for (let ms = start - mondayIndex(start) * DAY_MS; ms <= end; ms += 7 * DAY_MS) {
    const week = [];
    for (let i = 0; i < 7; i++) {
      const day = ms + i * DAY_MS;
      week.push(day >= start && day <= end ? toDate(day) : null);
    }
    weeks.push(week);
  }
  return weeks;
}
