import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { loadConfig, type Settings } from "../../src/config.ts";
import { parseTestCase } from "../../src/eval/rubric.ts";
import { readEventLog } from "../../src/output/event-log.ts";
import { readResult } from "../../src/output/json-writer.ts";
import { PACKAGE_ROOT } from "../../src/paths.ts";
import { runBenchmark } from "../../src/runner/task-runner.ts";
import type { ArchitectureId, LoggedEvent } from "../../src/types.ts";
import { tempDir } from "../helpers.ts";
import { type FakeCall, fakeQuery, type Script } from "./fake-sdk.ts";

const sdk = vi.hoisted(() => ({ query: undefined as unknown }));
vi.mock("@anthropic-ai/claude-agent-sdk", async (original) => ({
  ...(await original<object>()),
  query: (args: unknown) => (sdk.query as (args: unknown) => unknown)(args),
}));

let calls: FakeCall[] = [];
beforeEach(() => {
  calls = [];
});

const roleOf = ({ options }: FakeCall) => {
  const prompt = String(options.systemPrompt);
  const roles: [string, RegExp][] = [
    ["analyzer", /first stage/],
    ["planner", /planning stage/],
    ["implementer", /implementation stage/],
    ["verifier", /last stage/],
    ["splitter", /Split the task/],
    ["worker", /one of several agents/],
    ["merger", /have been merged/],
    ["coordinator", /lead a team/],
    ["judge", /grade a code change/],
  ];
  return roles.find(([, pattern]) => pattern.test(prompt))?.[0] ?? "single";
};

const write = (call: FakeCall, file: string, text: string) =>
  fs.writeFile(path.join(call.options.cwd as string, file), text);

interface Setup extends Settings {
  script: Script;
  signal?: AbortSignal;
  force?: AbortSignal;
  onEvent?: (entry: LoggedEvent) => void;
  criteria?: object[];
}

async function bench(id: ArchitectureId | ArchitectureId[], setup: Setup) {
  const { script, signal, force, onEvent, criteria, ...settings } = setup;
  sdk.query = fakeQuery(script, calls);
  const dir = await tempDir({ "app/a.txt": "a\n", "app/b.txt": "b\n" });
  const testCase = parseTestCase(
    {
      name: "demo",
      description: "Demo",
      task_prompt: "Write done.txt",
      target_dir: "./app",
      rubric: {
        criteria: criteria ?? [
          { name: "done", description: "", points: 1, check: "diff", must_change: ["done.txt"] },
        ],
        total_points: criteria?.length ?? 1,
      },
    },
    path.join(dir, "case.json"),
  );
  const config = loadConfig(
    { architectures: [id].flat(), outputDir: path.join(dir, "results"), ...settings },
    {},
    dir,
  );
  return runBenchmark({
    testCase,
    config,
    credential: "plan",
    onEvent: onEvent ?? (() => {}),
    signal: signal ?? new AbortController().signal,
    force,
  });
}

const leftovers = async () =>
  (await fs.readdir(os.tmpdir())).filter((name) => /^splitbench-(?!test)/.test(name));

test("single: one call, graded, with a readable result and event log", async () => {
  const { result, directory } = await bench("single", {
    script: async (call) => {
      await write(call, "done.txt", "x\n");
      return { turns: 3, costUsd: 0.25 };
    },
  });
  expect(result.results.single).toMatchObject({
    score: 10,
    cost_usd: 0.25,
    turns: 3,
    input_tokens: 115,
    output_tokens: 50,
    total_tokens: 165,
    trials: [{ status: "success", estimated: false }],
  });
  expect(result).toMatchObject({ model: "claude-haiku-5-5", winner: { overall: "single" } });
  expect(readResult(path.join(directory, "result.json"))).toEqual(
    JSON.parse(JSON.stringify(result)),
  );
  expect(readEventLog(path.join(directory, "events.jsonl")).at(-1)?.type).toBe("done");
  expect(await fs.readFile(path.join(directory, "single-1.diff"), "utf8")).toContain("+x");
});

