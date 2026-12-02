import { DurableObject } from 'cloudflare:workers';
import { Mutex } from './mutex.js';
import { LOCK_OPERATIONS } from './lock.js';
import { makeDeps } from './deps.js';

// One instance per workshop (idFromName(workshopId)); the mutex serialises all money-path operations.
export class WorkshopLock extends DurableObject {
  mutex = new Mutex();

  reserve(input) { return this.#run('reserve', input); }
  confirmPayment(args) { return this.#run('confirmPayment', args); }
  cancel(tokenHash) { return this.#run('cancel', tokenHash); }
  refundEvent(args) { return this.#run('refundEvent', args); }

  #run(op, arg) {
    return this.mutex.run(() => LOCK_OPERATIONS[op](makeDeps(this.env), arg));
  }
}
