/** Splits an amount in cents in proportion to the weights. */
export function split(amount, weights) {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => Math.round((amount * weight) / total));
}

export function format(cents) {
  return `$${(cents / 100).toFixed(2)}`;
}
