/**
 * Turns an export into records. The first line has the column names, and values
 * are separated by tabs. Everything stays text: "0042" is a sku, not a number.
 */
export function readExport(text) {
  const [header, ...lines] = text.trim().split("\n");
  const names = header.split("\t");
  return lines.map((line) => {
    const values = line.split("\t");
    return Object.fromEntries(names.map((name, i) => [name, values[i] || null]));
  });
}

/**
 * Columns: order, email, name, zip, placed, sku, quantity, price (in cents).
 * An order has one line for each product.
 */
export function importOrders(text) {
  const orders = new Map();
  for (const row of readExport(text)) {
    if (!orders.has(row.order)) {
      orders.set(row.order, {
        id: row.order,
        customer: { email: row.email, name: row.name, zip: row.zip },
        placedAt: new Date(row.placed),
        discount: 0,
        lines: [],
      });
    }
    orders.get(row.order).lines.push({ sku: row.sku, quantity: Number(row.quantity), price: Number(row.price) });
  }
  return [...orders.values()];
}
