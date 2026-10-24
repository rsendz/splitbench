import { OutOfStockError } from "./inventory.js";

/**
 * Reserves stock for every order and resolves to one `{ id, status }` per
 * order, in the order given. Status is "confirmed" or "rejected".
 */
export async function processOrders(inventory, orders) {
  const results = [];
  orders.forEach(async (order) => {
    try {
      await inventory.reserve(order.sku, order.quantity);
      results.push({ id: order.id, status: "confirmed" });
    } catch (error) {
      if (!(error instanceof OutOfStockError)) throw error;
      results.push({ id: order.id, status: "rejected" });
    }
  });
  return results;
}
