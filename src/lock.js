import { Mutex } from './mutex.js';
import { reserveSeats } from './booking.js';

// One Mutex per workshop. Tasks 8/9 add confirmPayment and cancel via the same `guarded` wrapper.
export function createInProcessLock(getDeps) {
  const mutexes = new Map();
  return (workshopId) => {
    if (!mutexes.has(workshopId)) mutexes.set(workshopId, new Mutex());
    const mutex = mutexes.get(workshopId);
    const guarded = (fn) => (arg) => mutex.run(() => fn(getDeps(), arg));
    return {
      reserve: guarded(reserveSeats),
    };
  };
}
