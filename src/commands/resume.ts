import path from "node:path";
import { loadConfig, type Settings, UserError } from "../config.ts";
import { fingerprint, loadTestCase } from "../eval/rubric.ts";
import { resolveRun } from "../output/json-writer.ts";
import { loadPrevious } from "../runner/resume.ts";
import type { ArchitectureId } from "../types.ts";
import { benchmarkCommand, type RunOptions } from "./run.ts";

export interface ResumeOptions extends Omit<RunOptions, "config"> {
  /** Also repeats trials that crashed, were not judged, or during which the computer slept. */
  retryFailed?: boolean;
  /** Only what does not affect the results. The rest comes from the run itself. */
  settings: Pick<Settings, "auth" | "allowOverage" | "outputDir" | "keepWorkspaces" | "verbose">;
}

/** Runs what is missing from an interrupted run. Returns the exit code. */
export async function resumeCommand(
  run: string,
  { settings, retryFailed, ...options }: ResumeOptions,
): Promise<number> {
  const config = loadConfig(settings);
  const previous = loadPrevious(resolveRun(run, config.outputDir), retryFailed);
  const { result, directory } = previous;
  // Runs from before 1.4 saved only the name, which is enough for the built-in ones.
  const testCase = loadTestCase(result.test_case?.path ?? result.task);
  if (result.test_case && result.test_case.sha256 !== fingerprint(testCase)) {
    throw new UserError(
      `${result.task} has changed since this run, so its results could not be compared. Start a new run.`,
    );
  }
  return benchmarkCommand(testCase, {
    ...options,
    previous,
    config: {
      ...config,
      model: result.model,
      effort: result.effort,
      architectures: Object.keys(result.results) as ArchitectureId[],
      parallel: result.parallel,
      repeat: result.repeat,
      maxTurns: result.max_turns,
      maxBudgetUsd: result.max_budget_usd,
      timeoutSeconds: result.timeout_seconds,
      judge: result.judged,
      pipelineRetry: result.pipeline_retry ?? false,
      outputDir: path.dirname(directory),
    },
  });
}
