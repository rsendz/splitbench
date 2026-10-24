/** Prices are in cents. */
export function createCart() {
  return { items: [], discount: null };
}

export function addItem(cart, item) {
  const existing = cart.items.find((other) => other.sku === item.sku);
  if (existing) {
    existing.quantity += item.quantity;
  } else {
    cart.items.push({ ...item });
  }
  return cart;
}

export function removeItem(cart, sku) {
  cart.items = cart.items.filter((item) => item.sku !== sku);
  return cart;
}

/** A discount is { kind: "percent", value } or { kind: "fixed", cents }. */
export function applyDiscount(cart, discount) {
  cart.discount = discount;
  return cart;
}

export function subtotal(cart) {
  return cart.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

export function total(cart) {
  const amount = subtotal(cart);
  if (!cart.discount) return amount;
  if (cart.discount.kind === "percent") {
    return Math.round(amount * (1 - cart.discount.value / 100));
  }
  return Math.max(0, amount - cart.discount.cents);
}

/** The most expensive line, or undefined for an empty cart. */
export function priciest(cart) {
  return [...cart.items].sort((a, b) => b.price * b.quantity - a.price * a.quantity)[0];
}
