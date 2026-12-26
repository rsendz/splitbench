import { spawn } from "node:child_process";
import type { Socket } from "node:net";

const CHECK_MS = 5000;
/** A busy computer can delay a check by some seconds, but not by this much. */
const JUMP_MS = 30_000;

/**
 * Keeps the computer awake until stopped or until this process ends, even if it
 * is killed. A closed lid still wins. Without the tool for it the run can go on,
 * and sleep is still noticed.
 */
export function keepAwake(): () => void {
  if (process.platform === "darwin") {
    const child = spawn("/usr/bin/caffeinate", ["-is", "-w", String(process.pid)], {
      stdio: "ignore",
    });
    child.on("error", () => {});
    child.unref();
    return () => child.kill();
  }
  if (process.platform === "linux") {
    // Two locks, because a remote session may only be allowed the first.
    const releases = ["idle", "sleep"].map(inhibit);
    return () => {
      for (const release of releases) release();
    };
  }
  return () => {};
}

function inhibit(what: string): () => void {
  // It holds the lock for as long as its command runs, and cat runs until its input closes.
  const child = spawn(
    "systemd-inhibit",
    [
      `--what=${what}`,
      "--who=splitbench",
      `--why=Running a benchmark (process ${process.pid})`,
      "cat",
    ],
    { stdio: ["pipe", "ignore", "ignore"] },
  );
  child.on("error", () => {});
  child.stdin.on("error", () => {});
  child.unref();
  (child.stdin as Socket).unref();
  return () => child.stdin.end();
}

/** Notices that the computer slept, because the clock moves on while timers do not. */
export class SleepWatch {
  private total = 0;
  private last = Date.now();
  private readonly timer: NodeJS.Timeout;

  constructor(private readonly onSleep: (ms: number) => void) {
    this.timer = setInterval(() => this.sleptMs(), CHECK_MS);
    this.timer.unref();
  }

  /** How long it has slept in total, up to now. */
  sleptMs(): number {
    const now = Date.now();
    const late = now - this.last - CHECK_MS;
    this.last = now;
    if (late > JUMP_MS) {
      this.total += late;
      this.onSleep(late);
    }
    return this.total;
  }

  stop(): void {
    clearInterval(this.timer);
  }
}
