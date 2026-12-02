import { CONFIG } from './config.js';
import { seatsTaken } from './seats.js';
import { newBookingId } from './ids.js';

const MIN = 60 * 1000;

export async function reserveSeats(deps, input) {
  const { repo, klix, config = CONFIG } = deps;
  const now = deps.now();

  const workshop = await repo.getWorkshop(input.workshopId);
  if (!workshop || workshop.hidden) return { ok: false, reason: 'not_found' };
  if (workshop.startsAt <= now) return { ok: false, reason: 'closed' };

  const bookings = await repo.listBookings();
  const taken = seatsTaken(bookings, workshop.id, now);
  const left = Math.max(0, config.CAPACITY - taken);
  if (left < input.seats) return { ok: false, reason: 'insufficient', seatsLeft: left };

  const bookingId = newBookingId(new Set(bookings.map((b) => b.bookingId)));
  const nowIso = now.toISOString();
  await repo.appendBooking({
    bookingId, workshopId: workshop.id, workshopLabel: workshop.label,
    firstName: input.firstName, seats: input.seats, email: input.email, phone: input.phone,
    amountEur: input.seats * workshop.priceEur, status: 'held',
    holdExpiresAt: new Date(now.getTime() + (config.HOLD_MINUTES + config.HOLD_GRACE_MINUTES) * MIN).toISOString(),
    klixPurchaseId: '', cancelTokenHash: '', createdAt: nowIso, paidAt: '', cancelledAt: '',
    consentAt: nowIso, note: '',
  });

  let purchase;
  try {
    purchase = await klix.createPurchase({
      bookingId, email: input.email,
      productName: `${workshop.group} ${workshop.date} ${workshop.start}`,
      priceEur: workshop.priceEur, seats: input.seats,
      dueUnix: Math.floor((now.getTime() + config.HOLD_MINUTES * MIN) / 1000),
      siteUrl: deps.siteUrl,
    });
  } catch (err) {
    console.error('Klix createPurchase failed', err);
    await repo.updateBooking(bookingId, { status: 'expired' });
    return { ok: false, reason: 'payment_unavailable' };
  }

  await repo.updateBooking(bookingId, { klixPurchaseId: purchase.id });
  return { ok: true, bookingId, checkoutUrl: purchase.checkoutUrl };
}
