import assert from "node:assert/strict";
import { test } from "node:test";
import { Inventory } from "../src/inventory.js";
import { memoryStore } from "../src/memory-store.js";

test("concurrent reservations never oversell", async () => {
  const store = memoryStore({ tea: 5 });
  const inventory = new Inventory(store);
  const attempts = await Promise.allSettled(
    Array.from({ length: 12 }, () => inventory.reserve("tea", 1)),
  );
  assert.equal(attempts.filter((a) => a.status === "fulfilled").length, 5);
  assert.equal(await store.get("tea"), 0);
});

test("concurrent reserve and release lose no updates", async () => {
  const store = memoryStore({ tea: 10 });
  const inventory = new Inventory(store);
  await Promise.all([
    inventory.reserve("tea", 4),
    inventory.release("tea", 3),
    inventory.release("tea", 1),
    inventory.reserve("tea", 2),
  ]);
  assert.equal(await store.get("tea"), 8);
});
