import assert from "node:assert/strict";
import { test } from "node:test";
import { Inventory, OutOfStockError } from "../src/inventory.js";
import { memoryStore } from "../src/memory-store.js";

test("reserves stock and reports what is left", async () => {
  const inventory = new Inventory(memoryStore({ tea: 5 }));
  assert.equal(await inventory.reserve("tea", 2), 3);
  assert.equal(await inventory.reserve("tea", 3), 0);
});

test("refuses to reserve more than there is", async () => {
  const inventory = new Inventory(memoryStore({ tea: 1 }));
  await assert.rejects(inventory.reserve("tea", 2), OutOfStockError);
});

test("releases stock", async () => {
  const inventory = new Inventory(memoryStore({ tea: 1 }));
  assert.equal(await inventory.release("tea", 4), 5);
});
