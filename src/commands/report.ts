import fs from "node:fs";
import path from "node:path";
import { UserError } from "../config.ts";
import { readDiff } from "../output/diff.ts";
import { readEventLog } from "../output/event-log.ts";
import { displayPath } from "../output/format.ts";
import { htmlReport } from "../output/html.tsx";
import { EVENTS_FILE, readResult, resolveRun } from "../output/json-writer.ts";

/** Writes a run as a web page that needs nothing else. */
export function reportCommand(
  name: string,
  { outputDir, output }: { outputDir: string; output?: string },
): void {
  const file = resolveRun(name, outputDir);
  const directory = path.dirname(file);
  const result = readResult(file);
  const eventsFile = path.join(directory, EVENTS_FILE);
  // Without the log only the last messages are missing.
  const events = fs.existsSync(eventsFile) ? readEventLog(eventsFile) : [];
  const names = Object.values(result.results).flatMap((r) => r.trials.map((t) => t.diff_file));
  const diffs = new Map(names.map((diff) => [diff, readDiff(path.join(directory, diff))]));

  const target = path.resolve(output ?? path.join(directory, "report.html"));
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, htmlReport({ result, events, diffs }));
  } catch (error) {
    throw new UserError(`Cannot write ${target}: ${(error as Error).message}`);
  }
  console.log(`Wrote ${displayPath(target)}`);
}
