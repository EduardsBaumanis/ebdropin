import { Mutex } from './mutex.js';
import { reserveSeats } from './booking.js';
import { confirmPayment, applyRefundEvent } from './payment.js';
import { cancelBooking } from './cancel.js';

// The single method -> core-function table, shared by the in-process lock and the Durable Object.
export const LOCK_OPERATIONS = {
  reserve: reserveSeats,
  confirmPayment,
  cancel: cancelBooking,
  refundEvent: applyRefundEvent,
};

// One Mutex per workshop.
export function createInProcessLock(getDeps) {
  const mutexes = new Map();
  return (workshopId) => {
    if (!mutexes.has(workshopId)) mutexes.set(workshopId, new Mutex());
    const mutex = mutexes.get(workshopId);
    return Object.fromEntries(Object.entries(LOCK_OPERATIONS)
      .map(([name, fn]) => [name, (arg) => mutex.run(() => fn(getDeps(), arg))]));
  };
}
