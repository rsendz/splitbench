import fs from "node:fs/promises";
import path from "node:path";
import { type Config, UserError } from "../config.ts";
import { grade } from "../eval/engine.ts";
import { judge } from "../eval/judge.ts";
import { fingerprint, reference, type TestCase } from "../eval/rubric.ts";
import { pickWinners, summarize } from "../metrics/aggregator.ts";
import {
  type ArchitectureMetrics,
  applyEvent,
  isEstimate,
  newMetrics,
  stageCosts,
  usageOf,
} from "../metrics/collector.ts";
import type { BenchmarkResult, TrialResult } from "../metrics/types.ts";
import { EventLog } from "../output/event-log.ts";
import { formatDuration } from "../output/format.ts";
import { EVENTS_FILE, RESULT_FILE, writeResult } from "../output/json-writer.ts";
import { PACKAGE_ROOT, realPath, VERSION } from "../paths.ts";
import { agentEnv } from "../sdk/env.ts";
import { Allowance, callAgent, type Session, Stop } from "../sdk/query-wrapper.ts";
import { benchmarkTools } from "../sdk/tools.ts";
import {
  type ArchitectureEvent,
  type ArchitectureId,
  type Credential,
  type LoggedEvent,
  type RunStatus,
  tokensIn,
  totalTokens,
} from "../types.ts";
import { runFanOut } from "./architecture/fan-out.ts";
import { runHierarchical } from "./architecture/hierarchical.ts";
import { runPipeline } from "./architecture/pipeline.ts";
import { runSingle } from "./architecture/single.ts";
import type { ArchitectureRunner } from "./architecture/types.ts";
import type { Boundary } from "./isolation.ts";
import type { Previous } from "./resume.ts";
import { getDiff, RunRoot, type Workspace } from "./sandbox.ts";
import { keepAwake, SleepWatch } from "./sleep.ts";

const RUNNERS: Record<ArchitectureId, ArchitectureRunner> = {
  single: runSingle,
  pipeline: runPipeline,
  fan_out: runFanOut,
  hierarchical: runHierarchical,
};

const JUDGE_BUDGET_USD = 1;

/** The most the given number of trials should cost. A last turn can go a little over. */
export function costLimit(testCase: TestCase, config: Config, trials: number): number {
  const each = config.maxBudgetUsd ?? testCase.max_budget_usd;
  const judged = config.judge && testCase.rubric.criteria.some((c) => c.check === "judge");
  return (each + (judged ? JUDGE_BUDGET_USD : 0)) * trials;
}

const JUDGE_TURNS = 30;

export interface BenchmarkOptions {
  testCase: TestCase;
  config: Config;
  credential: Credential;
  onEvent: (entry: LoggedEvent) => void;
  signal: AbortSignal;
  /** After `signal`, finished work is still graded. This skips that too. */
  force?: AbortSignal;
  /** Adds what is missing to this run instead of starting a new one. */
  previous?: Previous;
}

export interface Benchmark {
  result: BenchmarkResult;
  directory: string;
}

