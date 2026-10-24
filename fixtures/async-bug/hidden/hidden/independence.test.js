import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { Inventory } from "../src/inventory.js";
import { memoryStore } from "../src/memory-store.js";

const within = (promise, ms) =>
  Promise.race([
    promise,
    sleep(ms, undefined, { ref: true }).then(() => assert.fail(`took longer than ${ms}ms`)),
  ]);

test("a stuck product does not hold up the others", async () => {
  const store = memoryStore({ tea: 5, coffee: 5 });
  const get = store.get;
  store.get = (sku) => (sku === "tea" ? new Promise(() => {}) : get(sku));
  const inventory = new Inventory(store);
  void inventory.reserve("tea", 1);
  assert.equal(await within(inventory.reserve("coffee", 1), 1000), 4);
});

test("a failure does not block later calls for the same product", async () => {
  const store = memoryStore({ tea: 5 });
  const get = store.get;
  let calls = 0;
  store.get = (sku) => (calls++ === 0 ? Promise.reject(new Error("down")) : get(sku));
  const inventory = new Inventory(store);
  const first = inventory.reserve("tea", 1);
  const second = inventory.reserve("tea", 1);
  await assert.rejects(first, /down/);
  assert.equal(await within(second, 1000), 4);
});
