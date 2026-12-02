import { formatDayHeading, formatPrice, formatSeatsLeft } from './format.js';
import { buildWeeks } from './grid.js';

const WEEKDAY_HEADERS = ['P', 'O', 'T', 'C', 'Pk', 'S', 'Sv'];
const EMPTY_TEXT = 'Tuvāko 30 dienu laikā nodarbību nav.';

function el(tag, { cls, text, attrs } = {}, children = []) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  for (const [k, v] of Object.entries(attrs ?? {})) node.setAttribute(k, v);
  for (const c of children) node.append(c);
  return node;
}

const withColor = (node, color) => {
  node.style.setProperty('--group-color', color);
  return node;
};

export function renderLegend(container, calendar) {
  container.replaceChildren(...calendar.groups.map((g) => el('li', { cls: 'legend-item' }, [
    withColor(el('span', { cls: 'swatch', attrs: { 'aria-hidden': 'true' } }), g.color),
    el('span', { text: `${g.name} (${g.ages} g.)` }),
  ])));
}

function workshopsByDate(calendar) {
  const map = new Map();
  for (const w of calendar.workshops) {
    if (!map.has(w.date)) map.set(w.date, []);
    map.get(w.date).push(w);
  }
  return map;
}

function desktopBlock(w, onBook) {
  const seats = w.seatsLeft <= 0 ? formatSeatsLeft(0) : `${w.seatsLeft} brīvas`;
  const btn = el('button', {
    cls: 'ws-block',
    text: `${w.start} ${w.group} · ${seats}`,
    attrs: { type: 'button', 'aria-label': `${formatDayHeading(w.date)}, ${w.start} ${w.group}, ${formatSeatsLeft(w.seatsLeft)}` },
  });
  withColor(btn, w.color);
  btn.disabled = w.seatsLeft <= 0;
  btn.addEventListener('click', () => onBook(w));
  return btn;
}

export function renderDesktop(container, calendar, onBook) {
  const byDate = workshopsByDate(calendar);
  const grid = el('div', { cls: 'grid', attrs: { role: 'grid' } });
  const head = el('div', { cls: 'grid-row grid-head', attrs: { role: 'row' } },
    WEEKDAY_HEADERS.map((h) => el('div', { cls: 'grid-cell', text: h, attrs: { role: 'columnheader' } })));
  grid.append(head);
  for (const week of buildWeeks(calendar.from, calendar.to)) {
    const row = el('div', { cls: 'grid-row', attrs: { role: 'row' } });
    for (const date of week) {
      const cell = el('div', { cls: 'grid-cell', attrs: { role: 'gridcell' } });
      if (date) {
        const [, m, d] = date.split('-').map(Number);
        const showMonth = d === 1 || date === calendar.from;
        cell.append(el('div', { cls: 'day-num', text: showMonth ? `${d}.${String(m).padStart(2, '0')}.` : String(d) }));
        for (const w of byDate.get(date) ?? []) cell.append(desktopBlock(w, onBook));
      } else {
        cell.classList.add('grid-empty');
      }
      row.append(cell);
    }
    grid.append(row);
  }
  container.replaceChildren(grid);
}

function mobileItem(w, onBook) {
  const full = w.seatsLeft <= 0;
  const btn = el('button', { cls: 'book-btn', text: full ? 'Pilns' : 'Pieteikties', attrs: { type: 'button' } });
  btn.disabled = full;
  btn.addEventListener('click', () => onBook(w));
  const chip = withColor(el('span', { cls: 'chip', text: w.group }), w.color);
  const meta = [formatPrice(w.priceEur), formatSeatsLeft(w.seatsLeft)];
  const item = el('li', { cls: 'ws-item' }, [
    el('div', { cls: 'ws-main' }, [
      el('div', { cls: 'ws-time', text: `${w.start}–${w.end}` }),
      chip,
      el('div', { cls: 'ws-meta', text: meta.join(' · ') }),
      ...(w.names.length ? [el('div', { cls: 'ws-names', text: w.names.join(', ') })] : []),
    ]),
    btn,
  ]);
  return withColor(item, w.color);
}

export function renderMobile(container, calendar, onBook) {
  const byDate = workshopsByDate(calendar);
  const nodes = [];
  for (const [date, list] of byDate) {
    nodes.push(el('section', { cls: 'day' }, [
      el('h3', { cls: 'day-heading', text: formatDayHeading(date) }),
      el('ul', { cls: 'ws-list' }, list.map((w) => mobileItem(w, onBook))),
    ]));
  }
  container.replaceChildren(...nodes);
}

export function renderCalendar({ legend, desktop, mobile, empty }, calendar, onBook) {
  renderLegend(legend, calendar);
  empty.textContent = EMPTY_TEXT;
  empty.hidden = calendar.workshops.length > 0;
  desktop.hidden = mobile.hidden = !empty.hidden;
  if (!empty.hidden) {
    desktop.replaceChildren();
    mobile.replaceChildren();
    return;
  }
  renderDesktop(desktop, calendar, onBook);
  renderMobile(mobile, calendar, onBook);
}