export async function runBenchmark(options: BenchmarkOptions): Promise<Benchmark> {
  const { testCase, config, credential, signal, previous } = options;
  const started = new Date();
  // Now, because the files could be edited during the run.
  const sha256 = fingerprint(testCase);
  const runId = previous?.result.run_id ?? newRunId(started);
  const directory = previous?.directory ?? path.resolve(config.outputDir, runId);
  await fs.mkdir(directory, { recursive: true });
  const log = new EventLog(path.join(directory, EVENTS_FILE));
  for (const entry of previous?.events ?? []) log.write(entry);
  const root = await RunRoot.create();

  // Aborted by the user, or by the first architecture to hit the plan's limit.
  const everything = new AbortController();
  const onAbort = () => everything.abort(signal.reason);
  if (signal.aborted) onAbort();
  signal.addEventListener("abort", onAbort, { once: true });

  const send = (entry: LoggedEvent) => {
    log.write(entry);
    options.onEvent(entry);
  };
  // A resumed run carries on where its log ends, as if no time had passed.
  const before = previous?.events.at(-1)?.at ?? 0;
  const now = () => before + Date.now() - started.getTime();
  const letSleep = keepAwake();
  const sleep = new SleepWatch((ms) =>
    send({
      at: now(),
      type: "notice",
      message: `The computer slept for ${formatDuration(ms)}. Do not trust results from this trial`,
    }),
  );
  const maxTurns = config.maxTurns ?? testCase.max_turns;
  const maxBudgetUsd = config.maxBudgetUsd ?? testCase.max_budget_usd;
  const timeoutSeconds = config.timeoutSeconds ?? testCase.timeout_seconds;
  const run = new BenchmarkRun({
    ...options,
    root,
    directory,
    everything,
    now,
    send,
    sleep,
    maxTurns,
    maxBudgetUsd,
    timeoutSeconds,
  });

  try {
    if (!previous) {
      send({
        at: now(),
        type: "run",
        info: {
          runId,
          task: testCase.name,
          description: testCase.description,
          model: config.model,
          effort: config.effort,
          credential,
          architectures: config.architectures,
          maxTurns,
          maxBudgetUsd,
          repeat: config.repeat,
          parallel: config.parallel,
        },
      });
    }
    const trials = await run.all();
    const results = Object.fromEntries(
      config.architectures.map((id) => [id, summarize(trials.get(id) ?? [])]),
    );
    const judged = config.judge && testCase.rubric.criteria.some((c) => c.check === "judge");
    const result: BenchmarkResult = {
      format: 1,
      run_id: runId,
      timestamp: previous?.result.timestamp ?? started.toISOString(),
      splitbench_version: previous?.result.splitbench_version ?? VERSION,
      task: testCase.name,
      description: testCase.description,
      model: run.model ?? config.model,
      effort: config.effort,
      credential,
      parallel: config.parallel,
      repeat: config.repeat,
      max_turns: maxTurns,
      max_budget_usd: maxBudgetUsd,
      judged,
      judge_cost_usd: (previous?.result.judge_cost_usd ?? 0) + run.judgeCostUsd,
      pipeline_retry: config.pipelineRetry && config.architectures.includes("pipeline"),
      rubric_points: Object.fromEntries(testCase.rubric.criteria.map((c) => [c.name, c.points])),
      timeout_seconds: timeoutSeconds,
      test_case: { path: reference(testCase), sha256 },
      project_tree: run.projectTree,
      resumed: previous && [
        ...(previous.result.resumed ?? []),
        { timestamp: started.toISOString(), splitbench_version: VERSION },
      ],
      stopped: everything.signal.aborted ? stopFrom(everything.signal.reason).message : undefined,
      results,
      winner: pickWinners(results),
    };
    writeResult(path.join(directory, RESULT_FILE), result);
    send({ at: now(), type: "done" });
    return { result, directory };
  } finally {
    signal.removeEventListener("abort", onAbort);
    sleep.stop();
    letSleep();
    log.close();
    if (config.keepWorkspaces)
      options.onEvent({ at: now(), type: "notice", message: `Workspaces kept in ${root.dir}` });
    else await root.remove();
  }
}

interface RunOptions extends BenchmarkOptions {
  root: RunRoot;
  directory: string;
  everything: AbortController;
  now: () => number;
  send: (entry: LoggedEvent) => void;
  sleep: SleepWatch;
  maxTurns: number;
  maxBudgetUsd: number;
  timeoutSeconds: number;
}

type Grader = () => Promise<TrialResult>;

class BenchmarkRun {
  judgeCostUsd = 0;
  /** The full model id, once an agent has reported it. */
  model: string | undefined;
  projectTree: string | undefined;

  constructor(private readonly options: RunOptions) {}

