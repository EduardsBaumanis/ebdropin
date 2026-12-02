import { Mutex } from './mutex.js';
import { reserveSeats } from './booking.js';
import { confirmPayment, applyRefundEvent } from './payment.js';
import { cancelBooking } from './cancel.js';

// One Mutex per workshop.
export function createInProcessLock(getDeps) {
  const mutexes = new Map();
  return (workshopId) => {
    if (!mutexes.has(workshopId)) mutexes.set(workshopId, new Mutex());
    const mutex = mutexes.get(workshopId);
    const guarded = (fn) => (arg) => mutex.run(() => fn(getDeps(), arg));
    return {
      reserve: guarded(reserveSeats),
      confirmPayment: guarded(confirmPayment),
      refundEvent: guarded(applyRefundEvent),
      cancel: guarded(cancelBooking),
    };
  };
}
