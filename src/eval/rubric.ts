import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { readJson, UserError } from "../config.ts";
import { BUILT_IN_CASES } from "../paths.ts";

const base = {
  name: z.string().regex(/^[\w-]+$/, "use letters, numbers, - and _"),
  description: z.string(),
  points: z.number().positive(),
};
const globs = z.array(z.string()).min(1);

const criterion = z.discriminatedUnion("check", [
  z.strictObject({
    ...base,
    check: z.literal("grep"),
    pattern: z.string().refine(isRegex, "not a valid regular expression"),
    files: globs.optional(),
    /** Passes when the pattern is absent instead. */
    absent: z.boolean().optional(),
  }),
  z.strictObject({ ...base, check: z.literal("test"), test_command: z.string().min(1).optional() }),
  z
    .strictObject({
      ...base,
      check: z.literal("diff"),
      must_change: globs.optional(),
      must_not_change: globs.optional(),
    })
    .refine((c) => c.must_change || c.must_not_change, "needs must_change or must_not_change"),
  z.strictObject({ ...base, check: z.literal("judge") }),
]);

const testCase = z
  .strictObject({
    $schema: z.string().optional(),
    name: z.string().regex(/^[\w-]+$/, "use letters, numbers, - and _"),
    description: z.string(),
    task_prompt: z.string().min(1),
    target_dir: z.string(),
    setup: z.string().optional(),
    test_command: z.string().optional(),
    hidden_tests: z.string().optional(),
    rubric: z.strictObject({
      criteria: z.array(criterion).min(1),
      total_points: z.number().positive(),
    }),
    timeout_seconds: z.number().int().positive().default(300),
    max_budget_usd: z.number().positive().default(2),
    max_turns: z.number().int().positive().default(50),
  })
  .superRefine((value, ctx) => {
    const { criteria, total_points } = value.rubric;
    const sum = criteria.reduce((total, c) => total + c.points, 0);
    if (Math.abs(sum - total_points) > 1e-9) {
      ctx.addIssue({
        code: "custom",
        path: ["rubric", "total_points"],
        message: `is ${total_points}, but the criteria add up to ${sum}`,
      });
    }
    if (new Set(criteria.map((c) => c.name)).size !== criteria.length) {
      ctx.addIssue({
        code: "custom",
        path: ["rubric", "criteria"],
        message: "names must be unique",
      });
    }
    for (const [i, c] of criteria.entries()) {
      if (c.check === "test" && !c.test_command && !value.test_command) {
        ctx.addIssue({
          code: "custom",
          path: ["rubric", "criteria", i],
          message: "needs a test_command, here or on the test case",
        });
      }
    }
  });

export type Criterion = z.infer<typeof criterion>;
/** `targetDir` and `hiddenTests` are absolute; `file` is where the case was read from. */
export type TestCase = z.infer<typeof testCase> & {
  file: string;
  targetDir: string;
  hiddenTests?: string;
};

function isRegex(value: string): boolean {
  try {
    new RegExp(value, "m");
    return true;
  } catch {
    return false;
  }
}

export function parseTestCase(value: unknown, file: string): TestCase {
  const parsed = testCase.safeParse(value);
  if (!parsed.success) {
    throw new UserError(`Invalid test case ${file}:\n${z.prettifyError(parsed.error)}`);
  }
  const directory = (relative: string, field: string) => {
    const resolved = path.resolve(path.dirname(file), relative);
    if (!fs.statSync(resolved, { throwIfNoEntry: false })?.isDirectory()) {
      throw new UserError(`${file}: ${field} is not a directory: ${resolved}`);
    }
    return resolved;
  };
  const { data } = parsed;
  return {
    ...data,
    file: path.resolve(file),
    targetDir: directory(data.target_dir, "target_dir"),
    hiddenTests: data.hidden_tests && directory(data.hidden_tests, "hidden_tests"),
  };
}

/** Changes with anything that affects the task or its grading, except the project itself. */
export function fingerprint(testCase: TestCase): string {
  const { file: _, targetDir: __, hiddenTests, ...definition } = testCase;
  const hash = createHash("sha256").update(JSON.stringify(definition));
  if (hiddenTests) {
    const names = fs.readdirSync(hiddenTests, { recursive: true, encoding: "utf8" }).sort();
    for (const name of names) {
      const full = path.join(hiddenTests, name);
      if (fs.statSync(full).isFile()) hash.update(`\0${name}\0`).update(fs.readFileSync(full));
    }
  }
  return hash.digest("hex");
}

/** What `loadTestCase` needs to find it again, from any directory. */
export function reference({ file, name }: TestCase): string {
  return file === path.join(BUILT_IN_CASES, `${name}.json`) ? name : file;
}

export function builtInCases(): TestCase[] {
  return fs
    .readdirSync(BUILT_IN_CASES)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => loadTestCase(path.join(BUILT_IN_CASES, name)));
}

/** Accepts a built-in name or a path to a JSON file. */
export function loadTestCase(nameOrPath: string): TestCase {
  const builtIn = path.join(BUILT_IN_CASES, `${nameOrPath}.json`);
  const isName = /^[\w-]+$/.test(nameOrPath);
  if (isName && !fs.existsSync(builtIn)) {
    throw new UserError(`No built-in test case called "${nameOrPath}". Run "splitbench list".`);
  }
  const file = path.resolve(isName ? builtIn : nameOrPath);
  return parseTestCase(readJson(file), file);
}
