import path from "node:path";
import { expect, test } from "vitest";
import { checkDiff } from "../../src/eval/checkers/diff-checker.ts";
import { toScore } from "../../src/eval/engine.ts";
import { loadTestCase, parseTestCase } from "../../src/eval/rubric.ts";
import { tempDir } from "../helpers.ts";

const valid = {
  name: "demo",
  description: "A demo",
  task_prompt: "Do it",
  target_dir: "./app",
  rubric: {
    criteria: [{ name: "a", description: "", points: 2, check: "grep", pattern: "x" }],
    total_points: 2,
  },
};

const parse = async (changes: object) => {
  const dir = await tempDir({ "app/index.js": "" });
  return parseTestCase({ ...valid, ...changes }, path.join(dir, "demo.json"));
};

test("resolves directories from the test case file and fills in defaults", async () => {
  const testCase = await parse({});
  expect(testCase.targetDir).toBe(path.join(path.dirname(testCase.file), "app"));
  expect(testCase).toMatchObject({ timeout_seconds: 300, max_budget_usd: 2 });
});

test.each([
  ["points that do not add up", { rubric: { ...valid.rubric, total_points: 5 } }, /add up to 2/],
  ["a missing directory", { target_dir: "./nope" }, /target_dir is not a directory/],
  [
    "a broken pattern",
    { rubric: { criteria: [{ ...valid.rubric.criteria[0], pattern: "(" }], total_points: 2 } },
    /regular expression/,
  ],
  [
    "a test without a command",
    {
      rubric: {
        criteria: [{ name: "a", description: "", points: 2, check: "test" }],
        total_points: 2,
      },
    },
    /test_command/,
  ],
])("rejects %s", async (_, changes, message) => {
  await expect(parse(changes)).rejects.toThrow(message);
});

test("suggests the list command for an unknown name", () => {
  expect(() => loadTestCase("nope")).toThrow(/splitbench list/);
});

test("scores out of ten", () => {
  const criterion = (points: number, max: number) => ({ name: "", detail: "", points, max });
  expect(toScore([criterion(3, 3), criterion(1, 2), criterion(0, 1)])).toBe(6.7);
  expect(toScore([])).toBe(0);
});

test("diff rules look at every changed file", () => {
  const rule = { name: "a", description: "", points: 1, check: "diff" as const };
  const changed = ["src/a.js", "test/a.test.js"];
  expect(checkDiff({ ...rule, must_change: ["test/**"] }, changed).passed).toBe(true);
  expect(checkDiff({ ...rule, must_change: ["docs/**"] }, changed).passed).toBe(false);
  expect(checkDiff({ ...rule, must_not_change: ["lib/**", "src/**"] }, changed)).toEqual({
    passed: false,
    detail: "changed: src/a.js",
  });
});
