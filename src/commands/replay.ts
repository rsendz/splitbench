import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { readEventLog } from "../output/event-log.ts";
import { EVENTS_FILE, readResult, resolveRun } from "../output/json-writer.ts";
import { plainReporter } from "../output/plain.ts";
import { textReport } from "../output/report.ts";
import { openUi } from "../tui/render.tsx";

/** Plays a saved run back from its event log. Costs nothing. */
export async function replayCommand(
  name: string,
  { outputDir, speed, tui }: { outputDir: string; speed: number; tui: boolean },
): Promise<void> {
  const file = resolveRun(name, outputDir);
  const directory = path.dirname(file);
  const result = readResult(file);
  const events = readEventLog(path.join(directory, EVENTS_FILE));

  if (!tui) {
    events.forEach(plainReporter(true, console.log));
    console.log(`\n${textReport(result)}`);
    return;
  }

  const stop = new AbortController();
  const ui = openUi({ onStop: () => stop.abort(), canRerun: false });
  try {
    const started = Date.now();
    for (const entry of events) {
      const wait = entry.at / speed - (Date.now() - started);
      if (wait > 1) await sleep(wait, undefined, { signal: stop.signal });
      ui.store.dispatch(entry);
    }
    await ui.finish({ result, directory });
  } catch (error) {
    if (!stop.signal.aborted) throw error;
  } finally {
    ui.close();
  }
}
