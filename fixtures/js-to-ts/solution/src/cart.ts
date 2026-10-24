/** Prices are in cents. */
export interface CartItem {
  sku: string;
  price: number;
  quantity: number;
}

export type Discount = { kind: "percent"; value: number } | { kind: "fixed"; cents: number };

export interface Cart {
  items: CartItem[];
  discount: Discount | null;
}

export function createCart(): Cart {
  return { items: [], discount: null };
}

export function addItem(cart: Cart, item: CartItem): Cart {
  const existing = cart.items.find((other) => other.sku === item.sku);
  if (existing) {
    existing.quantity += item.quantity;
  } else {
    cart.items.push({ ...item });
  }
  return cart;
}

export function removeItem(cart: Cart, sku: string): Cart {
  cart.items = cart.items.filter((item) => item.sku !== sku);
  return cart;
}

export function applyDiscount(cart: Cart, discount: Discount): Cart {
  cart.discount = discount;
  return cart;
}

export function subtotal(cart: Cart): number {
  return cart.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

export function total(cart: Cart): number {
  const amount = subtotal(cart);
  if (!cart.discount) return amount;
  if (cart.discount.kind === "percent") {
    return Math.round(amount * (1 - cart.discount.value / 100));
  }
  return Math.max(0, amount - cart.discount.cents);
}

/** The most expensive line, or undefined for an empty cart. */
export function priciest(cart: Cart): CartItem | undefined {
  return [...cart.items].sort((a, b) => b.price * b.quantity - a.price * a.quantity)[0];
}
