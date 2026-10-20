import fs from "node:fs";
import { UserError } from "../config.ts";
import type { LoggedEvent } from "../types.ts";

/** Appends as it goes, so a run that crashes still leaves its log behind. */
export class EventLog {
  private readonly fd: number;

  constructor(file: string) {
    this.fd = fs.openSync(file, "w");
  }

  write(entry: LoggedEvent): void {
    fs.writeSync(this.fd, `${JSON.stringify(entry)}\n`);
  }

  close(): void {
    fs.closeSync(this.fd);
  }
}

export function readEventLog(file: string): LoggedEvent[] {
  if (!fs.existsSync(file)) throw new UserError(`No event log at ${file}`);
  const entries: LoggedEvent[] = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      // The last line of an interrupted run may be cut off.
      break;
    }
  }
  if (entries[0]?.type !== "run") throw new UserError(`${file} is not a splitbench event log`);
  return entries;
}
