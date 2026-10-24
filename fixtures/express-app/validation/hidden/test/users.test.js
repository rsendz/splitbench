import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp, validUser } from "./helpers.js";

test("creates a user without returning the password", async (t) => {
  const request = await startApp(t);
  const { status, json } = await request("POST", "/api/users", validUser);
  assert.equal(status, 201);
  assert.deepEqual(json, { id: json.id, name: "Ada", email: "ada@example.com" });
});

test("reads a user back", async (t) => {
  const request = await startApp(t);
  const created = await request("POST", "/api/users", validUser);
  const { status, json } = await request("GET", `/api/users/${created.json.id}`);
  assert.equal(status, 200);
  assert.equal(json.email, "ada@example.com");
});
