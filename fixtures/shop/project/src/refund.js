import { discountedLines } from "./orders.js";

/** What to pay back, in cents, when a customer returns all of these products. */
export function refund(catalog, order, skus) {
  return discountedLines(order)
    .filter((line) => skus.includes(line.sku))
    .reduce((sum, line) => {
      const product = catalog.find(line.sku);
      return sum + line.amount - (product.restockingFee ?? 0) * line.quantity;
    }, 0);
}