test("every query is cut off from the user's setup and boxed in", async () => {
  await bench(["single", "hierarchical"], { script: () => ({}) });
  for (const { options } of calls) {
    expect(options).toMatchObject({
      settingSources: [],
      strictMcpConfig: true,
      skills: [],
      persistSession: false,
      permissionMode: "dontAsk",
      model: "claude-sonnet-5-6",
      effort: "high",
      sandbox: { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false },
    });
    expect(options.sandbox?.filesystem?.denyRead).toContain(PACKAGE_ROOT);
  }
  const [lead] = calls.filter((c) => roleOf(c) === "coordinator");
  const team = lead?.options.agents ?? {};
  // The session has to allow what the specialists need, without giving it to the coordinator.
  expect(lead?.options.tools).toEqual(expect.arrayContaining(["Agent", "Edit", "Write", "Bash"]));
  expect(lead?.options.agent).toBe("coordinator");
  expect(team.coordinator?.tools).toContain(
    "Agent(code-analyst, implementer, test-writer, reviewer)",
  );
  expect(team.coordinator?.tools).not.toContain("Edit");
  expect(team.implementer?.tools).toContain("Edit");
  for (const agent of Object.values(team)) {
    expect(agent).toMatchObject({ model: "inherit" });
    expect(agent.effort).toBeUndefined();
  }
});

test("pipeline: stages run in order, hand over reports and share one budget", async () => {
  const { result } = await bench("pipeline", {
    maxBudgetUsd: 1,
    script: (call) => ({ text: `${roleOf(call)} report`, costUsd: 0.2, turns: 2 }),
  });
  expect(calls.map(roleOf)).toEqual(["analyzer", "planner", "implementer", "verifier"]);
  expect(calls[1]?.prompt).toContain("analyzer report");
  expect(calls[2]?.prompt).toContain("planner report");
  expect(calls[2]?.prompt).not.toContain("analyzer report");
  expect(calls.map((c) => c.options.maxBudgetUsd?.toFixed(1))).toEqual([
    "1.0",
    "0.8",
    "0.6",
    "0.4",
  ]);
  expect(calls.map((c) => c.options.maxTurns)).toEqual([50, 48, 46, 44]);
  expect(result.results.pipeline).toMatchObject({ turns: 8, cost_usd: 0.8 });
  expect(result.results.pipeline?.stages).toEqual(
    ["analyzer", "planner", "implementer", "verifier"].map((agent) => ({
      agent,
      cost_usd: 0.2,
      estimated: false,
    })),
  );
});

test("fan-out: workers get their own copies and conflicts reach the merger", async () => {
  const subtasks = [1, 2, 3].map((n) => ({ title: `part ${n}`, instructions: `do ${n}` }));
  let worker = 0;
  let merged = "";
  const { result } = await bench("fan_out", {
    script: async (call) => {
      const role = roleOf(call);
      if (role === "splitter") return { output: { subtasks } };
      if (role === "worker") {
        const n = ++worker;
        await write(call, n === 3 ? "b.txt" : "a.txt", `from ${n}\n`);
      }
      if (role === "merger") {
        merged = await fs.readFile(path.join(call.options.cwd as string, "a.txt"), "utf8");
        await write(call, "a.txt", "resolved\n");
        await write(call, "done.txt", "x");
      }
      return {};
    },
  });
  expect(new Set(calls.filter((c) => roleOf(c) === "worker").map((c) => c.options.cwd)).size).toBe(
    3,
  );
  expect(merged).toMatch(/<<<<<<<[\s\S]*>>>>>>>/);
  expect(calls.at(-1)?.prompt).toMatch(/merge conflicts to resolve:\n- a\.txt/);
  expect(result.results.fan_out).toMatchObject({
    score: 10,
    trials: [{ status: "success", subagents: 3 }],
  });
});

test("a run over budget is still graded but cannot win", async () => {
  const { result } = await bench(["single", "pipeline"], {
    script: async (call) => {
      await write(call, "done.txt", "x");
      return roleOf(call) === "single" ? { subtype: "error_max_budget_usd" } : {};
    },
  });
  expect(result.results.single).toMatchObject({
    score: 10,
    trials: [{ status: "budget_exceeded" }],
  });
  expect(result.winner.overall).toBe("pipeline");
});

test("turns are capped across calls, not per call", async () => {
  const { result } = await bench("pipeline", { maxTurns: 5, script: () => ({ turns: 3 }) });
  expect(result.results.pipeline?.trials[0]).toMatchObject({ status: "max_turns" });
  expect(calls).toHaveLength(2);
});

