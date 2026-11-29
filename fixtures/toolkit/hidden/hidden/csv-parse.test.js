import assert from "node:assert/strict";
import { test } from "node:test";
import { CsvError, parseCsv } from "../src/csv.js";

const throwsAt = (text, line) =>
  assert.throws(
    () => parseCsv(text),
    (error) => error instanceof CsvError && error.line === line,
    JSON.stringify(text),
  );
const plain = (rows) => rows.map((row) => ({ ...row }));

test("basics: plain rows, line endings and options", () => {
  const expected = [{ a: "1", b: "2" }, { a: "3", b: "4" }];
  for (const text of ["a,b\n1,2\n3,4", "a,b\r\n1,2\r\n3,4\r\n", "\uFEFFa,b\n1,2\n\n\r\n3,4\n"]) {
    assert.deepEqual(plain(parseCsv(text)), expected);
  }
  assert.deepEqual(plain(parseCsv("a;b\n1,5;2", { separator: ";" })), [{ a: "1,5", b: "2" }]);
  assert.deepEqual(parseCsv(""), []);
  assert.deepEqual(parseCsv("\n\n"), []);
  assert.deepEqual(parseCsv("a,b\n"), []);
});

test("fields: quotes, spaces and missing values", () => {
  assert.deepEqual(plain(parseCsv('a,b,c\n"x, ""y""","1\r\n2",\n')), [{ a: 'x, "y"', b: "1\r\n2", c: "" }]);
  assert.deepEqual(plain(parseCsv('a,b\n 1 ,5" pipe')), [{ a: " 1 ", b: '5" pipe' }]);
  assert.deepEqual(plain(parseCsv("a,b,c\n1")), [{ a: "1", b: "", c: "" }]);
  assert.deepEqual(plain(parseCsv('a\n""\n\nx')), [{ a: "" }, { a: "x" }]);
  assert.deepEqual(plain(parseCsv("a,b\n,")), [{ a: "", b: "" }]);
  assert.deepEqual(plain(parseCsv('a,b\n1,""')), [{ a: "1", b: "" }]);
});

test("errors: report the right line", () => {
  throwsAt("a,b\n1,2\n1,2,3", 3);
  throwsAt('a,b\n"x\ny",2\n\n1,2,3', 5);
  throwsAt('a,b\n1,2\n1,"x\n\n', 3);
  throwsAt('a\n"x"y', 2);
  throwsAt('a,b\n"x\ny"z,1', 3);
  throwsAt("\n\na,a\n1,2", 3);
});
