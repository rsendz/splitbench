/** Reads a value from an export of the old shop, where everything is text. */
function readValue(text) {
  if (text === "") return null;
  if (text === "true" || text === "false") return text === "true";
  if (!Number.isNaN(Number(text))) return Number(text);
  return text;
}

/**
 * Turns an export into records. The first line has the column names, and values
 * are separated by tabs.
 */
export function readExport(text) {
  const [header, ...lines] = text.trim().split("\n");
  const names = header.split("\t");
  return lines.map((line) => {
    const values = line.split("\t");
    return Object.fromEntries(names.map((name, i) => [name, readValue(values[i] ?? "")]));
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
    orders.get(row.order).lines.push({ sku: row.sku, quantity: row.quantity, price: row.price });
  }
  return [...orders.values()];
}
