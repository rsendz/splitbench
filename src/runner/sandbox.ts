import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execa } from "execa";
import { UserError } from "../config.ts";
import { realPath } from "../paths.ts";

/**
 * A copy of the target for one agent to work in.
 *
 * Its git directory lives outside the copy on purpose. An agent can write
 * anywhere in its workspace, so a .git in there would let it plant hooks or
 * filters that run on the host the next time splitbench calls git.
 */
export interface Workspace {
  dir: string;
  gitDir: string;
}

const GIT_ENV = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "splitbench",
  GIT_AUTHOR_EMAIL: "splitbench@localhost",
  GIT_COMMITTER_NAME: "splitbench",
  GIT_COMMITTER_EMAIL: "splitbench@localhost",
};

export async function git(workspace: Workspace, args: string[], reject = true) {
  return execa(
    "git",
    [
      `--git-dir=${workspace.gitDir}`,
      `--work-tree=${workspace.dir}`,
      "-c",
      "core.autocrlf=false",
      // It runs in the background, and its lock file can vanish while a workspace is copied.
      "-c",
      "maintenance.auto=false",
      ...args,
    ],
    {
      cwd: workspace.dir,
      env: GIT_ENV,
      reject,
      stripFinalNewline: false,
      maxBuffer: 64 * 1024 * 1024,
    },
  );
}

const copyOptions = {
  recursive: true,
  verbatimSymlinks: true,
  mode: fs.constants.COPYFILE_FICLONE,
} as const;

export async function copyDir(from: string, to: string): Promise<void> {
  await fs.cp(from, to, copyOptions);
}

/**
 * For a git repository, copies tracked and unignored files only, which leaves
 * out ignored secrets such as .env and stale build output. Anything else is
 * copied whole, minus .git.
 */
async function copyTarget(from: string, to: string): Promise<void> {
  const listed = await execa(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: from, reject: false, stripFinalNewline: false },
  );
  const files = listed.exitCode === 0 ? listed.stdout.split("\0").filter(Boolean) : [];
  if (files.length === 0) {
    await fs.cp(from, to, {
      ...copyOptions,
      filter: (source) => path.basename(source) !== ".git",
    });
    return;
  }
  for (const file of files) {
    const source = path.join(from, file);
    // Deleted but still tracked, or a submodule.
    const stat = await fs.lstat(source).catch(() => null);
    if (!stat || stat.isDirectory()) continue;
    await fs.mkdir(path.dirname(path.join(to, file)), { recursive: true });
    await fs.cp(source, path.join(to, file), copyOptions);
  }
}

/** Temporary home of one benchmark run. */
export class RunRoot {
  private constructor(readonly dir: string) {}

  static async create(): Promise<RunRoot> {
    return new RunRoot(realPath(await fs.mkdtemp(path.join(os.tmpdir(), "splitbench-"))));
  }

  private at(name: string): Workspace {
    return { dir: path.join(this.dir, name, "work"), gitDir: path.join(this.dir, name, "git") };
  }

  /** Copies the target once and runs its setup, so every architecture starts from the same bytes. */
  async prepare(
    target: string,
    setup: string | undefined,
    signal: AbortSignal,
  ): Promise<Workspace & { tree: string }> {
    const base = this.at("base");
    await fs.mkdir(base.dir, { recursive: true });
    await copyTarget(target, base.dir);
    await execa("git", ["init", "-q", "--bare", "-b", "main", base.gitDir], { env: GIT_ENV });
    await git(base, ["config", "core.bare", "false"]);
    await fs.mkdir(path.join(base.gitDir, "info"), { recursive: true });
    await fs.writeFile(path.join(base.gitDir, "info", "exclude"), "node_modules\n.DS_Store\n");
    await git(base, ["add", "-A"]);
    // Before setup, which may not produce the same files every time.
    const tree = (await git(base, ["write-tree"])).stdout.trim();
    if (setup) {
      const result = await execa(setup, {
        shell: true,
        cwd: base.dir,
        reject: false,
        all: true,
        cancelSignal: signal,
      });
      if (result.failed && !signal.aborted) {
        throw new UserError(`Setup failed (${setup}):\n${result.all?.slice(-2000)}`);
      }
      signal.throwIfAborted();
    }
    await commitAll(base, "base");
    await git(base, ["tag", "base"]);
    return { ...base, tree };
  }

  async clone(from: Workspace, name: string): Promise<Workspace> {
    const clone = this.at(name);
    await fs.mkdir(path.dirname(clone.dir), { recursive: true });
    await copyDir(from.dir, clone.dir);
    await copyDir(from.gitDir, clone.gitDir);
    return clone;
  }

  async remove(): Promise<void> {
    await fs.rm(this.dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

export async function commitAll(workspace: Workspace, message: string): Promise<void> {
  await git(workspace, ["add", "-A"]);
  await git(workspace, ["commit", "-q", "--allow-empty", "--no-verify", "-m", message]);
}

/** Everything that differs from the starting point, including new files. */
export async function getDiff(workspace: Workspace): Promise<string> {
  await git(workspace, ["add", "-A"]);
  return (await git(workspace, ["diff", "--cached", "--no-ext-diff", "--no-textconv", "base"]))
    .stdout;
}

export async function changedFiles(workspace: Workspace): Promise<string[]> {
  await git(workspace, ["add", "-A"]);
  const args = ["diff", "--cached", "--name-only", "--no-renames", "-z", "base"];
  return (await git(workspace, args)).stdout.split("\0").filter(Boolean);
}

export async function listFiles(workspace: Workspace): Promise<string[]> {
  await git(workspace, ["add", "-A"]);
  return (await git(workspace, ["ls-files", "-z"])).stdout.split("\0").filter(Boolean);
}

/**
 * Merges another workspace's committed work into this one and returns the files
 * that conflicted. Conflicts are committed with their markers in place, so the
 * next merge can go ahead and the merger agent can resolve them all at once.
 */
export async function mergeFrom(
  into: Workspace,
  from: Workspace,
  label: string,
  { keepOurs = false }: { keepOurs?: boolean } = {},
): Promise<string[]> {
  await git(into, ["fetch", "-q", from.gitDir, `+HEAD:refs/heads/${label}`]);
  const strategy = keepOurs ? ["-X", "ours"] : [];
  const merge = await git(
    into,
    ["merge", "-q", "--no-edit", "--no-verify", ...strategy, label],
    false,
  );
  if (merge.exitCode === 0) return [];
  const conflicts = (await git(into, ["diff", "--name-only", "--diff-filter=U", "-z"])).stdout
    .split("\0")
    .filter(Boolean);
  if (conflicts.length === 0) throw new Error(`git merge failed: ${merge.stderr}`);
  await commitAll(into, `merge ${label} with conflicts`);
  return conflicts;
}