test("a timeout interrupts the agent and keeps the real cost", async () => {
  const { result } = await bench("single", {
    timeoutSeconds: 1,
    script: () => ({ hang: true, costUsd: 0.42 }),
  });
  expect(result.results.single?.trials[0]).toMatchObject({
    status: "timeout",
    cost_usd: 0.42,
    estimated: false,
  });
});

test("one crash does not take the others down", async () => {
  const { result } = await bench(["single", "hierarchical"], {
    script: (call) => (roleOf(call) === "single" ? { throws: "spawn failed" } : {}),
  });
  expect(result.results.single?.trials[0]).toMatchObject({
    status: "error",
    error: "spawn failed",
  });
  expect(result.results.hierarchical?.trials[0]?.status).toBe("success");
});

test.each([
  ["rejected", { status: "rejected", resetsAt: 1_800_000_000 }, /usage limit/],
  ["overage", { status: "allowed", isUsingOverage: true }, /--allow-overage/],
])("a plan limit (%s) stops the whole run", async (_, rate_limit_info, message) => {
  const { result } = await bench(["single", "hierarchical"], {
    repeat: 3,
    script: (call) =>
      roleOf(call) === "single"
        ? { hang: true, messages: [{ type: "rate_limit_event", rate_limit_info }] }
        : { hang: true },
  });
  expect(result.stopped).toMatch(message);
  expect(result.winner.overall).toBeNull();
  for (const r of Object.values(result.results)) {
    expect(r.trials.map((t) => t.status)).toEqual(["rate_limited"]);
  }
});

test("pipeline: with a retry, the verifier can send the work back once", async () => {
  const said: string[] = [];
  const pipeline = async (complete: boolean, pipelineRetry = true) => {
    calls = [];
    const { result } = await bench("pipeline", {
      pipelineRetry,
      onEvent: (e) => {
        if (e.type === "arch" && e.event.type === "text") said.push(e.event.text);
      },
      script: async (call) => {
        const retrying = call.prompt.includes("the verifier found problems");
        if (retrying) await write(call, "done.txt", "x\n");
        return roleOf(call) === "verifier"
          ? { text: "text", output: { complete, report: "done.txt is missing" } }
          : { text: `${roleOf(call)} report` };
      },
    });
    return result;
  };

  const rejected = await pipeline(false);
  const stages = ["analyzer", "planner", "implementer", "verifier"];
  expect(calls.map(roleOf)).toEqual([...stages, "implementer"]);
  expect(calls[3]?.options.outputFormat).toBeDefined();
  expect(calls[4]?.prompt).toContain("done.txt is missing");
  expect(said).toContain("done.txt is missing");
  expect(calls[4]?.prompt).not.toContain("planner report");
  expect(rejected).toMatchObject({ pipeline_retry: true, results: { pipeline: { score: 10 } } });
  expect(rejected.results.pipeline?.stages?.map((s) => s.agent)).toEqual([
    ...stages,
    "implementer-retry",
  ]);

  await pipeline(true);
  expect(calls.map(roleOf)).toEqual(stages);

  // Off by default, and then nothing about the verifier may differ from before.
  const plain = await pipeline(false, false);
  expect(calls.map(roleOf)).toEqual(stages);
  expect(calls[3]?.options.outputFormat).toBeUndefined();
  expect(plain.pipeline_retry).toBe(false);
});

test("hierarchical: the cost is divided between the coordinator and its team", async () => {
  const reply = (id: string, length: number) => ({
    type: "assistant",
    parent_tool_use_id: "tool-1",
    message: {
      id,
      model: "claude-haiku-5-5",
      content: [{ type: "text", text: "x".repeat(length) }],
      usage: { input_tokens: 10 },
    },
  });
  const { result } = await bench("hierarchical", {
    script: () => ({
      costUsd: 0.4,
      messages: [
        {
          type: "system",
          subtype: "task_started",
          tool_use_id: "tool-1",
          subagent_type: "implementer",
        },
        reply("sub-1", 4000),
        reply("sub-1", 8000),
      ],
    }),
  });
  expect(calls[0]?.options.forwardSubagentText).toBe(true);
  const [lead, worker] = result.results.hierarchical?.stages ?? [];
  expect(lead).toMatchObject({ agent: "coordinator", estimated: true });
  expect(worker).toMatchObject({ agent: "implementer", estimated: true });
  expect((lead?.cost_usd ?? 0) + (worker?.cost_usd ?? 0)).toBeCloseTo(0.4);
  // It wrote about three times as much, over both parts of its one turn.
  expect((worker?.cost_usd ?? 0) / (lead?.cost_usd ?? 1)).toBeCloseTo(3, 0);
  expect(result.results.hierarchical?.turns).toBe(2);
});

