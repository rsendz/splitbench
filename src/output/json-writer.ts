import fs from "node:fs";
import path from "node:path";
import { readJson, UserError } from "../config.ts";
import { pickWinners } from "../metrics/aggregator.ts";
import type { BenchmarkResult } from "../metrics/types.ts";

export const RESULT_FILE = "result.json";
export const EVENTS_FILE = "events.jsonl";

export function writeResult(file: string, result: BenchmarkResult): void {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
}

/** Finds a run by id, by its directory, or by the path of its result file. */
export function resolveRun(nameOrPath: string, outputDir: string): string {
  for (const candidate of [path.join(outputDir, nameOrPath), nameOrPath]) {
    const stat = fs.statSync(candidate, { throwIfNoEntry: false });
    if (stat?.isDirectory()) return path.join(candidate, RESULT_FILE);
    if (stat) return candidate;
  }
  throw new UserError(`No run called "${nameOrPath}" in ${outputDir}`);
}

export function readResult(file: string): BenchmarkResult {
  const value = readJson(file) as Partial<BenchmarkResult> | null;
  if (value?.format !== 1 || !value.results || !value.run_id) {
    throw new UserError(`${file} is not a splitbench result file`);
  }
  // Decided again, so that old runs follow the same rules as new ones.
  return { ...value, winner: pickWinners(value.results) } as BenchmarkResult;
}

/** Newest first. Runs that never finished have no result file and are skipped. */
export function listRuns(outputDir: string): { file: string; result: BenchmarkResult }[] {
  if (!fs.existsSync(outputDir)) return [];
  return fs
    .readdirSync(outputDir)
    .map((name) => path.join(outputDir, name, RESULT_FILE))
    .filter((file) => fs.existsSync(file))
    .map((file) => ({ file, result: readResult(file) }))
    .sort((a, b) => b.result.timestamp.localeCompare(a.result.timestamp));
}
