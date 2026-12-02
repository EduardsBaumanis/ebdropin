import { CONFIG } from './config.js';
import { seatsTaken, refundDeadline } from './seats.js';
import { newCancelToken, sha256Hex } from './ids.js';
import { bookingConfirmation, latePaymentRefund } from './email/templates.js';

// Most important note first; a less important note never overwrites a more important one.
const NOTE_PRIORITY = ['refund_failed', 'late_payment_no_seats', 'email_error'];
const keepStronger = (current, next) =>
  NOTE_PRIORITY.indexOf(current) !== -1 && NOTE_PRIORITY.indexOf(current) < NOTE_PRIORITY.indexOf(next) ? current : next;

async function sendMail(deps, booking, message) {
  try {
    await deps.email.send({ to: booking.email, ...message });
    return true;
  } catch (err) {
    console.error('Email send failed', err);
    return false;
  }
}

// Runs under the per-workshop lock (see lock.js).
export async function confirmPayment(deps, { bookingId, purchaseId }) {
  const { repo, klix, config = CONFIG } = deps;
  const now = deps.now();

  const booking = await repo.findBooking((b) => b.bookingId === bookingId);
  if (!booking) return { result: 'not_found' };
  if (booking.klixPurchaseId && booking.klixPurchaseId !== purchaseId) {
    console.warn(`Klix callback purchase ${purchaseId} does not match booking ${bookingId}`);
    return { result: 'not_found' };
  }
  if (booking.status !== 'held' && booking.status !== 'expired') return { result: 'already' };

  const workshop = await repo.getWorkshop(booking.workshopId);
  const holdValid = booking.status === 'held' && new Date(booking.holdExpiresAt) > now;
  let hasSeats = holdValid;
  if (!hasSeats) {
    const bookings = await repo.listBookings();
    hasSeats = config.CAPACITY - seatsTaken(bookings, booking.workshopId, now, bookingId) >= Number(booking.seats);
  }

  if (hasSeats) {
    const token = newCancelToken();
    await repo.updateBooking(bookingId, { status: 'paid', paidAt: now.toISOString(), cancelTokenHash: await sha256Hex(token) });
    const sent = workshop && await sendMail(deps, booking, bookingConfirmation({
      booking, workshop, cancelUrl: `${deps.siteUrl}/atcelt?t=${token}`,
      refundDeadline: refundDeadline(workshop), business: deps.business, siteUrl: deps.siteUrl,
    }));
    if (!sent) await repo.updateBooking(bookingId, { note: 'email_error' });
    return { result: 'paid' };
  }

  let refunded = false;
  try {
    refunded = (await klix.refund(purchaseId, booking.firstName)).ok === true;
  } catch (err) {
    console.error('Klix refund failed', err);
  }
  let note = refunded ? 'late_payment_no_seats' : 'refund_failed';
  await repo.updateBooking(bookingId, { status: 'refund_pending', note });
  const sent = workshop && await sendMail(deps, booking, latePaymentRefund({
    booking, workshop, business: deps.business, siteUrl: deps.siteUrl,
  }));
  if (!sent) await repo.updateBooking(bookingId, { note: keepStronger(note, 'email_error') });
  return { result: 'late_refunded' };
}

// purchase.* events carry the purchase itself; payment.refunded carries a Payment whose
// related_to ({type:'purchase', id}) points at the purchase (Klix schema); purchase_id is a fallback.
export function purchaseIdFromEvent(payload) {
  if (typeof payload.event_type === 'string' && payload.event_type.startsWith('purchase.')) return payload.id;
  return payload.related_to?.id ?? payload.purchase_id ?? undefined;
}

export async function handleKlixEvent(deps, payload) {
  const { repo } = deps;
  switch (payload?.event_type) {
    case 'purchase.paid': {
      if (payload.status !== 'paid' || !payload.reference) return;
      const booking = await repo.findBooking((b) => b.bookingId === payload.reference);
      if (!booking) return;
      await deps.lock(booking.workshopId).confirmPayment({ bookingId: payload.reference, purchaseId: payload.id });
      return;
    }
    case 'payment.refunded': {
      const purchaseId = purchaseIdFromEvent(payload);
      if (!purchaseId) return;
      const booking = await repo.findBooking((b) => b.klixPurchaseId === purchaseId);
      if (booking && booking.status === 'refund_pending') await repo.updateBooking(booking.bookingId, { status: 'refunded' });
      return;
    }
    case 'purchase.refund_failure': {
      const purchaseId = purchaseIdFromEvent(payload);
      if (!purchaseId) return;
      const booking = await repo.findBooking((b) => b.klixPurchaseId === purchaseId);
      if (booking) await repo.updateBooking(booking.bookingId, { note: 'refund_failed' });
      return;
    }
    default:
  }
}
