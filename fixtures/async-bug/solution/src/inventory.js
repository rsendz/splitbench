export class OutOfStockError extends Error {
  constructor(sku) {
    super(`${sku} is out of stock`);
    this.name = "OutOfStockError";
  }
}

/**
 * Tracks stock on top of an asynchronous store with `get(sku)` and
 * `set(sku, quantity)`.
 */
export class Inventory {
  #tails = new Map();

  constructor(store) {
    this.store = store;
  }

  /** Takes `quantity` units and resolves to what is left. */
  reserve(sku, quantity) {
    return this.#exclusive(sku, async () => {
      const available = await this.store.get(sku);
      if (available < quantity) throw new OutOfStockError(sku);
      const left = available - quantity;
      await this.store.set(sku, left);
      return left;
    });
  }

  /** Puts units back and resolves to the new total. */
  release(sku, quantity) {
    return this.#exclusive(sku, async () => {
      const available = await this.store.get(sku);
      await this.store.set(sku, available + quantity);
      return available + quantity;
    });
  }

  /** Runs updates of one product one at a time, whether or not the last one failed. */
  #exclusive(sku, update) {
    const result = (this.#tails.get(sku) ?? Promise.resolve()).then(update);
    const tail = result.catch(() => {}).then(() => {
      if (this.#tails.get(sku) === tail) this.#tails.delete(sku);
    });
    this.#tails.set(sku, tail);
    return result;
  }
}
