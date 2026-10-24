import assert from "node:assert/strict";
import { test } from "node:test";
import { createStore } from "../src/store.js";
import { startApp, validUser } from "../test/helpers.js";

const fields = (json) => json.errors.map((error) => error.field).sort();

test("reports every invalid field with a message", async (t) => {
  const request = await startApp(t);
  const { json } = await request("POST", "/api/users", { name: "Ada", email: "x", password: "y" });
  assert.deepEqual(fields(json), ["email", "password"]);
  for (const error of json.errors) assert.ok(typeof error.message === "string" && error.message);
});

test("leaves valid fields out", async (t) => {
  const request = await startApp(t);
  const { json } = await request("POST", "/api/users", { ...validUser, email: "x" });
  assert.deepEqual(fields(json), ["email"]);
});

test("answers 400 when there is no body at all", async (t) => {
  const request = await startApp(t);
  const { status, json } = await request("POST", "/api/users");
  assert.equal(status, 400);
  assert.deepEqual(fields(json), ["email", "password"]);
});

test("never stores an invalid user", async (t) => {
  let calls = 0;
  const store = { ...createStore(), createUser: async () => void calls++ };
  const request = await startApp(t, store);
  await request("POST", "/api/users", { ...validUser, password: "short" });
  assert.equal(calls, 0);
});
