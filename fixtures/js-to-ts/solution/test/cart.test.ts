import assert from "node:assert/strict";
import { test } from "node:test";
import { addItem, applyDiscount, createCart, priciest, removeItem, subtotal, total } from "../src/cart.ts";

const tea = { sku: "tea", price: 450, quantity: 2 };
const mug = { sku: "mug", price: 1200, quantity: 1 };

test("adds up items and merges repeats", () => {
  const cart = createCart();
  addItem(cart, tea);
  addItem(cart, mug);
  addItem(cart, tea);
  assert.equal(cart.items.length, 2);
  assert.equal(subtotal(cart), 3000);
  assert.equal(tea.quantity, 2);
});

test("removes items", () => {
  const cart = addItem(addItem(createCart(), tea), mug);
  assert.equal(subtotal(removeItem(cart, "tea")), 1200);
});

test("applies discounts", () => {
  const cart = addItem(createCart(), tea);
  assert.equal(total(cart), 900);
  assert.equal(total(applyDiscount(cart, { kind: "percent", value: 15 })), 765);
  assert.equal(total(applyDiscount(cart, { kind: "fixed", cents: 1000 })), 0);
});

test("finds the priciest line", () => {
  assert.equal(priciest(createCart()), undefined);
  assert.equal(priciest(addItem(addItem(createCart(), tea), mug))?.sku, "mug");
});
