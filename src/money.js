// Shared money-path helpers for payment.js and cancel.js.

// Most important note first; a less important note never overwrites a more important one.
const NOTE_PRIORITY = ['refund_failed', 'late_payment_no_seats', 'email_error'];
export const keepStronger = (current, next) =>
  NOTE_PRIORITY.indexOf(current) !== -1 && NOTE_PRIORITY.indexOf(current) < NOTE_PRIORITY.indexOf(next) ? current : next;

export async function sendMail(deps, booking, message) {
  try {
    await deps.email.send({ to: booking.email, ...message });
    return true;
  } catch (err) {
    console.error('Email send failed', err);
    return false;
  }
}

// True only when Klix confirms the refund. Empty purchase id, {ok:false} and throws all return false.
export async function attemptRefund(deps, booking) {
  if (!booking.klixPurchaseId) return false;
  try {
    const res = await deps.klix.refund(booking.klixPurchaseId, booking.firstName);
    if (res?.ok === true) return true;
    console.error('Klix refund failed', res?.error ?? res);
  } catch (err) {
    console.error('Klix refund failed', err);
  }
  return false;
}
