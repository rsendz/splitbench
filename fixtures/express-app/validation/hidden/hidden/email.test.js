import assert from "node:assert/strict";
import { test } from "node:test";
import { startApp, validUser } from "../test/helpers.js";

for (const email of ["", "ada", "ada@", "@example.com", "ada example@example.com", 42, null, undefined]) {
  test(`rejects email ${JSON.stringify(email)}`, async (t) => {
    const request = await startApp(t);
    const { status } = await request("POST", "/api/users", { ...validUser, email });
    assert.equal(status, 400);
  });
}

for (const email of ["ada@example.com", "ada.l+shop@mail.example.co.uk"]) {
  test(`accepts email ${email}`, async (t) => {
    const request = await startApp(t);
    const { status } = await request("POST", "/api/users", { ...validUser, email });
    assert.equal(status, 201);
  });
}
