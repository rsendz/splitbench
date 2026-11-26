import { createCache } from "./cache.js";

/** `fetchProduct` is slow, and returns undefined for a product that does not exist. */
export function createCatalog(fetchProduct) {
  const cache = createCache(fetchProduct);
  return {
    find: (sku) => cache.get(sku),
    refresh: () => cache.clear(),
  };
}