test("nothing is graded until every agent has stopped", async () => {
  const order: string[] = [];
  await bench(["single", "pipeline"], {
    onEvent: (e) => {
      if (e.type === "arch" && ["end", "grading"].includes(e.event.type)) order.push(e.event.type);
    },
    script: () => ({}),
  });
  expect(order).toEqual(["end", "end", "grading", "grading"]);
});

test("work that finished before a plan limit is still graded", async () => {
  let finished = () => {};
  const singleIsDone = new Promise<void>((resolve) => {
    finished = resolve;
  });
  const { result } = await bench(["single", "hierarchical"], {
    onEvent: (e) => {
      if (e.type === "arch" && e.arch === "single" && e.event.type === "end") finished();
    },
    script: async (call) => {
      if (roleOf(call) === "single") {
        await write(call, "done.txt", "x");
        return {};
      }
      await singleIsDone;
      const rate_limit_info = { status: "rejected" };
      return { hang: true, messages: [{ type: "rate_limit_event", rate_limit_info }] };
    },
  });
  expect(result.stopped).toMatch(/usage limit/);
  expect(result.results.single).toMatchObject({ score: 10, trials: [{ status: "success" }] });
});

test("a failing judge does not lose the run", async () => {
  const { result } = await bench("single", {
    judge: true,
    criteria: [
      { name: "done", description: "", points: 1, check: "diff", must_change: ["done.txt"] },
      { name: "quality", description: "Tidy", points: 1, check: "judge" },
    ],
    script: async (call) => {
      if (roleOf(call) === "judge") return { output: { scores: [] } };
      await write(call, "done.txt", "x");
      return {};
    },
  });
  expect(result.results.single).toMatchObject({
    score: 10,
    rubric_scores: { done: 1 },
    trials: [{ status: "success", judge_error: expect.stringContaining("quality") }],
  });
});

test("a crash midway still counts what it had spent", async () => {
  const { result } = await bench("single", {
    script: () => ({
      messages: [
        {
          type: "assistant",
          parent_tool_use_id: null,
          message: {
            id: "big",
            model: "claude-haiku-5-5",
            content: [],
            usage: { input_tokens: 1e6 },
          },
        },
      ],
      crash: "killed",
    }),
  });
  expect(result.results.single?.trials[0]).toMatchObject({ status: "error", estimated: true });
  expect(result.results.single?.cost_usd).toBeCloseTo(0.1, 2);
});

test("overage goes ahead when allowed", async () => {
  const { result } = await bench("single", {
    allowOverage: true,
    script: () => ({
      messages: [
        { type: "rate_limit_event", rate_limit_info: { status: "allowed", isUsingOverage: true } },
      ],
    }),
  });
  expect(result.results.single?.trials[0]?.status).toBe("success");
});

test("cancelling saves what there is and cleans up", async () => {
  // Other test files create and remove runs in the usual place at the same time.
  vi.stubEnv("TMPDIR", await tempDir());
  onTestFinished(() => void vi.unstubAllEnvs());
  const controller = new AbortController();
  const { result } = await bench(["single", "pipeline"], {
    signal: controller.signal,
    onEvent: (entry) => {
      if (entry.type === "arch" && entry.event.type === "turn") controller.abort();
    },
    script: () => ({ hang: true }),
  });
  expect(result.stopped).toBe("Cancelled");
  expect(result.results.single?.trials[0]?.status).toBe("cancelled");
  expect(await leftovers()).toEqual([]);
});

