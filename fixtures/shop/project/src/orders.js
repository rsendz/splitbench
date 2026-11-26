import { split } from "./money.js";

export const lineAmount = ({ price, quantity }) => price * quantity;

export const subtotal = (order) => order.lines.reduce((sum, line) => sum + lineAmount(line), 0);

export const total = (order) => subtotal(order) - order.discount;

/** The lines with the part of the order's discount that goes to each. */
export function discountedLines(order) {
  const discounts = split(order.discount, order.lines.map(lineAmount));
  return order.lines.map((line, i) => ({
    ...line,
    discount: discounts[i],
    amount: lineAmount(line) - discounts[i],
  }));
}
