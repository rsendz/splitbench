import { spawn } from "node:child_process";

const CHECK_MS = 5000;
/** A busy computer can delay a check by some seconds, but not by this much. */
const JUMP_MS = 30_000;

/** Keeps macOS awake until stopped or until this process ends. A closed lid still wins. */
export function keepAwake(): () => void {
  if (process.platform !== "darwin") return () => {};
  const child = spawn("/usr/bin/caffeinate", ["-is", "-w", String(process.pid)], {
    stdio: "ignore",
  });
  // Without it the run can go on, and sleep is still noticed.
  child.on("error", () => {});
  child.unref();
  return () => child.kill();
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
