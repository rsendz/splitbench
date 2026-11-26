import { formatDay, isWithin, monthRange } from "./dates.js";
import { format } from "./money.js";
import { total } from "./orders.js";

/** A customer's orders in a month. */
export function statement(orders, email, year, month) {
  const range = monthRange(year, month);
  const theirs = orders.filter((o) => o.customer.email === email && isWithin(o.placedAt, range));
  return [
    `${formatDay(range.from)} to ${formatDay(range.to)}`,
    ...theirs.map((o) => `${formatDay(o.placedAt)}  ${o.id}  ${format(total(o))}`),
  ].join("\n");
}
