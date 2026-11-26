/** Splits an amount in cents in proportion to the weights. The parts add up to the amount. */
export function split(amount, weights) {
  let weightLeft = weights.reduce((sum, weight) => sum + weight, 0);
  let amountLeft = amount;
  return weights.map((weight) => {
    const part = weightLeft === 0 ? 0 : Math.round((amountLeft * weight) / weightLeft);
    weightLeft -= weight;
    amountLeft -= part;
    return part;
  });
}

export function format(cents) {
  return `$${(cents / 100).toFixed(2)}`;
}
