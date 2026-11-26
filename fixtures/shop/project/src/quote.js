const WHOLESALE_PERCENT = 80;

/** What a customer would pay for some products. Prices are in cents. */
export function quote(catalog, customer, items) {
  const lines = items.map(({ sku, quantity }) => {
    const product = catalog.find(sku);
    if (customer.wholesale) product.price = Math.round((product.price * WHOLESALE_PERCENT) / 100);
    return { sku, name: product.name, quantity, amount: product.price * quantity };
  });
  return { lines, total: lines.reduce((sum, line) => sum + line.amount, 0) };
}
