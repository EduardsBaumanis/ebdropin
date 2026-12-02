import { CONFIG } from './config.js';
import { seatsTaken, refundDeadline } from './seats.js';
import { newCancelToken, sha256Hex } from './ids.js';
import { bookingConfirmation, latePaymentRefund } from './email/templates.js';
import { keepStronger, sendMail, attemptRefund } from './money.js';

// Runs under the per-workshop lock (see lock.js).
export async function confirmPayment(deps, { bookingId, purchaseId }) {
  const { repo, config = CONFIG } = deps;
  const now = deps.now();

  const booking = await repo.findBooking((b) => b.bookingId === bookingId);
  if (!booking) return { result: 'not_found' };
  if (booking.klixPurchaseId && booking.klixPurchaseId !== purchaseId) {
    console.warn(`Klix callback purchase ${purchaseId} does not match booking ${bookingId}`);
    return { result: 'not_found' };
  }
  if (booking.status !== 'held' && booking.status !== 'expired') return { result: 'already' };

  const idPatch = booking.klixPurchaseId ? {} : { klixPurchaseId: purchaseId };
  const workshop = await repo.getWorkshop(booking.workshopId);
  const holdValid = booking.status === 'held' && new Date(booking.holdExpiresAt) > now;
  let hasSeats = holdValid;
  if (!hasSeats) {
    const bookings = await repo.listBookings();
    hasSeats = config.CAPACITY - seatsTaken(bookings, booking.workshopId, now, bookingId) >= Number(booking.seats);
  }

  if (hasSeats) {
    const token = newCancelToken();
    await repo.updateBooking(bookingId, { ...idPatch, status: 'paid', paidAt: now.toISOString(), cancelTokenHash: await sha256Hex(token) });
    const sent = workshop && await sendMail(deps, booking, bookingConfirmation({
      booking, workshop, cancelUrl: `${deps.siteUrl}/atcelt?t=${token}`,
      refundDeadline: refundDeadline(workshop), business: deps.business, siteUrl: deps.siteUrl,
    }));
    if (!sent) await repo.updateBooking(bookingId, { note: 'email_error' });
    return { result: 'paid' };
  }

  // Pessimistic first: refund_pending + refund_failed is persisted before the refund is attempted,
  // so any outcome (including a crash mid-call) leaves a truthful, recoverable row.
  await repo.updateBooking(bookingId, { ...idPatch, status: 'refund_pending', note: 'refund_failed' });
  let note = 'refund_failed';
  if (await attemptRefund(deps, { ...booking, klixPurchaseId: purchaseId })) {
    note = 'late_payment_no_seats';
    await repo.updateBooking(bookingId, { note });
  }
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

// Runs under the per-workshop lock (see lock.js).
export async function applyRefundEvent(deps, { type, purchaseId }) {
  const booking = await deps.repo.findBooking((b) => b.klixPurchaseId === purchaseId);
  if (!booking) return;
  if (type === 'payment.refunded' && booking.status === 'refund_pending') {
    await deps.repo.updateBooking(booking.bookingId, {
      status: 'refunded', ...(booking.note === 'refund_failed' ? { note: '' } : {}) });
  } else if (type === 'purchase.refund_failure') {
    await deps.repo.updateBooking(booking.bookingId, { note: 'refund_failed' });
  }
}

export async function handleKlixEvent(deps, payload) {
  const { repo } = deps;
  switch (payload?.event_type) {
    case 'purchase.paid': {
      if (payload.status !== 'paid' || !payload.reference) return;
      const booking = await repo.findBooking((b) => b.bookingId === payload.reference);
      if (!booking) {
        console.warn(`Klix purchase.paid for unknown reference ${payload.reference} (purchase ${payload.id})`);
        return;
      }
      await deps.lock(booking.workshopId).confirmPayment({ bookingId: payload.reference, purchaseId: payload.id });
      return;
    }
    case 'payment.refunded':
    case 'purchase.refund_failure': {
      const purchaseId = purchaseIdFromEvent(payload);
      if (!purchaseId) return;
      const booking = await repo.findBooking((b) => b.klixPurchaseId === purchaseId);
      if (!booking) { console.warn(`Klix ${payload.event_type} for unknown purchase ${purchaseId}`); return; }
      await deps.lock(booking.workshopId).refundEvent({ type: payload.event_type, purchaseId });
      return;
    }
    default:
  }
}
