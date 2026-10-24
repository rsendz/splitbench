import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDuration, slugify, truncate } from "../src/text.js";

test("slugify", () => {
  assert.equal(slugify("Crème Brûlée!"), "creme-brulee");
  assert.equal(slugify("  Rock & Roll  "), "rock-roll");
  assert.equal(slugify("???"), "");
});

test("truncate leaves short text alone", () => {
  assert.equal(truncate("hello", 5), "hello");
  assert.equal(truncate("", 3), "");
});

test("truncate cuts at words, or anywhere if there are none", () => {
  assert.equal(truncate("the quick brown fox", 12), "the quick…");
  assert.equal(truncate("abcdefgh", 5), "abcd…");
});

test("truncate rejects a limit below 1", () => {
  assert.equal(truncate("ab", 1), "…");
  assert.throws(() => truncate("ab", 0), RangeError);
});

test("parseDuration", () => {
  assert.equal(parseDuration("45s"), 45);
  assert.equal(parseDuration(" 1h 30m "), 5400);
  assert.equal(parseDuration("2d"), 172800);
});

for (const text of ["", "90", "5x", "x5m", "5mx", "1h30m", "-5m"]) {
  test(`parseDuration rejects "${text}"`, () => {
    assert.throws(() => parseDuration(text), SyntaxError);
  });
}