  async all(): Promise<Map<ArchitectureId, TrialResult[]>> {
    const { testCase, config, root, everything, send, now, previous } = this.options;
    const results = new Map<ArchitectureId, TrialResult[]>(
      config.architectures.map((id) => [id, [...(previous?.trials.get(id) ?? [])]]),
    );
    const { targetDir, setup } = testCase;
    const base = await root.prepare(targetDir, setup, everything.signal);
    const expected = previous?.result.project_tree;
    if (expected && expected !== base.tree) {
      throw new UserError(
        `The project in ${targetDir} has changed since this run, so its results could not be compared. Start a new run.`,
      );
    }
    this.projectTree = base.tree;

    for (let trial = 1; trial <= config.repeat; trial++) {
      if (trial > 1 && everything.signal.aborted) break;
      const isMissing = (id: ArchitectureId) => !results.get(id)?.some((t) => t.trial === trial);
      const architectures = config.architectures.filter(isMissing);
      if (architectures.length === 0) continue;
      send({ at: now(), type: "trial", trial, ...(previous && { architectures }) });
      const record = async (grade: () => Promise<TrialResult>, id: ArchitectureId) => {
        results.get(id)?.push(await grade());
      };
      if (config.parallel) {
        // Grading runs test suites, which would slow down agents that are still working.
        const graders = await Promise.all(architectures.map((id) => this.trial(id, trial, base)));
        await Promise.all(architectures.map((id, i) => record(graders[i] as Grader, id)));
      } else {
        // Start with a different one each time, so none always goes first.
        const shift = (trial - 1) % architectures.length;
        for (const id of [...architectures.slice(shift), ...architectures.slice(0, shift)]) {
          await record(await this.trial(id, trial, base), id);
        }
      }
    }
    for (const trials of results.values()) trials.sort((a, b) => a.trial - b.trial);
    return results;
  }

  /** Runs one architecture and returns the function that grades it. */
  private async trial(id: ArchitectureId, trial: number, base: Workspace): Promise<Grader> {
    const { root, directory, signal, send, sleep, now, testCase } = this.options;
    const { force = new AbortController().signal } = this.options;
    const name = `${id}-${trial}`;
    let metrics: ArchitectureMetrics = newMetrics(id);
    const emit = (event: ArchitectureEvent) => {
      const at = now();
      metrics = applyEvent(metrics, event, at);
      send({ at, type: "arch", arch: id, event });
    };

    const workspace = await root.clone(base, name);
    const sleptBefore = sleep.sleptMs();
    emit({ type: "start" });
    const { status, error } = await this.runArchitecture(id, name, workspace, emit);
    emit({ type: "end", status, error });
    this.model = metrics.model ?? this.model;

    return async () => {
      const diff = await getDiff(workspace);
      const diffFile = `${name}.diff`;
      await fs.writeFile(path.join(directory, diffFile), diff);

      // Stopped runs are graded too: how far it got before the limit is worth knowing.
      let score = 0;
      let judgeError: string | undefined;
      let criteria: { name: string; points: number; detail: string }[] = [];
      // Checks cost nothing, so neither a plan limit nor cancelling stops them. The judge fails
      // then, which only leaves its criteria out. Cancelled work is not worth the wait.
      if (!force.aborted && !(signal.aborted && status === "cancelled")) {
        emit({ type: "grading" });
        try {
          const graded = await grade({
            testCase,
            workspace,
            root,
            name,
            signal: force,
            judge: this.judgeFor(name, diff),
          });
          ({ score, criteria, judgeError } = graded);
          emit({ type: "graded", score });
        } catch (reason) {
          if (!force.aborted) throw reason;
        }
      }

      const usage = usageOf(metrics);
      const sleptMs = sleep.sleptMs() - sleptBefore;
      return {
        trial,
        status,
        error,
        score,
        cost_usd: usage.costUsd,
        estimated: isEstimate(metrics),
        stages: stageCosts(metrics),
        latency_seconds: ((metrics.endedAt ?? 0) - (metrics.startedAt ?? 0)) / 1000,
        total_tokens: totalTokens(usage),
        input_tokens: tokensIn(usage),
        cache_read_tokens: usage.cacheReadTokens,
        cache_write_tokens: usage.cacheWriteTokens,
        output_tokens: usage.outputTokens,
        turns: metrics.turns,
        subagents: metrics.subagents,
        tool_calls: metrics.toolCalls,
        rubric_scores: Object.fromEntries(criteria.map((c) => [c.name, c.points])),
        rubric_details: Object.fromEntries(criteria.map((c) => [c.name, c.detail])),
        judge_error: judgeError,
        slept_seconds: sleptMs > 0 ? sleptMs / 1000 : undefined,
        diff_file: diffFile,
      };
    };
  }

