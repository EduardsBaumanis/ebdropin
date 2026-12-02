import { seatsLeft, publicNames } from './seats.js';
import { rigaDateOf, addDays } from './time.js';

export function buildCalendar({ workshops, groups, bookings, now, config }) {
  const from = rigaDateOf(now);
  const to = addDays(from, config.DAYS_AHEAD - 1);
  const byName = new Map(groups.map((g) => [g.name, g]));
  const list = workshops
    .filter((w) => !w.hidden && w.date >= from && w.date <= to && w.startsAt > now && byName.has(w.group))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))
    .map((w) => ({
      id: w.id, date: w.date, start: w.start, end: w.end, group: w.group,
      color: byName.get(w.group).color, priceEur: w.priceEur,
      seatsLeft: seatsLeft(bookings, w.id, now, config.CAPACITY),
      names: publicNames(bookings, w.id),
    }));
  return {
    from, to,
    groups: groups.map(({ name, ages, color }) => ({ name, ages, color })),
    workshops: list,
  };
}
