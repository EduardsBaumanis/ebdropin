import { isRefundEligible, refundDeadline } from './seats.js';
import { sha256Hex } from './ids.js';
import { cancellationConfirmation } from './email/templates.js';

const ALREADY = ['cancelled', 'refund_pending', 'refunded'];
const isBlank = (s) => typeof s !== 'string' || s.trim() === '';

const findByHash = (repo, tokenHash) =>
  isBlank(tokenHash) ? null : repo.findBooking((b) => b.cancelTokenHash !== '' && b.cancelTokenHash === tokenHash);

// Read-only. Takes the raw token; never exposes email, phone, token or hash.
export async function getCancelInfo(deps, token) {
  if (isBlank(token)) return { ok: false };
  const booking = await findByHash(deps.repo, await sha256Hex(token));
  if (!booking) return { ok: false };
  const workshop = await deps.repo.getWorkshop(booking.workshopId);
  if (!workshop) return { ok: false };
  const now = deps.now();
  const started = workshop.startsAt <= now;
  return {
    ok: true,
    info: {
      bookingId: booking.bookingId, group: workshop.group, date: workshop.date, start: workshop.start,
      end: workshop.end, seats: booking.seats, amountEur: booking.amountEur, status: booking.status,
      refundEligible: !started && isRefundEligible(workshop, now),
      refundDeadline: refundDeadline(workshop).toISOString(),
      canCancel: booking.status === 'paid' && !started,
    },
  };
}

async function sendCancelMail(deps, booking, workshop, refunded) {
  try {
    await deps.email.send({ to: booking.email, ...cancellationConfirmation({
      booking, workshop, refunded, business: deps.business, siteUrl: deps.siteUrl }) });
    return true;
  } catch (err) {
    console.error('Email send failed', err);
    return false;
  }
}

// Runs under the per-workshop lock (see lock.js); re-reads the booking so concurrent cancels see each other.
export async function cancelBooking(deps, tokenHash) {
  const { repo, klix } = deps;
  const booking = await findByHash(repo, tokenHash);
  if (!booking) return { result: 'not_found' };
  if (ALREADY.includes(booking.status)) return { result: 'already_cancelled' };
  if (booking.status !== 'paid') return { result: 'not_paid' };
  const workshop = await repo.getWorkshop(booking.workshopId);
  if (!workshop) return { result: 'not_found' };
  const now = deps.now();
  if (workshop.startsAt <= now) return { result: 'too_late' };

  const refunded = isRefundEligible(workshop, now);
  let note = booking.note;
  if (refunded) {
    // Pessimistic first: the row is truthful even if the refund call crashes mid-flight.
    note = 'refund_failed';
    await repo.updateBooking(booking.bookingId, { status: 'refund_pending', cancelledAt: now.toISOString(), note });
    if (booking.klixPurchaseId) {
      try {
        if ((await klix.refund(booking.klixPurchaseId, booking.firstName)).ok === true) {
          note = '';
          await repo.updateBooking(booking.bookingId, { note });
        }
      } catch (err) {
        console.error('Klix refund failed', err);
      }
    }
  } else {
    await repo.updateBooking(booking.bookingId, { status: 'cancelled', cancelledAt: now.toISOString() });
  }

  if (!(await sendCancelMail(deps, booking, workshop, refunded)) && note !== 'refund_failed') {
    await repo.updateBooking(booking.bookingId, { note: 'email_error' });
  }
  return { result: refunded ? 'refund_pending' : 'cancelled' };
}
