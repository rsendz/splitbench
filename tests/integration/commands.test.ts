import fs from "node:fs/promises";
import path from "node:path";
import { execa } from "execa";
import { beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { initCommand } from "../../src/commands/init.ts";
import { replayCommand } from "../../src/commands/replay.ts";
import { runCommand } from "../../src/commands/run.ts";
import { loadConfig } from "../../src/config.ts";
import { readResult, writeResult } from "../../src/output/json-writer.ts";
import { PACKAGE_ROOT } from "../../src/paths.ts";
import { mockResult } from "../fixtures/mock-result.ts";
import { tempDir } from "../helpers.ts";
import { type FakeResult, fakeQuery } from "./fake-sdk.ts";

const fake = vi.hoisted(() => ({
  query: undefined as unknown,
  openUi: undefined as unknown,
  answers: [] as unknown[],
}));
vi.mock("@anthropic-ai/claude-agent-sdk", async (original) => ({
  ...(await original<object>()),
  query: (args: unknown) => (fake.query as (args: unknown) => unknown)(args),
}));
vi.mock("../../src/tui/render.tsx", () => ({
  openUi: (args: unknown) => (fake.openUi as (args: unknown) => unknown)(args),
}));
vi.mock("@inquirer/prompts", () => {
  const answer = async () => fake.answers.shift();
  return { input: answer, number: answer, confirm: answer };
});

const PLAN = { subscriptionType: "Claude Pro", apiProvider: "firstParty" };
let printed = "";

beforeEach(() => {
  printed = "";
  const print = (line: string) => {
    printed += `${line}\n`;
  };
  vi.spyOn(console, "log").mockImplementation(print);
  vi.spyOn(console, "error").mockImplementation(print);
});

async function setUp(reply: FakeResult = {}, account: object = PLAN) {
  fake.query = fakeQuery(() => reply, [], account);
  const dir = await tempDir({ "app/a.txt": "a" });
  const file = path.join(dir, "case.json");
  await fs.writeFile(
    file,
    JSON.stringify({
      name: "demo",
      description: "Demo",
      task_prompt: "Do it",
      target_dir: "./app",
      rubric: {
        criteria: [{ name: "a", description: "", points: 1, check: "grep", pattern: "a" }],
        total_points: 1,
      },
    }),
  );
  const outputDir = path.join(dir, "results");
  const config = loadConfig({ architectures: ["single"], outputDir }, {}, dir);
  return { dir, file, config, outputDir };
}

test("run prints a report, writes --output and exits with 0", async () => {
  const { dir, file, config } = await setUp();
  const output = path.join(dir, "out", "result.json");
  expect(await runCommand(file, { config, tui: false, output })).toBe(0);
  expect(printed).toContain("Using Claude plan.");
  expect(printed).toMatch(/\* Single Agent +10\.0/);
  expect(readResult(output).task).toBe("demo");
});

test("run exits with 1 when nothing finished", async () => {
  const { file, config } = await setUp({ throws: "boom" });
  expect(await runCommand(file, { config, tui: false })).toBe(1);
});

test("run explains how to sign in when there are no credentials", async () => {
  const { file, config } = await setUp({}, { tokenSource: "none", apiProvider: "firstParty" });
  await expect(runCommand(file, { config, tui: false })).rejects.toThrow(/\/login/);
});

test("run checks that --auth matches what is available", async () => {
  const { file, config } = await setUp();
  await expect(
    runCommand(file, { config: { ...config, auth: "api-key" }, tui: false }),
  ).rejects.toThrow(/ANTHROPIC_API_KEY is not set/);
});

test("the live view can run the same thing again", async () => {
  const { file, config, outputDir } = await setUp();
  const choices = ["rerun", "quit"];
  const close = vi.fn();
  fake.openUi = () => ({
    store: { dispatch: () => {} },
    finish: async () => choices.shift(),
    close,
  });
  expect(await runCommand(file, { config, tui: true })).toBe(0);
  expect(await fs.readdir(outputDir)).toHaveLength(2);
  expect(close).toHaveBeenCalledTimes(2);
});

test("quitting the live view skips the results and exits with 130", async () => {
  const { file, config } = await setUp({ hang: true });
  const finish = vi.fn();
  fake.openUi = ({ onStop }: { onStop: () => void }) => ({
    store: { dispatch: (e: { type: string }) => e.type === "arch" && onStop() },
    finish,
    close: () => {},
  });
  expect(await runCommand(file, { config, tui: true })).toBe(130);
  expect(finish).not.toHaveBeenCalled();
});

test("replay shows a past run in both views", async () => {
  const { file, config, outputDir } = await setUp();
  await runCommand(file, { config, tui: false });
  const [run = ""] = await fs.readdir(outputDir);
  printed = "";
  await replayCommand(run, { outputDir, speed: 1, tui: false });
  expect(printed).toContain("Working");
  expect(printed).toContain("Scored 10/10");

  const seen: string[] = [];
  const finish = vi.fn(async () => "quit");
  fake.openUi = () => ({
    store: { dispatch: (e: { type: string }) => seen.push(e.type) },
    finish,
    close: () => {},
  });
  await replayCommand(run, { outputDir, speed: 1000, tui: true });
  expect(seen.at(0)).toBe("run");
  expect(seen.at(-1)).toBe("done");
  expect(finish).toHaveBeenCalledOnce();
});

test("init writes a test case that loads", async () => {
  const dir = await tempDir({ "app/a.txt": "" });
  const tty = process.stdin.isTTY;
  onTestFinished(() => {
    vi.restoreAllMocks();
    process.stdin.isTTY = tty;
  });
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  process.stdin.isTTY = true;
  fake.answers = ["mine", "Mine", "./app", "Do it", "", "npm test", 0.5];
  await initCommand();
  const saved = JSON.parse(await fs.readFile(path.join(dir, "mine.json"), "utf8"));
  expect(saved).toMatchObject({
    test_command: "npm test",
    max_budget_usd: 0.5,
    rubric: { total_points: 10 },
  });
  expect(saved).not.toHaveProperty("setup");

  // Declining to replace it leaves it alone.
  fake.answers = ["mine", false];
  await initCommand();
  expect(JSON.parse(await fs.readFile(path.join(dir, "mine.json"), "utf8"))).toEqual(saved);
});

test("the command line lists, compares and rejects bad input", async () => {
  const dir = await tempDir();
  writeResult(path.join(dir, "run-1", "result.json"), mockResult());
  writeResult(path.join(dir, "run-2", "result.json"), mockResult({ run_id: "run-2" }));
  const cli = (...args: string[]) =>
    execa("node", ["--import", "tsx", path.join(PACKAGE_ROOT, "src/index.ts"), ...args], {
      cwd: PACKAGE_ROOT,
      reject: false,
    });
  expect((await cli("list")).stdout).toContain("fix-async-bug");
  expect((await cli("history", "--dir", dir)).stdout).toMatch(/run-1 .*Single Agent 8\.0\/10/);
  expect((await cli("compare", "run-1", "run-2", "--dir", dir)).stdout).toContain("run-1 -> run-2");
  for (const [args, message] of [
    [["run", "nope"], /No built-in test case/],
    [["run", "fix-async-bug", "--arch", "swarm"], /architectures/],
    [["run", "fix-async-bug", "--budget", "0"], /above 0/],
    [["compare", "x", "y", "--dir", dir], /No run called/],
  ] as const) {
    const { exitCode, stderr } = await cli(...args);
    expect(exitCode, args.join(" ")).toBe(1);
    expect(stderr).toMatch(message);
    expect(stderr).not.toMatch(/^\s+at /m);
  }
});
