import assert from "node:assert/strict";
import { test } from "node:test";
import { formatCsv, parseCsv } from "../src/csv.js";

test("writes columns in the order they appear", () => {
  assert.equal(formatCsv([{ b: 1, a: null }, { a: false, c: 0 }]), "b,a,c\r\n1,,\r\n,false,0");
  assert.equal(formatCsv([]), "");
});

test("quotes only what needs it", () => {
  assert.equal(formatCsv([{ a: "x,y", b: 'say "hi"', c: '"q"', d: "1\n2" }]), 'a,b,c,d\r\n"x,y",say "hi","""q""","1\n2"');
  assert.equal(formatCsv([{ a: "x,y", b: "1;2" }], { separator: ";" }), 'a;b\r\nx,y;"1;2"');
  assert.equal(formatCsv([{ a: " x " }]), "a\r\n x ");
});

test("survives a round trip, even with a single empty column", () => {
  for (const rows of [[{ a: "" }, { a: "x" }], [{ 'a"': "\r\n", "b,": '"' }], [{ a: "", b: "" }]]) {
    assert.deepEqual(parseCsv(formatCsv(rows)).map((row) => ({ ...row })), rows);
  }
  assert.equal(formatCsv([{ a: "" }]), 'a\r\n""');
});
