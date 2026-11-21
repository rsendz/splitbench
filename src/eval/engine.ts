import type { Boundary } from "../runner/isolation.ts";
import { changedFiles, copyDir, type RunRoot, type Workspace } from "../runner/sandbox.ts";
import { checkDiff } from "./checkers/diff-checker.ts";
import { checkGrep } from "./checkers/grep-checker.ts";
import { testChecker } from "./checkers/test-checker.ts";
import type { JudgeScore } from "./judge.ts";
import type { Criterion, TestCase } from "./rubric.ts";

export interface CriterionScore {
  name: string;
  points: number;
  max: number;
  detail: string;
}

export interface Grade {
  /** Out of 10, over the criteria that were checked. */
  score: number;
  criteria: CriterionScore[];
  /** Why the judge's criteria are missing from the score. */
  judgeError?: string;
}

export interface GradeOptions {
  testCase: TestCase;
  workspace: Workspace;
  root: RunRoot;
  name: string;
  signal: AbortSignal;
  /** Without it, judge criteria are left out of the score altogether. */
  judge?: (criteria: Criterion[], workspace: Workspace) => Promise<Map<string, JudgeScore>>;
}

export async function grade(options: GradeOptions): Promise<Grade> {
  const { testCase, workspace, root, name, signal, judge } = options;
  const all = testCase.rubric.criteria;
  const judged = all.filter((c) => c.check === "judge");
  let verdicts: Map<string, JudgeScore> | undefined;
  let judgeError: string | undefined;
  if (judge && judged.length > 0) {
    try {
      verdicts = await judge(judged, workspace);
    } catch (error) {
      // The agents' work is already paid for, so the other checks still count.
      judgeError = (error as Error).message;
    }
  }
  signal.throwIfAborted();
  const changed = await changedFiles(workspace);

  // Hidden tests go into a copy, on top of whatever the agent did to the originals.
  const copy = await root.clone(workspace, `${name}-grading`);
  if (testCase.hiddenTests) await copyDir(testCase.hiddenTests, copy.dir);
  const boundary: Boundary = { workspace: copy.dir, runRoot: root.dir, hidden: [] };
  const runTest = testChecker(boundary, signal);

  const criteria: CriterionScore[] = [];
  for (const criterion of all) {
    const { name, points: max } = criterion;
    if (criterion.check === "judge") {
      const verdict = verdicts?.get(name);
      if (verdict) criteria.push({ name, max, points: verdict.points, detail: verdict.reason });
      continue;
    }
    const { passed, detail } =
      criterion.check === "grep"
        ? await checkGrep(criterion, workspace)
        : criterion.check === "diff"
          ? checkDiff(criterion, changed)
          : await runTest(criterion.test_command ?? testCase.test_command ?? "false");
    signal.throwIfAborted();
    criteria.push({ name, max, points: passed ? max : 0, detail });
  }
  return { score: toScore(criteria), criteria, judgeError };
}

export function toScore(criteria: CriterionScore[]): number {
  const max = criteria.reduce((sum, c) => sum + c.max, 0);
  if (max === 0) return 0;
  return Math.round((criteria.reduce((sum, c) => sum + c.points, 0) / max) * 100) / 10;
}
