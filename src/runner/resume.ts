import fs from "node:fs";
import path from "node:path";
import { UserError } from "../config.ts";
import type { BenchmarkResult, TrialResult } from "../metrics/types.ts";
import { readEventLog } from "../output/event-log.ts";
import { EVENTS_FILE, readResult } from "../output/json-writer.ts";
import type { ArchitectureId, LoggedEvent } from "../types.ts";

/** An interrupted run, without the trials that were cut off. */
export interface Previous {
  directory: string;
  result: BenchmarkResult;
  trials: Map<ArchitectureId, TrialResult[]>;
  events: LoggedEvent[];
}

/**
 * Hitting its own turn, budget or time limit is a result. Being stopped by the
 * user or by the plan is not, and neither is work that was never graded.
 */
function isFinished(trial: TrialResult, retryFailed: boolean): boolean {
  if (retryFailed && isFailed(trial)) return false;
  return (
    trial.status !== "cancelled" &&
    trial.status !== "rate_limited" &&
    Object.keys(trial.rubric_scores).length > 0
  );
}

/** Finished, but not in a way that says much about the architecture. */
function isFailed(trial: TrialResult): boolean {
  return trial.status === "error" || Boolean(trial.judge_error || trial.slept_seconds);
}

export function failedTrials({ results }: BenchmarkResult): number {
  return Object.values(results).flatMap((r) => r.trials.filter(isFailed)).length;
}

function finishedTrials({ results }: BenchmarkResult, retryFailed: boolean): Previous["trials"] {
  const entries = Object.entries(results) as [ArchitectureId, { trials: TrialResult[] }][];
  return new Map(
    entries.map(([id, { trials }]) => [id, trials.filter((t) => isFinished(t, retryFailed))]),
  );
}

/** How many trials `splitbench resume` would run. */
export function missingTrials(result: BenchmarkResult, retryFailed = false): number {
  if (!result.stopped && !retryFailed) return 0;
  const counts = [...finishedTrials(result, retryFailed).values()].map((trials) => trials.length);
  return counts.reduce((missing, count) => missing + result.repeat - count, 0);
}

export function loadPrevious(resultFile: string, retryFailed = false): Previous {
  const directory = path.dirname(path.resolve(resultFile));
  if (!fs.existsSync(resultFile)) {
    throw new UserError(`${directory} has no saved result to continue from. Start a new run.`);
  }
  const result = readResult(resultFile);
  if (missingTrials(result, retryFailed) === 0) {
    const hint =
      failedTrials(result) > 0 && !retryFailed
        ? " Pass --failed to repeat the ones that failed."
        : "";
    throw new UserError(`Nothing to resume: every trial of ${result.run_id} has finished.${hint}`);
  }
  const trials = finishedTrials(result, retryFailed);
  let trial = 1;
  const events = readEventLog(path.join(directory, EVENTS_FILE)).filter((entry) => {
    if (entry.type === "trial") trial = entry.trial;
    if (entry.type === "arch") return trials.get(entry.arch)?.some((t) => t.trial === trial);
    return entry.type === "run" || entry.type === "trial";
  });
  return { directory, result, trials, events };
}
