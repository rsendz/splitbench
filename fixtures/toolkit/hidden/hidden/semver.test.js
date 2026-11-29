import assert from "node:assert/strict";
import { test } from "node:test";
import { compare, satisfies } from "../src/semver.js";

/** "yes: a b, no: c" for one range. */
const range = (text, yes, no) => {
  for (const version of yes.split(" ").filter(Boolean)) {
    assert.equal(satisfies(version, text), true, `${version} should be in "${text}"`);
  }
  for (const version of no.split(" ").filter(Boolean)) {
    assert.equal(satisfies(version, text), false, `${version} should not be in "${text}"`);
  }
};

test("compare: orders versions", () => {
  const ordered = [
    "0.9.10", "1.0.0-1", "1.0.0-2", "1.0.0-11", "1.0.0-Beta", "1.0.0-alpha", "1.0.0-alpha.1",
    "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0",
    "1.0.1", "1.2.0", "1.10.0", "2.0.0",
  ];
  for (const [i, a] of ordered.entries()) {
    for (const [j, b] of ordered.entries()) {
      assert.equal(compare(a, b), Math.sign(i - j), `${a} and ${b}`);
    }
  }
  assert.equal(compare("1.0.0+a.01", "1.0.0+b"), 0);
  assert.equal(compare("1.0.0--", "1.0.0-01a"), -1);
});

test("compare: rejects invalid versions", () => {
  for (const bad of ["", "1", "1.2", "1.2.3.4", "01.2.3", "1.2.03", "1.2.3-01", "1.2.3-", "1.2.3-a..b", "1.2.3+", "v1.2.3", " 1.2.3", "1.2.x", "1.2.3-a_b"]) {
    assert.throws(() => compare(bad, "1.0.0"), TypeError, `"${bad}"`);
    assert.throws(() => compare("1.0.0", bad), TypeError, `"${bad}"`);
  }
});

test("operators: full and partial versions", () => {
  range("1.2.3", "1.2.3 1.2.3+build", "1.2.4 1.2.3-rc");
  range("1.2", "1.2.0 1.2.9", "1.3.0 1.1.9");
  range("= 1.x", "1.0.0 1.9.9", "2.0.0 0.9.9");
  range(">1.2", "1.3.0 2.0.0", "1.2.0 1.2.9");
  range("> 1.2.3", "1.2.4", "1.2.3");
  range(">=1", "1.0.0 3.0.0", "0.9.9");
  range("<1.2", "1.1.9 0.0.0", "1.2.0");
  range("<=1.2", "1.2.9 1.0.0", "1.3.0");
  range("<=1.2.3", "1.2.3", "1.2.4");
  range(">*", "", "0.0.0 1.0.0 99.0.0");
  range("<X", "", "0.0.0 1.0.0");
  range(">=*", "0.0.0 9.9.9", "");
});

test("shorthands: tilde, caret and hyphen", () => {
  range("~1.2.3", "1.2.3 1.2.9", "1.3.0 1.2.2");
  range("~1", "1.0.0 1.9.0", "2.0.0");
  range("~0.0.1", "0.0.1 0.0.9", "0.1.0 0.0.0");
  range("^1.2.3", "1.2.3 1.9.0", "2.0.0 1.2.2");
  range("^0.2.3", "0.2.3 0.2.9", "0.3.0 0.2.2");
  range("^0.0.3", "0.0.3", "0.0.4 0.0.2");
  range("^0.0", "0.0.0 0.0.9", "0.1.0");
  range("^0", "0.0.0 0.9.9", "1.0.0");
  range("^0.0.0", "0.0.0", "0.0.1");
  range("^1.x", "1.0.0 1.9.9", "2.0.0 0.9.0");
  range("1.2 - 2.3", "1.2.0 2.3.9", "2.4.0 1.1.9");
  range("1.2.3 - 2.3.4", "1.2.3 2.3.4", "2.3.5 1.2.2");
  range("1.2.3   -   2", "2.9.9", "3.0.0");
});

test("sets: every comparator, any alternative", () => {
  range(">=1.2.0 <1.4.0", "1.2.0 1.3.9", "1.4.0 1.1.0");
  range("> 1.0.0   < 2", "1.0.1 1.9.9", "1.0.0 2.0.0");
  range("^1.0.0||>=3.0.0 <3.1.0", "1.5.0 3.0.5", "2.0.0 3.1.0");
  range("1.2.3 ||", "1.2.3 7.0.0", "");
  range("", "0.0.0 1.2.3", "1.2.3-beta");
});

test("prereleases: only next to one that was asked for", () => {
  range(">=1.2.3-beta.1", "1.2.3-beta.1 1.2.3-beta.2 1.2.3 1.2.4", "1.2.4-beta.2 1.2.3-alpha 2.0.0-rc.1");
  range("^1.2.3-beta", "1.2.3-beta 1.2.3-rc 1.9.0", "2.0.0-rc.1 1.3.0-beta 1.2.3-alpha");
  range("*", "1.0.0", "1.0.0-beta");
  range("<2.0.0", "1.9.9", "2.0.0-rc.1 1.0.0-rc.1");
  range(">1.0.0-alpha <1.0.0", "1.0.0-beta", "1.0.0 1.0.0-alpha 0.9.0-beta");
  range("1.0.0-a - 1.0.0-c || 2.0.0", "1.0.0-b 2.0.0", "1.0.0 2.0.0-b");
});

test("ranges: rejects invalid ones", () => {
  for (const bad of ["1.2.3.4", ">>1.0.0", "=>1.0.0", "foo", "1.02", "^", "1.2.3 -2.0.0", "~>1.0", "1.2-beta"]) {
    assert.throws(() => satisfies("1.2.3", bad), TypeError, `"${bad}"`);
  }
  assert.throws(() => satisfies("1.2", "*"), TypeError);
});
