import fs from "node:fs/promises";
import path from "node:path";
import { execa } from "execa";
import { beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { initCommand } from "../../src/commands/init.ts";
import { replayCommand } from "../../src/commands/replay.ts";
import { reportCommand } from "../../src/commands/report.ts";
import { resumeCommand } from "../../src/commands/resume.ts";
import { runCommand } from "../../src/commands/run.ts";
import { loadConfig } from "../../src/config.ts";
import { EMPTY_RUN, reduceRun } from "../../src/metrics/collector.ts";
import { readEventLog } from "../../src/output/event-log.ts";
import { readResult, writeResult } from "../../src/output/json-writer.ts";
import { PACKAGE_ROOT } from "../../src/paths.ts";
import type { LoggedEvent } from "../../src/types.ts";
import { mockResult } from "../fixtures/mock-result.ts";
import { tempDir } from "../helpers.ts";
import { type FakeCall, type FakeResult, fakeQuery } from "./fake-sdk.ts";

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

/** A plan limit in the second trial: the single agent finished it, the pipeline did not. */
async function interrupted() {
  const { dir, file, outputDir } = await setUp();
  const calls: FakeCall[] = [];
  const isSingle = (call: FakeCall) =>
    !/stage of a pipeline/.test(String(call.options.systemPrompt));
  let limited = true;
  fake.query = fakeQuery(
    async (call) => {
      if (isSingle(call) || !limited || calls.filter((c) => !isSingle(c)).length <= 4) {
        return { costUsd: limited ? 0.1 : 0.3 };
      }
      const rate_limit_info = { status: "rejected" };
      return { hang: true, messages: [{ type: "rate_limit_event", rate_limit_info }] };
    },
    calls,
    PLAN,
  );
  const config = loadConfig(
    { architectures: ["single", "pipeline"], outputDir, repeat: 3, parallel: false, maxTurns: 40 },
    {},
    dir,
  );
  // In sequence, the second trial starts with the pipeline, so nothing of it is left.
  expect(await runCommand(file, { config, tui: false })).toBe(130);
  limited = false;
  calls.length = 0;
  const [id = ""] = await fs.readdir(outputDir);
  const resultFile = path.join(outputDir, id, "result.json");
  const resume = () => resumeCommand(id, { settings: { outputDir }, tui: false });
  // Leaves out the check for credentials, which sends no prompt.
  const agentCalls = () => calls.filter((c) => typeof c.prompt === "string");
  return { dir, file, id, outputDir, resultFile, resume, agentCalls };
}

test("resume runs only what is missing, and adds it to the same run", async () => {
  const { id, outputDir, resultFile, resume, agentCalls } = await interrupted();
  expect(printed).toContain("Finish it with: splitbench resume");
  const before = readResult(resultFile);
  expect(before.stopped).toMatch(/usage limit/);
  const kept = before.results.single?.trials[0];
  expect(kept?.status).toBe("success");

  printed = "";
  expect(await resume()).toBe(0);
  // Two trials of one agent and two of four stages.
  expect(agentCalls()).toHaveLength(10);
  expect(agentCalls()[0]?.options.maxTurns).toBe(40);
  expect(await fs.readdir(outputDir)).toEqual([id]);
  const after = readResult(resultFile);
  expect(after.stopped).toBeUndefined();
  expect(after).toMatchObject({ run_id: id, timestamp: before.timestamp, repeat: 3 });
  expect(after.resumed).toHaveLength(1);
  expect(after.results.single?.trials[0]).toEqual(kept);
  for (const r of Object.values(after.results)) {
    expect(r.trials.map((t) => [t.trial, t.status])).toEqual([
      [1, "success"],
      [2, "success"],
      [3, "success"],
    ]);
  }
  expect(printed).toContain("compare latencies with care");
  expect(printed).not.toContain("Trial 1");

  // The log reads like one run, without the attempt that was cut off.
  const events = readEventLog(path.join(outputDir, id, "events.jsonl"));
  expect(events.map((e) => e.at)).toEqual(events.map((e) => e.at).toSorted((a, b) => a - b));
  expect(events.filter((e) => e.type === "done")).toHaveLength(1);
  const ends = events.filter((e) => e.type === "arch" && e.event.type === "end");
  expect(ends).toHaveLength(6);

  await expect(resume()).rejects.toThrow(/Nothing to resume/);
});

test("resume refuses when the project or the test case has changed", async () => {
  const { dir, file, resultFile, resume, agentCalls } = await interrupted();
  const before = await fs.readFile(resultFile, "utf8");
  await fs.writeFile(path.join(dir, "app", "a.txt"), "different");
  await expect(resume()).rejects.toThrow(/project in .* has changed/);
  await fs.writeFile(path.join(dir, "app", "a.txt"), "a");
  const changed = (await fs.readFile(file, "utf8")).replace("Do it", "Do it well");
  await fs.writeFile(file, changed);
  await expect(resume()).rejects.toThrow(/demo has changed/);
  expect(agentCalls()).toHaveLength(0);
  expect(await fs.readFile(resultFile, "utf8")).toBe(before);
});

test("a run keeps its limits: hitting its own is a result, not an interruption", async () => {
  const { file, config, outputDir } = await setUp({ turns: 9 });
  await runCommand(file, { config: { ...config, maxTurns: 2 }, tui: false });
  const [id = ""] = await fs.readdir(outputDir);
  expect(printed).toContain("Hit turn limit");
  expect(printed).not.toContain("splitbench resume");
  await expect(resumeCommand(id, { settings: { outputDir }, tui: false })).rejects.toThrow(
    /Nothing to resume/,
  );
});

test("the live view of a resumed run starts with what was already there", async () => {
  const { id, outputDir } = await interrupted();
  const seen: LoggedEvent[] = [];
  const open = vi.fn(() => ({
    store: { dispatch: (e: LoggedEvent) => seen.push(e) },
    finish: async () => "quit",
    close: () => {},
  }));
  fake.openUi = open;
  await resumeCommand(id, { settings: { outputDir }, tui: true });
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ canRerun: false }));
  expect(seen[0]?.type).toBe("run");
  const state = seen.reduce(reduceRun, EMPTY_RUN);
  expect(state.metrics.map((m) => m.status)).toEqual(["success", "success"]);
  expect(seen).toEqual(readEventLog(path.join(outputDir, id, "events.jsonl")));
});

