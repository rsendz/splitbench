import { isWithin, monthRange } from "./dates.js";
import { total } from "./orders.js";

/** Sales of a month, in cents. */
export function salesReport(orders, year, month) {
  const range = monthRange(year, month);
  const sold = orders.filter((order) => isWithin(order.placedAt, range));
  return { orders: sold.length, revenue: sold.reduce((sum, order) => sum + total(order), 0) };
}
