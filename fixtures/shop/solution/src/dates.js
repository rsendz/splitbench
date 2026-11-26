/** The first and the last moment of a month, in UTC. Months count from 1. */
export function monthRange(year, month) {
  return {
    from: new Date(Date.UTC(year, month - 1, 1)),
    to: new Date(Date.UTC(year, month, 1) - 1),
  };
}

export function isWithin(date, { from, to }) {
  return date >= from && date <= to;
}

export function formatDay(date) {
  return date.toISOString().slice(0, 10);
}
