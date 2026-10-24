import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp } from "../test/helpers.js";

test("malformed JSON answers 400", async (t) => {
  const request = await startApp(t);
  const { status, json } = await request("POST", "/api/users", '{"name": ');
  assert.equal(status, 400);
  assert.deepEqual(json, { error: "Invalid JSON" });
});
