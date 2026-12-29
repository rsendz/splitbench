import { CREDENTIAL_LABELS, detectCredential } from "../auth.ts";
import type { Config } from "../config.ts";
import { loadTestCase, type TestCase } from "../eval/rubric.ts";
import { displayPath, formatCost } from "../output/format.ts";
import { writeResult } from "../output/json-writer.ts";
import { plainReporter } from "../output/plain.ts";
import { textReport } from "../output/report.ts";
import { assertSandboxAvailable } from "../runner/isolation.ts";
import { failedTrials, missingTrials, type Previous } from "../runner/resume.ts";
import { type Benchmark, costLimit, runBenchmark } from "../runner/task-runner.ts";
import { Stop } from "../sdk/query-wrapper.ts";
import { openUi } from "../tui/render.tsx";

/** Under npx, one Ctrl+C can arrive twice: from the terminal and passed on by npm. */
const SAME_KEY_PRESS_MS = 1000;

export interface RunOptions {
  config: Config;
  tui: boolean;
  /** Also write the result JSON here. */
  output?: string;
}

/** Returns the exit code. */
export async function runCommand(name: string, options: RunOptions): Promise<number> {
  return benchmarkCommand(loadTestCase(name), options);
}

/** Also what `splitbench resume` does, with a previous run to add to. */
export async function benchmarkCommand(
  testCase: TestCase,
  options: RunOptions & { previous?: Previous },
): Promise<number> {
  const { config, output, previous } = options;
  await assertSandboxAvailable();
  const credential = await detectCredential(config.auth);
  const both = credential === "api_key" && config.auth === "auto";
  const using = `Using ${CREDENTIAL_LABELS[credential]}${both ? " from the environment. Pass --auth plan to use your Claude plan instead" : ""}.`;

  const finished = [...(previous?.trials.values() ?? [])].flat().length;
  const trials = config.architectures.length * config.repeat - finished;
  const limitUsd = costLimit(testCase, config, trials);
  const limit = `Cost limit: ${formatCost(limitUsd / trials)} per trial, ${formatCost(limitUsd)} for all ${trials}.`;

  let benchmark: Benchmark;
  while (true) {
    const controller = new AbortController();
    const force = new AbortController();
    let stoppedAt = 0;
    const stop = () => {
      const cancelled = new Stop("cancelled", "Cancelled");
      if (!controller.signal.aborted) {
        stoppedAt = Date.now();
        controller.abort(cancelled);
      } else if (Date.now() - stoppedAt > SAME_KEY_PRESS_MS) force.abort(cancelled);
    };
    for (const name of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(name, stop);
    const { signal } = controller;
    const request = { testCase, config, credential, previous, signal, force: force.signal };
    let again = false;
    try {
      if (options.tui) {
        const ui = openUi({ onStop: stop, canRerun: !previous, costLimitUsd: limitUsd });
        try {
          previous?.events.forEach(ui.store.dispatch);
          benchmark = await runBenchmark({ ...request, onEvent: ui.store.dispatch });
          // Someone who quit midway wants out, not a results screen.
          again = !controller.signal.aborted && (await ui.finish(benchmark)) === "rerun";
        } finally {
          ui.close();
        }
      } else {
        console.error(`${using}\n${limit}`);
        const print = (line: string) => console.error(line);
        const report = plainReporter(config.verbose, print, previous?.events);
        benchmark = await runBenchmark({ ...request, onEvent: report });
      }
    } finally {
      for (const name of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
        process.removeListener(name, stop);
    }
    if (!again) break;
  }

  const { result, directory } = benchmark;
  if (output) writeResult(output, result);
  if (options.tui) console.log(`${using}\n`);
  console.log(`${textReport(result)}\n\nSaved to ${displayPath(directory)}`);
  if (missingTrials(result) > 0)
    console.log(`Finish it with: splitbench resume ${displayPath(directory)}`);
  else if (failedTrials(result) > 0)
    console.log(`Repeat what failed with: splitbench resume ${displayPath(directory)} --failed`);
  if (result.stopped) return 130;
  return Object.values(result.results).some((r) => r.successes > 0) ? 0 : 1;
}
