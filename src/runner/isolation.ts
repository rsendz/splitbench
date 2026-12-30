import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import type { HookCallback, SandboxSettings } from "@anthropic-ai/claude-agent-sdk";
import { execa } from "execa";
import { UserError } from "../config.ts";
import { isInside, PACKAGE_ROOT, realPath } from "../paths.ts";

/** What an agent, or code it wrote, may touch. */
export interface Boundary {
  /** The only directory that can be written. */
  workspace: string;
  /** Temporary root of the run. Everything in it but the workspace is hidden. */
  runRoot: string;
  /** Other places that would give answers away: hidden tests, past results. */
  hidden: string[];
}

const CREDENTIAL_DIRS = [
  ".ssh",
  ".aws",
  ".gnupg",
  ".kube",
  ".docker",
  ".claude",
  ".config/gcloud",
  ".config/gh",
  ".npmrc",
  ".netrc",
];

function filesystem({ workspace, runRoot, hidden }: Boundary) {
  return {
    allowWrite: [workspace],
    denyRead: [runRoot, ...hidden, ...CREDENTIAL_DIRS.map((dir) => path.join(os.homedir(), dir))],
    // splitbench itself is hidden, but the sandbox needs some of its packages.
    allowRead: [workspace, realPath(path.join(PACKAGE_ROOT, "node_modules"))],
  };
}

/** Limits the agent's Bash tool. Read, Edit and Write need `pathGuard`. */
export function bashSandbox(boundary: Boundary): SandboxSettings {
  return {
    enabled: true,
    failIfUnavailable: true,
    autoAllowBashIfSandboxed: true,
    allowUnsandboxedCommands: false,
    network: { allowedDomains: [], allowLocalBinding: true },
    filesystem: filesystem(boundary),
  };
}

const PATH_FIELDS = ["file_path", "path", "notebook_path"];

/** Returns why a file tool call must be refused, or null if it is fine. */
export function pathViolation(workspace: string, input: unknown): string | null {
  const fields = (input ?? {}) as Record<string, unknown>;
  const root = realPath(workspace);
  for (const field of PATH_FIELDS) {
    const value = fields[field];
    if (typeof value !== "string") continue;
    const expanded = value.startsWith("~") ? path.join(os.homedir(), value.slice(1)) : value;
    if (!isInside(root, realPath(path.resolve(root, expanded)))) {
      return `${value} is outside your working directory ${workspace}`;
    }
  }
  const { pattern } = fields;
  // Only Glob treats `pattern` as a path. For Grep it is a regular expression,
  // which this function never sees because the hook drops it first.
  if (typeof pattern === "string" && (/^[/~]/.test(pattern) || pattern.split("/").includes(".."))) {
    return `the pattern ${pattern} leaves your working directory ${workspace}`;
  }
  return null;
}

/** The OS sandbox only covers commands, so file tools are checked here. */
export function pathGuard(workspace: string): HookCallback {
  return async (input) => {
    if (input.hook_event_name !== "PreToolUse") return {};
    const toolInput = { ...(input.tool_input as Record<string, unknown>) };
    if (input.tool_name !== "Glob") delete toolInput.pattern;
    const reason = pathViolation(workspace, toolInput);
    if (!reason) return {};
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: reason,
      },
    };
  };
}

const srt = path.join(
  path.dirname(createRequire(import.meta.url).resolve("@anthropic-ai/sandbox-runtime")),
  "cli.js",
);

export interface CommandResult {
  passed: boolean;
  exitCode: number | null;
  output: string;
}

const MAX_OUTPUT = 20_000;

/**
 * Runs a command that executes code an agent wrote, so it gets the same limits
 * as the agent plus an environment with no credentials in it.
 */
export async function runSandboxed(
  command: string,
  boundary: Boundary,
  { timeoutSeconds = 120, signal }: { timeoutSeconds?: number; signal?: AbortSignal } = {},
): Promise<CommandResult> {
  const settings = path.join(boundary.runRoot, `sandbox-${randomUUID()}.json`);
  await fs.writeFile(
    settings,
    JSON.stringify({
      network: { allowedDomains: [], deniedDomains: [], allowLocalBinding: true },
      filesystem: { ...filesystem(boundary), denyWrite: [] },
    }),
  );
  const { PATH, HOME, LANG, USER, SHELL } = process.env;
  const child = execa(process.execPath, [srt, "--settings", settings, "-c", command], {
    cwd: boundary.workspace,
    env: { PATH, HOME, LANG, USER, SHELL, CI: "1", NO_COLOR: "1" },
    extendEnv: false,
    reject: false,
    all: true,
    stdin: "ignore",
    maxBuffer: 32 * 1024 * 1024,
    // Its own process group, so that stopping it also stops whatever it started.
    detached: true,
  });
  const stop = () => {
    try {
      if (child.pid) process.kill(-child.pid, "SIGKILL");
    } catch {
      // Already gone.
    }
  };
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    stop();
  }, timeoutSeconds * 1000);
  if (signal?.aborted) stop();
  signal?.addEventListener("abort", stop, { once: true });
  // A detached group outlives this process unless it is told otherwise.
  process.once("exit", stop);
  try {
    const result = await child;
    const output = result.all ?? "";
    return {
      passed: result.exitCode === 0,
      exitCode: result.exitCode ?? null,
      output:
        (output.length > MAX_OUTPUT ? `[...]\n${output.slice(-MAX_OUTPUT)}` : output) +
        (timedOut ? `\n[stopped after ${timeoutSeconds}s]` : ""),
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
    process.removeListener("exit", stop);
    // Background processes the command left behind.
    stop();
    await fs.rm(settings, { force: true });
  }
}

/** Fails early with install instructions instead of midway through a run. */
export async function assertSandboxAvailable(platform = process.platform): Promise<void> {
  if (platform !== "darwin" && platform !== "linux") {
    throw new UserError("splitbench runs on macOS and Linux. On Windows, use WSL2.");
  }
  if (platform === "linux") await assertToolsInstalled();
  await assertSandboxStarts();
}

const UBUNTU_SETUP = "On Ubuntu or Debian, run: sudo sh scripts/setup-ubuntu.sh";

async function assertToolsInstalled(): Promise<void> {
  const missing: string[] = [];
  for (const [tool, name] of [
    ["bwrap", "bubblewrap"],
    ["socat", "socat"],
    ["rg", "ripgrep"],
  ] as const) {
    if ((await execa("which", [tool], { reject: false })).exitCode !== 0) missing.push(name);
  }
  if (missing.length > 0) {
    throw new UserError(
      `splitbench sandboxes the code agents write, which needs ${missing.join(" and ")}.\n${UBUNTU_SETUP}`,
    );
  }
}

/** The tools can be there while the system keeps them from working, as Ubuntu does. */
async function assertSandboxStarts(): Promise<void> {
  const runRoot = realPath(await fs.mkdtemp(path.join(os.tmpdir(), "splitbench-")));
  const workspace = path.join(runRoot, "work");
  try {
    await fs.mkdir(workspace);
    const boundary = { workspace, runRoot, hidden: [] };
    const { passed, output } = await runSandboxed("true", boundary, { timeoutSeconds: 30 });
    if (passed) return;
    throw new UserError(
      `The sandbox for the code agents write does not start:\n  ${output.trim()}` +
        (process.platform === "linux" ? `\n${UBUNTU_SETUP}` : ""),
    );
  } finally {
    await fs.rm(runRoot, { recursive: true, force: true });
  }
}
