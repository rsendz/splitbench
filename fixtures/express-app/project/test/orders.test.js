import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp, validUser } from "./helpers.js";

test("creates an order and reads it back", async (t) => {
  const request = await startApp(t);
  const user = await request("POST", "/api/users", validUser);
  const created = await request("POST", "/api/orders", {
    userId: user.json.id,
    items: [{ sku: "tea", quantity: 2 }],
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.status, "open");

  const read = await request("GET", `/api/orders/${created.json.id}`);
  assert.deepEqual(read.json, created.json);
});
