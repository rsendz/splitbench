import assert from "node:assert/strict";
import { test } from "node:test";
import { Inventory } from "../src/inventory.js";
import { memoryStore } from "../src/memory-store.js";
import { processOrders } from "../src/orders.js";

test("waits for every order and keeps their order", async () => {
  const inventory = new Inventory(memoryStore({ tea: 3, coffee: 1 }));
  const results = await processOrders(inventory, [
    { id: "a", sku: "tea", quantity: 2 },
    { id: "b", sku: "coffee", quantity: 5 },
    { id: "c", sku: "tea", quantity: 1 },
    { id: "d", sku: "tea", quantity: 1 },
  ]);
  assert.deepEqual(results, [
    { id: "a", status: "confirmed" },
    { id: "b", status: "rejected" },
    { id: "c", status: "confirmed" },
    { id: "d", status: "rejected" },
  ]);
});

test("passes unexpected errors on to the caller", async () => {
  const inventory = { reserve: async () => Promise.reject(new Error("db down")) };
  await assert.rejects(processOrders(inventory, [{ id: "a", sku: "tea", quantity: 1 }]), /db down/);
});
