import path from "node:path";
import { execa } from "execa";
import { expect, test, vi } from "vitest";
import { PACKAGE_ROOT } from "../../src/paths.ts";
import { keepAwake } from "../../src/runner/sleep.ts";

/** Whether the system itself says that this process keeps it awake. */
async function isKeptAwakeBy(pid: number | undefined): Promise<boolean> {
  if (process.platform === "darwin") {
    const { stdout } = await execa("pmset", ["-g", "assertions"]);
    return new RegExp(`caffeinate asserting on behalf of .*\\b${pid}\\b`).test(stdout);
  }
  const { stdout } = await execa("systemd-inhibit", ["--list", "--no-pager"], {
    env: { COLUMNS: "300" },
  });
  const locks = stdout.split("\n").filter((line) => line.includes(`(process ${pid})`));
  // While one of the two is left, it is neither awake for sure nor free to sleep.
  if (locks.length === 1) throw new Error(`Only one lock: ${locks[0]}`);
  return locks.length === 2;
}

// Containers and remote sessions may not be allowed to do this. The CI workflow sees to it.
const isAllowed =
  process.platform === "darwin" ||
  Boolean(process.env.CI) ||
  (await execa("systemd-inhibit", ["--what=sleep", "true"], { reject: false })).exitCode === 0;

test.runIf(isAllowed)("keeps the computer awake until it is stopped", async () => {
  const stop = keepAwake();
  await vi.waitFor(async () => expect(await isKeptAwakeBy(process.pid)).toBe(true), 5000);
  stop();
  await vi.waitFor(async () => expect(await isKeptAwakeBy(process.pid)).toBe(false), 5000);
});

/** Runs code that has `keepAwake` in a process of its own. */
function runApart(code: string, env: Record<string, string> = {}) {
  const module = JSON.stringify(path.join(PACKAGE_ROOT, "src/runner/sleep.ts"));
  return execa(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      `import { keepAwake } from ${module}; ${code}`,
    ],
    { cwd: PACKAGE_ROOT, env, reject: false, timeout: 10_000 },
  );
}

test.runIf(isAllowed)("lets it sleep again if splitbench is killed", async () => {
  const child = runApart("keepAwake(); setInterval(() => {}, 1000);");
  await vi.waitFor(async () => expect(await isKeptAwakeBy(child.pid)).toBe(true), 5000);
  child.kill("SIGKILL");
  await child;
  await vi.waitFor(async () => expect(await isKeptAwakeBy(child.pid)).toBe(false), 5000);
});

test("does not hold up the end of a run, or need the tool", async () => {
  expect(await runApart("keepAwake();")).toMatchObject({ exitCode: 0 });
  expect(await runApart("keepAwake()();", { PATH: "/nowhere" })).toMatchObject({ exitCode: 0 });
});