test("resume --failed repeats a crash, which is otherwise kept", async () => {
  const { file, config, outputDir } = await setUp({ throws: "connection lost" });
  await runCommand(file, { config, tui: false });
  expect(printed).toContain("Cost limit: $2.00 per trial, $2.00 for all 1.");
  expect(printed).toMatch(/Repeat what failed with: splitbench resume .* --failed/);
  const [id = ""] = await fs.readdir(outputDir);
  const resume = (retryFailed: boolean) =>
    resumeCommand(id, { settings: { outputDir }, tui: false, retryFailed });
  await expect(resume(false)).rejects.toThrow(/Pass --failed/);

  fake.query = fakeQuery(() => ({}), [], PLAN);
  expect(await resume(true)).toBe(0);
  const { results } = readResult(path.join(outputDir, id, "result.json"));
  expect(results.single?.trials.map((t) => t.status)).toEqual(["success"]);
  await expect(resume(true)).rejects.toThrow(/Nothing to resume/);
});

test("only a second, separate Ctrl+C gives up on the grading", async () => {
  const { dir, file, config } = await setUp();
  const definition = JSON.parse(await fs.readFile(file, "utf8"));
  definition.test_command = `node -e "setTimeout(() => {}, 60000)"`;
  definition.rubric.criteria = [{ name: "a", description: "", points: 1, check: "test" }];
  await fs.writeFile(file, JSON.stringify(definition));

  const output = path.join(dir, "result.json");
  const clock = vi.spyOn(Date, "now");
  onTestFinished(() => clock.mockRestore());
  let grading: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    grading = resolve;
  });
  fake.openUi = () => ({
    store: {
      dispatch: (e: LoggedEvent) => e.type === "arch" && e.event.type === "grading" && grading(),
    },
    finish: async () => "quit",
    close: () => {},
  });
  let done = false;
  const run = runCommand(file, { config, tui: true, output }).finally(() => {
    done = true;
  });
  await started;
  const at = Date.now();
  clock.mockReturnValue(at);
  process.emit("SIGINT");
  process.emit("SIGINT");
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(done).toBe(false);
  clock.mockReturnValue(at + 1500);
  process.emit("SIGINT");
  expect(await run).toBe(130);
  expect(readResult(output).results.single?.trials[0]?.rubric_scores).toEqual({});
}, 20_000);

test("report writes a page that stands on its own", async () => {
  const { file, config, outputDir } = await setUp();
  await runCommand(file, { config, tui: false });
  const [id = ""] = await fs.readdir(outputDir);
  await fs.writeFile(
    path.join(outputDir, id, "single-1.diff"),
    "diff --git a/a b/a\n@@ -1 +1 @@\n-old\n+<script>alert(1)</script>\n",
  );
  reportCommand(id, { outputDir });
  const page = await fs.readFile(path.join(outputDir, id, "report.html"), "utf8");
  expect(printed).toContain("report.html");
  expect(page).toMatch(/^<!doctype html>/);
  expect(page).toContain("demo: Demo");
  expect(page).toContain(".best > *");
  expect(page).toContain("1 file: +1 -1");
  expect(page).toContain("&lt;script&gt;alert(1)");
  expect(page).not.toMatch(/<script|<link|src=|url\(/);

  const elsewhere = path.join(outputDir, "shared", "run.html");
  reportCommand(id, { outputDir, output: elsewhere });
  expect(await fs.readFile(elsewhere, "utf8")).toBe(page);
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
    [["resume", "run-1", "--dir", dir], /Nothing to resume/],
  ] as const) {
    const { exitCode, stderr } = await cli(...args);
    expect(exitCode, args.join(" ")).toBe(1);
    expect(stderr).toMatch(message);
    expect(stderr).not.toMatch(/^\s+at /m);
  }
});
