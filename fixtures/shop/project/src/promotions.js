import { monthRange } from "./dates.js";

/** A promotion runs for a whole month. Returns the milliseconds it has left, or 0. */
export function timeLeft({ year, month }, now) {
  const { from, to } = monthRange(year, month);
  return now < from ? 0 : Math.max(0, to - now);
}
