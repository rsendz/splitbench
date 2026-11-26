import { format } from "./money.js";
import { discountedLines, total } from "./orders.js";

export function invoice(order) {
  const lines = discountedLines(order).map(
    ({ sku, quantity, amount }) => `${quantity} x ${sku}  ${format(amount)}`,
  );
  return [`Order ${order.id}`, ...lines, `Total  ${format(total(order))}`].join("\n");
}
