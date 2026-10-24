// Compiled, never run. Each @ts-expect-error fails the build if the line below it is accepted.
import { addItem, applyDiscount, type Cart, type CartItem, createCart, type Discount, priciest, total } from "../src/cart.ts";

const cart: Cart = createCart();
const item: CartItem = { sku: "tea", price: 450, quantity: 2 };
const discounts: Discount[] = [
  { kind: "percent", value: 10 },
  { kind: "fixed", cents: 100 },
];
const amount: number = total(addItem(cart, item));
const best: CartItem | undefined = priciest(cart);
for (const discount of discounts) applyDiscount(cart, discount);

// @ts-expect-error a quantity is required
addItem(cart, { sku: "tea", price: 450 });
// @ts-expect-error a price is a number
addItem(cart, { sku: "tea", price: "450", quantity: 1 });
// @ts-expect-error a fixed discount has cents, not a value
applyDiscount(cart, { kind: "fixed", value: 10 });
// @ts-expect-error there is no such kind of discount
applyDiscount(cart, { kind: "bogo" });
// @ts-expect-error an empty cart has no priciest item
priciest(cart).sku;

export { amount, best };
