import { CONFIG } from './config.js';

const isActive = (b, now) =>
  b.status === 'paid' || (b.status === 'held' && new Date(b.holdExpiresAt) > now);

export function seatsTaken(bookings, workshopId, now, excludeBookingId) {
  return bookings
    .filter((b) => b.workshopId === workshopId && (excludeBookingId === undefined || b.bookingId !== excludeBookingId) && isActive(b, now))
    .reduce((sum, b) => sum + Number(b.seats), 0);
}

export function seatsLeft(bookings, workshopId, now, capacity) {
  return Math.max(0, capacity - seatsTaken(bookings, workshopId, now));
}

export function publicNames(bookings, workshopId) {
  return bookings
    .filter((b) => b.workshopId === workshopId && b.status === 'paid')
    .sort((a, b) => new Date(a.paidAt) - new Date(b.paidAt))
    .map((b) => (Number(b.seats) > 1 ? `${b.firstName} +${Number(b.seats) - 1}` : b.firstName));
}

export function refundDeadline(workshop) {
  return new Date(workshop.startsAt.getTime() - CONFIG.REFUND_WINDOW_HOURS * 3600 * 1000);
}

export function isRefundEligible(workshop, now) {
  return now <= refundDeadline(workshop);
}
