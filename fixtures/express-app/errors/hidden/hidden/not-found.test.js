import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/helpers.js";

for (const [method, path, body, message] of [
  ["GET", "/api/users/99", undefined, "user 99 not found"],
  ["GET", "/api/orders/99", undefined, "order 99 not found"],
  ["POST", "/api/orders", { userId: "99", items: [] }, "user 99 not found"],
]) {
  test(`${method} ${path} answers 404`, async (t) => {
    const request = await startApp(t);
    const { status, json } = await request(method, path, body);
    assert.equal(status, 404);
    assert.deepEqual(json, { error: message });
  });
}
