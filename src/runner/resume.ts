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
function isFinished(trial: TrialResult): boolean {
  return (
    trial.status !== "cancelled" &&
    trial.status !== "rate_limited" &&
    Object.keys(trial.rubric_scores).length > 0
  );
}

function finishedTrials({ results }: BenchmarkResult): Previous["trials"] {
  const entries = Object.entries(results) as [ArchitectureId, { trials: TrialResult[] }][];
  return new Map(entries.map(([id, { trials }]) => [id, trials.filter(isFinished)]));
}

/** How many trials `splitbench resume` would run. */
export function missingTrials(result: BenchmarkResult): number {
  if (!result.stopped) return 0;
  const counts = [...finishedTrials(result).values()].map((trials) => trials.length);
  return counts.reduce((missing, count) => missing + result.repeat - count, 0);
}

export function loadPrevious(resultFile: string): Previous {
  const directory = path.dirname(path.resolve(resultFile));
  if (!fs.existsSync(resultFile)) {
    throw new UserError(`${directory} has no saved result to continue from. Start a new run.`);
  }
  const result = readResult(resultFile);
  if (missingTrials(result) === 0) {
    throw new UserError(`Nothing to resume: every trial of ${result.run_id} has finished.`);
  }
  const trials = finishedTrials(result);
  let trial = 1;
  const events = readEventLog(path.join(directory, EVENTS_FILE)).filter((entry) => {
    if (entry.type === "trial") trial = entry.trial;
    if (entry.type === "arch") return trials.get(entry.arch)?.some((t) => t.trial === trial);
    return entry.type === "run" || entry.type === "trial";
  });
  return { directory, result, trials, events };
}
