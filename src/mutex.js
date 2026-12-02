export class Mutex {
  #tail = Promise.resolve();

  run(fn) {
    const result = this.#tail.then(() => fn());
    this.#tail = result.then(() => {}, () => {});
    return result;
  }
}
