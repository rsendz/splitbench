import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp, validUser } from "../test/helpers.js";

for (const password of ["", "short1", "seven77", "nodigitshere", 12345678, null, undefined]) {
  test(`rejects password ${JSON.stringify(password)}`, async (t) => {
    const request = await startApp(t);
    const { status } = await request("POST", "/api/users", { ...validUser, password });
    assert.equal(status, 400);
  });
}

for (const password of ["exactly8", "12345678", "a much longer passphrase 1"]) {
  test(`accepts password ${password}`, async (t) => {
    const request = await startApp(t);
    const { status } = await request("POST", "/api/users", { ...validUser, password });
    assert.equal(status, 201);
  });
}
