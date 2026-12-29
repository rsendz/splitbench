#!/usr/bin/env node
import { Command, InvalidArgumentError, Option } from "commander";
import { initCommand } from "./commands/init.ts";
import { replayCommand } from "./commands/replay.ts";
import { reportCommand } from "./commands/report.ts";
import { resumeCommand } from "./commands/resume.ts";
import { runCommand } from "./commands/run.ts";
import { loadConfig, parseSettings, type Settings, UserError } from "./config.ts";
import { builtInCases } from "./eval/rubric.ts";
import { formatCost } from "./output/format.ts";
import { listRuns, readResult, resolveRun } from "./output/json-writer.ts";
import { compareReport } from "./output/report.ts";
import { VERSION } from "./paths.ts";
import { Stop } from "./sdk/query-wrapper.ts";
import { ARCHITECTURE_LABELS, EFFORTS } from "./types.ts";

const program = new Command("splitbench")
  .description("Run one coding task through four agent architectures and compare the results.")
  .version(VERSION, "-v, --version");

const positive = (value: string) => {
  const number = Number(value);
  if (!(number > 0)) throw new InvalidArgumentError("Expected a number above 0.");
  return number;
};

const OVERAGE = "keep going when a Claude plan starts billing extra usage";
const authOption = () =>
  new Option("--auth <source>", "credential to use").choices(["auto", "plan", "api-key"]);
const outputDir = () => new Option("--dir <path>", "where results are kept");

program
  .command("run")
  .description("run a built-in test case, or one of your own from a JSON file")
  .argument("<test-case>", 'a name from "splitbench list", or a path')
  .option("-a, --arch <list>", "architectures to run: single,pipeline,fan-out,hierarchical")
  .option("-m, --model <model>", "model for every agent (default: claude-sonnet-5-6)")
  .addOption(
    new Option("-e, --effort <level>", "effort for every agent (default: high)").choices(EFFORTS),
  )
  .option("-b, --budget <usd>", "budget per architecture", positive)
  .option("-t, --max-turns <n>", "turns per architecture (default: set by the test case)", positive)
  .option("--timeout <seconds>", "time per architecture", positive)
  .option("-n, --repeat <n>", "run everything n times and report the spread", positive)
  .option("--sequential", "one architecture at a time, for cleaner latency numbers")
  .option("--pipeline-retry", "send the work back once if the pipeline's verifier rejects it")
  .option("--judge", "let a model score the criteria that call for judgment")
  .addOption(authOption())
  .option("--allow-overage", OVERAGE)
  .option("--no-tui", "print plain lines instead of the live view")
  .option("-o, --output <file>", "also write the result JSON to this file")
  .addOption(outputDir())
  .option("--keep", "keep the agents' working copies")
  .option("--verbose", "print every tool call (with --no-tui)")
  .action(async (testCase: string, flags) => {
    const settings: Settings = parseSettings(
      {
        architectures: flags.arch?.split(","),
        model: flags.model,
        effort: flags.effort,
        maxBudgetUsd: flags.budget,
        maxTurns: flags.maxTurns,
        timeoutSeconds: flags.timeout,
        repeat: flags.repeat,
        parallel: flags.sequential ? false : undefined,
        judge: flags.judge,
        pipelineRetry: flags.pipelineRetry,
        auth: flags.auth,
        allowOverage: flags.allowOverage,
        outputDir: flags.dir,
        keepWorkspaces: flags.keep,
        verbose: flags.verbose,
      },
      "options",
    );
    process.exitCode = await runCommand(testCase, {
      config: loadConfig(settings),
      tui: flags.tui && isInteractive(),
      output: flags.output,
    });
  });

program
  .command("resume")
  .description("finish a run that was cancelled or hit a plan limit, with its own settings")
  .argument("<run>", "a run id or directory")
  .option("--failed", "also repeat trials that crashed, were not judged, or slept")
  .addOption(authOption())
  .option("--allow-overage", OVERAGE)
  .option("--no-tui", "print plain lines instead of the live view")
  .option("-o, --output <file>", "also write the result JSON to this file")
  .addOption(outputDir())
  .option("--keep", "keep the agents' working copies")
  .option("--verbose", "print every tool call (with --no-tui)")
  .action(async (run: string, flags) => {
    process.exitCode = await resumeCommand(run, {
      retryFailed: flags.failed,
      settings: {
        auth: flags.auth,
        allowOverage: flags.allowOverage,
        outputDir: flags.dir,
        keepWorkspaces: flags.keep,
        verbose: flags.verbose,
      },
      tui: flags.tui && isInteractive(),
      output: flags.output,
    });
  });

program
  .command("list")
  .description("list the built-in test cases")
  .action(() => {
    const cases = builtInCases();
    const width = Math.max(...cases.map((c) => c.name.length));
    for (const c of cases) console.log(`${c.name.padEnd(width)}  ${c.description}`);
  });

program
  .command("init")
  .description("create a test case by answering a few questions")
  .action(initCommand);

program
  .command("history")
  .description("list past runs, newest first")
  .addOption(outputDir())
  .action((flags) => {
    const directory = loadConfig({ outputDir: flags.dir }).outputDir;
    const runs = listRuns(directory);
    if (runs.length === 0) console.log(`No runs in ${directory} yet.`);
    for (const { result } of runs) {
      const { overall } = result.winner;
      const best = overall && result.results[overall];
      const outcome = best
        ? `${ARCHITECTURE_LABELS[overall]} ${best.score.toFixed(1)}/10 ${formatCost(best.cost_usd)}`
        : (result.stopped ?? "no winner");
      console.log(
        `${result.run_id}  ${result.task.padEnd(24)}  ${result.model.padEnd(18)}  ${outcome}`,
      );
    }
  });

program
  .command("compare")
  .description("compare two runs")
  .argument("<before>", "a run id or result file")
  .argument("<after>", "a run id or result file")
  .addOption(outputDir())
  .action((before: string, after: string, flags) => {
    const directory = loadConfig({ outputDir: flags.dir }).outputDir;
    const [a, b] = [before, after].map((run) => readResult(resolveRun(run, directory)));
    if (a && b) console.log(compareReport(a, b));
  });

program
  .command("replay")
  .description("play a past run back in the live view, without spending anything")
  .argument("<run>", "a run id or directory")
  .option("-s, --speed <x>", "playback speed", positive, 1)
  .option("--no-tui", "print plain lines instead")
  .addOption(outputDir())
  .action(async (run: string, flags) => {
    await replayCommand(run, {
      outputDir: loadConfig({ outputDir: flags.dir }).outputDir,
      speed: flags.speed,
      tui: flags.tui && isInteractive(),
    });
  });

program
  .command("report")
  .description("write a run as a web page to share, in one file")
  .argument("<run>", "a run id or directory")
  .option("-o, --output <file>", "where to write it (default: report.html in the run's directory)")
  .addOption(outputDir())
  .action((run: string, flags) => {
    reportCommand(run, {
      outputDir: loadConfig({ outputDir: flags.dir }).outputDir,
      output: flags.output,
    });
  });

function isInteractive(): boolean {
  return Boolean(process.stdout.isTTY && process.stdin.isTTY && !process.env.CI);
}

try {
  await program.parseAsync();
} catch (error) {
  // Inquirer throws this on Ctrl+C.
  if ((error as Error).name === "ExitPromptError") process.exit(130);
  if (error instanceof Stop) process.exit(130);
  if (!(error instanceof UserError)) throw error;
  console.error(error.message);
  process.exit(1);
}
