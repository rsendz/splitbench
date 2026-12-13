const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Linter } = require("../lib/linter");
const rules = require("../lib/rules");
const { comments, fixes } = require("./cases.json");

function fix(name, { code, options = [], languageOptions = {} }) {
  const config = {
    languageOptions,
    plugins: { checked: { rules: { [name]: rules.get(name) } } },
    rules: { [`checked/${name}`]: ["error", ...options] },
  };
  return new Linter().verifyAndFix(code, config).output;
}

// Moving the comment is fine, and so is leaving the code alone.
for (const [name, cases] of Object.entries(comments)) {
  test(`keeps comments: ${name}`, () => {
    for (const item of cases) {
      const output = fix(name, item);
      assert.ok(output.includes("KEEP"), `${item.code}\nbecame\n${output}`);
    }
  });
}

test("still fixes code when no comment is in the way", () => {
  for (const [name, cases] of Object.entries(fixes)) {
    for (const item of cases) assert.equal(fix(name, item), item.output, `${name}: ${item.code}`);
  }
});
