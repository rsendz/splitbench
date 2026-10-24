import assert from "node:assert/strict";
import { test } from "node:test";
import { createStore } from "../src/store.js";
import { startApp, validUser } from "../test/helpers.js";

const failing = (name) => ({
  ...createStore(),
  [name]: async () => {
    throw new Error("connect ECONNREFUSED db.internal:5432");
  },
});

for (const [name, method, path, body] of [
  ["createUser", "POST", "/api/users", validUser],
  ["getUser", "GET", "/api/users/1"],
  ["createOrder", "POST", "/api/orders", { userId: "1", items: [] }],
  ["getOrder", "GET", "/api/orders/1"],
]) {
  test(`${name} failing answers a generic 500`, async (t) => {
    const request = await startApp(t, failing(name));
    const { status, json, text } = await request(method, path, body);
    assert.equal(status, 500);
    assert.deepEqual(json, { error: "Internal server error" });
    assert.doesNotMatch(text, /ECONNREFUSED|db\.internal/);
  });
}
