/** What to put in the box, heaviest first, with the parts of each product. */
export function packingList(catalog, order) {
  return order.lines
    .map(({ sku, quantity }) => {
      const product = catalog.find(sku);
      const parts = product.parts ?? [];
      if (product.fragile) parts.push("bubble wrap");
      return { sku, quantity, weight: product.weight * quantity, parts };
    })
    .sort((a, b) => b.weight - a.weight);
}

export function addressLabel({ customer }) {
  return `${customer.name}\n${customer.zip}`;
}
