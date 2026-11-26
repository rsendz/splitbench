import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { grade } from "../../src/eval/engine.ts";
import { builtInCases } from "../../src/eval/rubric.ts";
import { copyDir, RunRoot, type Workspace } from "../../src/runner/sandbox.ts";

const signal = new AbortController().signal;

describe.each(builtInCases())("$name", (testCase) => {
  let root: RunRoot;
  let base: Workspace;

  beforeAll(async () => {
    root = await RunRoot.create();
    base = await root.prepare(testCase.targetDir, testCase.setup, signal);
  }, 180_000);

  afterAll(() => root.remove());

  test("an untouched project scores badly", async () => {
    const { score } = await grade({ testCase, workspace: base, root, name: "untouched", signal });
    expect(score).toBeLessThan(5);
  }, 120_000);

  test("the reference solution gets full marks", async () => {
    const workspace = await root.clone(base, "solved");
    const solution = path.join(testCase.hiddenTests as string, "..", "solution");
    await copyDir(solution, workspace.dir);
    const deleted = path.join(workspace.dir, ".deleted");
    for (const file of (await fs.readFile(deleted, "utf8").catch(() => "")).split("\n")) {
      if (file) await fs.rm(path.join(workspace.dir, file));
    }
    await fs.rm(deleted, { force: true });
    // Some of the cases only ask for tests to exist, which has nothing to do with the solution.
    const needsTests = testCase.rubric.criteria.some((c) => c.name === "tests_added");
    if (needsTests) {
      await fs.mkdir(path.join(workspace.dir, "test"), { recursive: true });
      await fs.writeFile(path.join(workspace.dir, "test", "new.test.js"), "");
    }

    const { criteria, score } = await grade({ testCase, workspace, root, name: "solved", signal });
    expect(criteria.filter((c) => c.points < c.max)).toEqual([]);
    expect(score).toBe(10);
  }, 120_000);
});
