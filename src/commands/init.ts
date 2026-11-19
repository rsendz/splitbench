import fs from "node:fs";
import path from "node:path";
import { confirm, input, number } from "@inquirer/prompts";
import { UserError } from "../config.ts";
import { parseTestCase } from "../eval/rubric.ts";

/** Asks for the basics and writes a test case that is ready to run and extend. */
export async function initCommand(): Promise<void> {
  if (!process.stdin.isTTY)
    throw new UserError("splitbench init asks questions, so it needs a terminal.");
  const name = await input({
    message: "Name",
    validate: (value) => /^[\w-]+$/.test(value) || "Use letters, numbers, - and _",
  });
  const file = path.resolve(`${name}.json`);
  if (
    fs.existsSync(file) &&
    !(await confirm({ message: `${name}.json exists. Replace it?`, default: false }))
  ) {
    return;
  }
  const description = await input({ message: "One-line description", required: true });
  const target = await input({
    message: "Project directory",
    default: ".",
    validate: (value) =>
      fs.statSync(value, { throwIfNoEntry: false })?.isDirectory() || "There is no such directory",
  });
  const prompt = await input({ message: "Task for the agents", required: true });
  const setup = await input({ message: "Setup command, such as npm ci (optional)" });
  const test = await input({ message: "Test command, such as npm test (optional)" });
  const budget = await number({
    message: "Budget per architecture in USD",
    default: 2,
    min: 0.01,
    step: "any",
  });

  const criteria = [
    ...(test
      ? [{ name: "tests_pass", description: "The test suite passes", points: 5, check: "test" }]
      : []),
    {
      name: "task_done",
      description: "The task is done, completely and correctly",
      points: 5,
      check: "judge",
    },
  ];
  const testCase = {
    name,
    description,
    task_prompt: prompt,
    target_dir: target,
    ...(setup && { setup }),
    ...(test && { test_command: test }),
    rubric: { criteria, total_points: criteria.reduce((sum, c) => sum + c.points, 0) },
    timeout_seconds: 600,
    max_budget_usd: budget ?? 2,
  };
  parseTestCase(testCase, file);
  fs.writeFileSync(file, `${JSON.stringify(testCase, null, 2)}\n`);
  console.log(`\nWrote ${name}.json. Run it with:\n\n  splitbench run ./${name}.json --judge\n`);
  console.log(
    `${test ? "Your existing tests and the judge are" : "The judge is"} all that checks the result so far. Hidden tests would tell you much more.`,
  );
}
