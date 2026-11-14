import { CREDENTIAL_LABELS, detectCredential } from "../auth.ts";
import type { Config } from "../config.ts";
import { loadTestCase } from "../eval/rubric.ts";
import { displayPath } from "../output/format.ts";
import { writeResult } from "../output/json-writer.ts";
import { plainReporter } from "../output/plain.ts";
import { textReport } from "../output/report.ts";
import { assertSandboxAvailable } from "../runner/isolation.ts";
import { type Benchmark, runBenchmark } from "../runner/task-runner.ts";
import { Stop } from "../sdk/query-wrapper.ts";
import { openUi } from "../tui/render.tsx";

export interface RunOptions {
  config: Config;
  tui: boolean;
  /** Also write the result JSON here. */
  output?: string;
}

/** Returns the exit code. */
export async function runCommand(name: string, options: RunOptions): Promise<number> {
  const { config, output } = options;
  const testCase = loadTestCase(name);
  await assertSandboxAvailable();
  const credential = await detectCredential(config.auth);
  const both = credential === "api_key" && config.auth === "auto";
  const using = `Using ${CREDENTIAL_LABELS[credential]}${both ? " from the environment. Pass --auth plan to use your Claude plan instead" : ""}.`;

  let benchmark: Benchmark;
  while (true) {
    const controller = new AbortController();
    const stop = () => controller.abort(new Stop("cancelled", "Cancelled"));
    for (const name of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(name, stop);
    const request = { testCase, config, credential, signal: controller.signal };
    let again = false;
    try {
      if (options.tui) {
        const ui = openUi({ onStop: stop, canRerun: true });
        try {
          benchmark = await runBenchmark({ ...request, onEvent: ui.store.dispatch });
          // Someone who quit midway wants out, not a results screen.
          again = !controller.signal.aborted && (await ui.finish(benchmark)) === "rerun";
        } finally {
          ui.close();
        }
      } else {
        console.error(using);
        const report = plainReporter(config.verbose, (line) => console.error(line));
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
  if (result.stopped) return 130;
  return Object.values(result.results).some((r) => r.successes > 0) ? 0 : 1;
}
