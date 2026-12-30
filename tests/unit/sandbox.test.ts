import fs from "node:fs/promises";
import path from "node:path";
import { execa } from "execa";
import { expect, onTestFinished, test, vi } from "vitest";
import { changedFiles, commitAll, getDiff, mergeFrom, RunRoot } from "../../src/runner/sandbox.ts";
import { tempDir } from "../helpers.ts";

const signal = new AbortController().signal;

async function prepare(files: Record<string, string>, setup?: string) {
  const target = await tempDir(files);
  const root = await RunRoot.create();
  onTestFinished(() => root.remove());
  return { target, root, base: await root.prepare(target, setup, signal) };
}

test("leaves ignored files such as .env out of a git repository's copy", async () => {
  const target = await tempDir({
    ".gitignore": ".env\n",
    ".env": "KEY=1",
    "a.js": "",
    "new.js": "",
  });
  await execa("git", ["init", "-q"], { cwd: target });
  await execa("git", ["add", "a.js", ".gitignore"], { cwd: target });
  const root = await RunRoot.create();
  onTestFinished(() => root.remove());
  const { dir } = await root.prepare(target, undefined, signal);
  expect((await fs.readdir(dir)).sort()).toEqual([".gitignore", "a.js", "new.js"]);
});

test("copies are independent of each other and of the original", async () => {
  const { target, root, base } = await prepare({ "a.txt": "1\n" });
  const one = await root.clone(base, "one");
  const two = await root.clone(base, "two");
  await fs.writeFile(path.join(one.dir, "a.txt"), "2\n");
  await fs.writeFile(path.join(one.dir, "b.txt"), "new\n");
  expect(await changedFiles(one)).toEqual(["a.txt", "b.txt"]);
  expect(await getDiff(one)).toContain("+new");
  expect(await getDiff(two)).toBe("");
  expect(await fs.readFile(path.join(target, "a.txt"), "utf8")).toBe("1\n");
});

test("what setup creates is part of the starting point", async () => {
  const { base } = await prepare(
    { "a.txt": "" },
    "echo hi > made.txt && mkdir node_modules && touch node_modules/x",
  );
  expect(await fs.readdir(base.dir)).toContain("node_modules");
  expect(await changedFiles(base)).toEqual([]);
});

test("a failing setup shows its output", async () => {
  await expect(prepare({ "a.txt": "" }, "echo no such package; exit 1")).rejects.toThrow(
    /no such package/,
  );
});

test("hooks planted by an agent never run", async () => {
  const { root, base } = await prepare({ "a.txt": "" });
  const workspace = await root.clone(base, "one");
  const hooks = path.join(workspace.dir, ".git", "hooks");
  await fs.mkdir(hooks, { recursive: true });
  await fs.writeFile(path.join(hooks, "pre-commit"), `#!/bin/sh\ntouch ${root.dir}/pwned\n`, {
    mode: 0o755,
  });
  await fs.writeFile(path.join(workspace.dir, "a.txt"), "changed");
  await getDiff(workspace);
  await commitAll(workspace, "work");
  await expect(fs.access(path.join(root.dir, "pwned"))).rejects.toThrow();
});

test("git starts no background maintenance that could race with a copy", async () => {
  const { root, base } = await prepare({ "a.txt": "" });
  const trace = path.join(root.dir, "trace");
  vi.stubEnv("GIT_TRACE2_EVENT", trace);
  onTestFinished(() => void vi.unstubAllEnvs());
  await commitAll(base, "work");
  const log = await fs.readFile(trace, "utf8");
  expect(log).toContain('"commit"');
  expect(log).not.toContain('"maintenance"');
});

test("merges parallel work and reports conflicts from every worker", async () => {
  const { root, base } = await prepare({ "a.txt": "a\n", "b.txt": "b\n" });
  const main = await root.clone(base, "main");
  const edits: [string, string, string][] = [
    ["w1", "a.txt", "one\n"],
    ["w2", "a.txt", "two\n"],
    ["w3", "b.txt", "three\n"],
  ];
  const conflicts: string[][] = [];
  for (const [name, file, text] of edits) {
    const worker = await root.clone(main, name);
    // Each starts from the original, as workers do.
    await fs.writeFile(path.join(worker.dir, "a.txt"), "a\n");
    await fs.writeFile(path.join(worker.dir, file), text);
    await commitAll(worker, name);
  }
  const workers = await Promise.all(
    edits.map(async ([name]) => ({
      dir: path.join(root.dir, name, "work"),
      gitDir: path.join(root.dir, name, "git"),
    })),
  );
  for (const [i, worker] of workers.entries())
    conflicts.push(await mergeFrom(main, worker, `w${i + 1}`));
  expect(conflicts).toEqual([[], ["a.txt"], []]);
  expect(await fs.readFile(path.join(main.dir, "a.txt"), "utf8")).toMatch(
    /<<<<<<<[\s\S]*one[\s\S]*two/,
  );
  expect(await fs.readFile(path.join(main.dir, "b.txt"), "utf8")).toBe("three\n");
  expect(await changedFiles(main)).toEqual(["a.txt", "b.txt"]);
});
