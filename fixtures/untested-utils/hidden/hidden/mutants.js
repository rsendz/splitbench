// Breaks one function in several ways and checks that the tests notice each one.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const MUTANTS = {
  slugify: [
    ["keeps accents as separators", '.replace(/[\\u0300-\\u036f]/g, "")', ""],
    ["keeps upper case out", ".toLowerCase()", ""],
    ["one dash per character", "/[^a-z0-9]+/g", "/[^a-z0-9]/g"],
    ["leaves dashes at the ends", '.replace(/^-+|-+$/g, "")', ""],
  ],
  truncate: [
    ["off by one at the limit", "text.length <= max", "text.length < max"],
    ["result one too long", "max - 1", "max"],
    ["cuts through words", "space > 0", "false"],
    ["loses text without spaces", "space > 0", "true"],
    ["accepts a zero limit", "max < 1", "max < 0"],
  ],
  parseDuration: [
    ["wrong unit", "h: 3600", "h: 360"],
    ["days ignored", "d: 86400", "d: 0"],
    ["keeps the last part only", "seconds += ", "seconds = "],
    ["accepts trailing junk", "([smhd])$/", "([smhd])/"],
    ["accepts leading junk", "/^(\\d+)", "/(\\d+)"],
  ],
};

const file = "src/text.js";
const original = readFileSync(file, "utf8");
const env = { ...process.env };
// Set when this runs under a test runner, which would swallow the exit code.
delete env.NODE_TEST_CONTEXT;
const testsPass = () => spawnSync(process.execPath, ["--test"], { env, timeout: 30_000 }).status === 0;

if (!testsPass()) {
  console.error("the tests fail on the original code");
  process.exit(1);
}
let survived = 0;
try {
  for (const [name, from, to] of MUTANTS[process.argv[2]]) {
    const mutated = original.replace(from, () => to);
    if (mutated === original) throw new Error(`mutant does not apply: ${name}`);
    writeFileSync(file, mutated);
    if (testsPass()) {
      console.error(`not caught: ${name}`);
      survived++;
    }
  }
} finally {
  writeFileSync(file, original);
}
process.exit(survived > 0 ? 1 : 0);
