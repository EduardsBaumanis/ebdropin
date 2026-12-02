import { formatDateLv, formatPrice, formatSeats } from '../../public/js/format.js';
import { rigaDateOf, rigaTimeOf } from '../time.js';

const esc = (v) => String(v).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function footerLines(business, siteUrl) {
  return [business.name, `Reģ. Nr. ${business.regNo}`, business.address, business.email, business.phone,
    business.vat, `${siteUrl}/noteikumi`];
}

// paragraphs: array of strings (text) or { text, html } when html needs markup (links).
function render(subject, paragraphs, business, siteUrl) {
  const foot = footerLines(business, siteUrl);
  const text = [...paragraphs.map((p) => (typeof p === 'string' ? p : p.text)), '--', ...foot].join('\n\n')
    .replace('\n\n--\n\n', '\n\n--\n');
  const p = (s) => `<p style="margin:0 0 12px;line-height:1.5">${s}</p>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#222;max-width:560px">`
    + paragraphs.map((x) => p(typeof x === 'string' ? esc(x) : x.html)).join('')
    + `<hr style="border:0;border-top:1px solid #ddd;margin:20px 0">`
    + `<p style="margin:0;font-size:12px;color:#666;line-height:1.5">${foot.map(esc).join('<br>')}</p></div>`;
  return { subject, html, text };
}

const when = (w) => `${formatDateLv(w.date)} ${w.start}`;

export function bookingConfirmation({ booking, workshop, cancelUrl, refundDeadline, business, siteUrl }) {
  const deadline = `${formatDateLv(rigaDateOf(refundDeadline))} ${rigaTimeOf(refundDeadline)}`;
  const details = [
    `Grupa: ${workshop.group}`,
    `Datums: ${formatDateLv(workshop.date)} ${workshop.start}–${workshop.end}`,
    `Vietas: ${formatSeats(booking.seats)}`,
    `Samaksāts: ${formatPrice(booking.amountEur)}`,
    `Pieteikuma Nr.: ${booking.bookingId}`,
    `Dalībnieks: ${booking.firstName}`,
  ];
  return render(`Pieteikums apstiprināts: ${workshop.group}, ${when(workshop)}`, [
    'Sveiki!',
    'Paldies, Jūsu pieteikums ir apmaksāts un apstiprināts.',
    { text: details.join('\n'), html: details.map(esc).join('<br>') },
    `Bezmaksas atcelšana līdz ${deadline}`,
    { text: `Atcelt pieteikumu: ${cancelUrl}`, html: `Atcelt pieteikumu: <a href="${esc(cancelUrl)}">${esc(cancelUrl)}</a>` },
  ], business, siteUrl);
}

export function cancellationConfirmation({ booking, workshop, refunded, business, siteUrl }) {
  return render(`Pieteikums atcelts: ${workshop.group}, ${when(workshop)}`, [
    'Sveiki!',
    `Jūsu pieteikums (Nr. ${booking.bookingId}) nodarbībai ${workshop.group}, ${when(workshop)} ir atcelts.`,
    refunded
      ? `Atmaksa ${formatPrice(booking.amountEur)} tiks veikta dažu darba dienu laikā.`
      : 'Atmaksa netiek veikta, jo līdz nodarbībai bija palikušas mazāk nekā 48 stundas.',
  ], business, siteUrl);
}

export function latePaymentRefund({ booking, workshop, business, siteUrl }) {
  return render('Atvainojamies — vietas vairs nav pieejamas', [
    'Sveiki!',
    `Diemžēl Jūsu maksājums par nodarbību ${workshop.group}, ${when(workshop)} (pieteikums Nr. ${booking.bookingId}) tika saņemts pēc tam, kad vietas jau bija aizņemtas, tāpēc pieteikumu apstiprināt nevarējām.`,
    `Atmaksa ${formatPrice(booking.amountEur)} tiks veikta dažu darba dienu laikā.`,
    'Atvainojamies par sagādātajām neērtībām.',
  ], business, siteUrl);
}
