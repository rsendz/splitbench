import { setTimeout as sleep } from "node:timers/promises";

/** Stands in for a database: every call takes a moment. */
export function memoryStore(stock, delayMs = 2) {
  const quantities = new Map(Object.entries(stock));
  return {
    async get(sku) {
      await sleep(delayMs);
      return quantities.get(sku) ?? 0;
    },
    async set(sku, quantity) {
      await sleep(delayMs);
      quantities.set(sku, quantity);
    },
  };
}