  private async runArchitecture(
    id: ArchitectureId,
    name: string,
    workspace: Workspace,
    emit: (event: ArchitectureEvent) => void,
  ): Promise<{ status: RunStatus; error?: string }> {
    const { testCase, root, everything, maxTurns, maxBudgetUsd, timeoutSeconds } = this.options;
    const controller = new AbortController();
    const onAbort = () => controller.abort(everything.signal.reason);
    if (everything.signal.aborted) onAbort();
    everything.signal.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(
      () => controller.abort(new Stop("timeout", `Ran out of time after ${timeoutSeconds}s`)),
      timeoutSeconds * 1000,
    );
    const allowance = new Allowance(maxTurns, maxBudgetUsd);
    const callIn = (target: Workspace) => {
      const session = this.session(target, allowance, controller.signal, emit);
      return <T>(call: Parameters<typeof callAgent<T>>[1]) => callAgent<T>(session, call);
    };
    try {
      await RUNNERS[id]({
        task: testCase.task_prompt,
        workspace,
        emit,
        call: callIn(workspace),
        fork: async (label) => {
          const copy = await root.clone(workspace, `${name}-${label}`);
          return { workspace: copy, call: callIn(copy) };
        },
        remainingUsd: () => allowance.remainingUsd,
        pipelineRetry: this.options.config.pipelineRetry,
      });
      return { status: "success" };
    } catch (error) {
      if (error instanceof Stop) return { status: error.status, error: error.message };
      return { status: "error", error: (error as Error).message };
    } finally {
      clearTimeout(timer);
      everything.signal.removeEventListener("abort", onAbort);
    }
  }

  private session(
    workspace: Workspace,
    allowance: Allowance,
    signal: AbortSignal,
    emit: Session["emit"],
  ): Session {
    const { config, testCase, root, everything } = this.options;
    const boundary: Boundary = {
      workspace: workspace.dir,
      runRoot: root.dir,
      hidden: hiddenPaths(testCase, config.outputDir),
    };
    return {
      model: config.model,
      effort: config.effort,
      env: agentEnv({ usePlan: config.auth === "plan" }),
      boundary,
      allowance,
      tools: benchmarkTools(workspace, boundary, testCase.test_command, signal),
      signal,
      allowOverage: config.allowOverage,
      emit,
      onUsageLimit: (stop) => everything.abort(stop),
    };
  }

  private judgeFor(name: string, diff: string) {
    const { config, testCase, root, everything } = this.options;
    if (!config.judge) return undefined;
    return async (criteria: Parameters<typeof judge>[3], workspace: Workspace) => {
      const copy = await root.clone(workspace, `${name}-judging`);
      const allowance = new Allowance(JUDGE_TURNS, JUDGE_BUDGET_USD);
      const session = this.session(copy, allowance, everything.signal, () => {});
      try {
        return await judge(
          (call) => callAgent(session, call),
          testCase.task_prompt,
          diff,
          criteria,
        );
      } finally {
        this.judgeCostUsd += allowance.spentUsd;
      }
    };
  }
}

/** Anything that would tell an agent how it is going to be graded. */
function hiddenPaths(testCase: TestCase, outputDir: string): string[] {
  // All of splitbench, because its git history and its README give answers away too.
  const paths = [testCase.file, path.resolve(outputDir), testCase.hiddenTests, PACKAGE_ROOT];
  return paths.filter((p) => p !== undefined).map(realPath);
}

function stopFrom(reason: unknown): Stop {
  return reason instanceof Stop ? reason : new Stop("cancelled", "Cancelled");
}

function newRunId(date: Date): string {
  const stamp = date
    .toISOString()
    .replace(/\.\d+Z$/, "")
    .replace("T", "-")
    .replaceAll(":", "");
  return `run-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
}