test.each([
  ["is graded", false],
  ["is dropped if the user insists", true],
])("work that finished before cancelling %s", async (_, insist) => {
  const controller = new AbortController();
  const force = new AbortController();
  const { result } = await bench(["single", "hierarchical"], {
    signal: controller.signal,
    force: force.signal,
    onEvent: (e) => {
      if (e.type !== "arch" || e.arch !== "single" || e.event.type !== "end") return;
      controller.abort();
      if (insist) force.abort();
    },
    script: async (call) => {
      if (roleOf(call) !== "single") return { hang: true };
      await write(call, "done.txt", "x");
      return {};
    },
  });
  expect(result.stopped).toBe("Cancelled");
  expect(result.results.single?.trials[0]).toMatchObject({
    status: "success",
    score: insist ? 0 : 10,
    rubric_scores: insist ? {} : { done: 1 },
  });
  expect(result.results.hierarchical?.trials[0]).toMatchObject({
    status: "cancelled",
    rubric_scores: {},
  });
});

test("repeats rotate who goes first when run in sequence", async () => {
  const order: string[] = [];
  const { result } = await bench(["single", "hierarchical"], {
    repeat: 2,
    parallel: false,
    onEvent: (e) => {
      if (e.type === "arch" && e.event.type === "start") order.push(e.arch);
    },
    script: () => ({}),
  });
  expect(order).toEqual(["single", "hierarchical", "hierarchical", "single"]);
  expect(result.results.single?.trials).toHaveLength(2);
});

test("the judge gives partial points, and its cost is kept apart", async () => {
  const criteria = [
    { name: "done", description: "", points: 1, check: "diff", must_change: ["done.txt"] },
    { name: "quality", description: "Tidy", points: 1, check: "judge" },
  ];
  const script: Script = async (call) => {
    if (roleOf(call) === "judge") {
      return {
        output: { scores: [{ name: "quality", points: 0.5, reason: "ok" }] },
        costUsd: 0.07,
      };
    }
    await write(call, "done.txt", "x");
    return { costUsd: 0.1 };
  };
  const judged = await bench("single", { judge: true, criteria, script });
  expect(judged.result).toMatchObject({ judged: true, judge_cost_usd: 0.07 });
  expect(judged.result.results.single).toMatchObject({ score: 7.5, cost_usd: 0.1 });

  const plain = await bench("single", { criteria, script });
  expect(plain.result.results.single?.score).toBe(10);
});

test("fan-out: work done before a limit counts, without conflict markers", async () => {
  // Neither may use up the shared turns before the other has written its files.
  let waiting = 2;
  let release = () => {};
  const bothWrote = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { result, directory } = await bench("fan_out", {
    maxTurns: 5,
    script: async (call) => {
      if (roleOf(call) === "splitter") {
        const subtask = (title: string) => ({ title, instructions: title });
        return { output: { subtasks: [subtask("one"), subtask("two")] } };
      }
      const first = call.prompt.includes('title="one"');
      await write(call, "a.txt", first ? "one\n" : "two\n");
      await write(call, first ? "done.txt" : "more.txt", "x\n");
      if (--waiting === 0) release();
      await bothWrote;
      return { turns: 9 };
    },
  });
  expect(result.results.fan_out).toMatchObject({ score: 10, trials: [{ status: "max_turns" }] });
  const diff = await fs.readFile(path.join(directory, "fan_out-1.diff"), "utf8");
  expect(diff).toContain("more.txt");
  expect(diff).not.toContain("<<<<<<<");
});

test("the turn limit comes from the test case unless it is given", async () => {
  const { result } = await bench("single", { script: () => ({}) });
  expect(result.max_turns).toBe(50);
  const given = await bench("single", { maxTurns: 7, script: () => ({}) });
  expect(given.result.max_turns).toBe(7);
});

test("fan-out: a worker that uses up its share does not end the others or the merge", async () => {
  const { result } = await bench("fan_out", {
    maxBudgetUsd: 1,
    script: async (call) => {
      if (roleOf(call) === "splitter") {
        const subtask = (title: string) => ({ title, instructions: title });
        return { output: { subtasks: [subtask("one"), subtask("two")] } };
      }
      if (roleOf(call) === "merger") return {};
      const first = call.prompt.includes('title="one"');
      await write(call, first ? "done.txt" : "more.txt", "x\n");
      return first ? { costUsd: 0.4, subtype: "error_max_budget_usd" } : { text: "All good" };
    },
  });
  expect(result.results.fan_out).toMatchObject({ score: 10, trials: [{ status: "success" }] });
  const merger = calls.find((call) => roleOf(call) === "merger");
  expect(merger?.prompt).toMatch(/subtask="one">\nThis agent ran out of budget/);
  expect(merger?.prompt).toContain("All good");
});
