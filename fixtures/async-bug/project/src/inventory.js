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
  constructor(store) {
    this.store = store;
  }

  /** Takes `quantity` units and resolves to what is left. */
  async reserve(sku, quantity) {
    const available = await this.store.get(sku);
    if (available < quantity) throw new OutOfStockError(sku);
    const left = available - quantity;
    await this.store.set(sku, left);
    return left;
  }

  /** Puts units back and resolves to the new total. */
  async release(sku, quantity) {
    const available = await this.store.get(sku);
    await this.store.set(sku, available + quantity);
    return available + quantity;
  }
}
