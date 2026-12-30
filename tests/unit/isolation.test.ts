import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { PACKAGE_ROOT } from "../../src/paths.ts";
import {
  assertSandboxAvailable,
  pathGuard,
  pathViolation,
  runSandboxed,
} from "../../src/runner/isolation.ts";
import { tempDir } from "../helpers.ts";

async function setUp() {
  const runRoot = await tempDir({
    "mine/work/a.txt": "a",
    "other/work/secret.txt": "secret",
  });
  const hidden = await tempDir({ "answers.txt": "secret" });
  const workspace = path.join(runRoot, "mine", "work");
  return { boundary: { workspace, runRoot, hidden: [hidden] }, hidden, workspace, runRoot };
}

test("file tools stay inside the workspace", async () => {
  const { workspace, runRoot } = await setUp();
  await fs.symlink("/etc", path.join(workspace, "link"));
  await fs.symlink(path.join(runRoot, "not-there-yet"), path.join(workspace, "dangling"));

  for (const file_path of ["a.txt", "new/deep/file.txt", path.join(workspace, "a.txt"), "..a"]) {
    expect(pathViolation(workspace, { file_path }), file_path).toBeNull();
  }
  for (const file_path of [
    "../../other/work/secret.txt",
    path.join(workspace, "..", "..", "other"),
    "/etc/passwd",
    "~/.ssh/id_rsa",
    "link/passwd",
    "link/new-file",
    "dangling",
    `${workspace}-sibling/file`,
  ]) {
    expect(pathViolation(workspace, { file_path }), file_path).toMatch(/outside/);
  }
});

test("Glob patterns are paths, Grep patterns are not", async () => {
  const { workspace } = await setUp();
  const guard = pathGuard(workspace);
  const run = (tool_name: string, tool_input: unknown) =>
    guard(
      { hook_event_name: "PreToolUse", tool_name, tool_input } as Parameters<typeof guard>[0],
      undefined,
      { signal: new AbortController().signal },
    );
  const denied = { hookSpecificOutput: { permissionDecision: "deny" } };
  expect(await run("Glob", { pattern: "../../**" })).toMatchObject(denied);
  expect(await run("Glob", { pattern: "/etc/*" })).toMatchObject(denied);
  expect(await run("Glob", { pattern: "**/*.js" })).toEqual({});
  expect(await run("Grep", { pattern: "/api/../users" })).toEqual({});
  expect(await run("Grep", { pattern: "x", path: "/etc" })).toMatchObject(denied);
});

test("commands can write to the workspace and nowhere else", async () => {
  const { boundary, workspace, runRoot } = await setUp();
  const outside = path.join(os.homedir(), `splitbench-escape-${process.pid}`);
  const inside = await runSandboxed("echo hi > made.txt", boundary);
  expect(inside.passed).toBe(true);
  expect(await fs.readFile(path.join(workspace, "made.txt"), "utf8")).toBe("hi\n");

  // Linux puts an empty temporary directory over the hidden ones. Writing there
  // can succeed, but it is gone with the sandbox and never reaches the disk.
  const sibling = path.join(runRoot, "other/work");
  for (const target of [
    outside,
    path.join(sibling, "x"),
    "../x",
    path.join(sibling, "secret.txt"),
  ]) {
    await runSandboxed(`echo hi > ${target}`, boundary);
  }
  await expect(fs.access(outside)).rejects.toThrow();
  expect(await fs.readdir(path.join(workspace, ".."))).toEqual(["work"]);
  expect(await fs.readdir(sibling)).toEqual(["secret.txt"]);
  expect(await fs.readFile(path.join(sibling, "secret.txt"), "utf8")).toBe("secret");
  expect((await runSandboxed(`echo hi > ${outside}`, boundary)).passed).toBe(false);
});

test("commands cannot read answers or other workspaces", async () => {
  const { boundary, hidden, runRoot } = await setUp();
  for (const file of [
    path.join(hidden, "answers.txt"),
    path.join(runRoot, "other/work/secret.txt"),
  ]) {
    const { output } = await runSandboxed(`cat ${file}`, boundary);
    expect(output, file).not.toMatch(/^secret$/m);
  }
  expect((await runSandboxed("cat a.txt", boundary)).output).toBe("a");
});

test("commands can read splitbench's packages but nothing else of it", async () => {
  const { boundary } = await setUp();
  const own = { ...boundary, hidden: [PACKAGE_ROOT] };
  const canRead = async (file: string) =>
    (await runSandboxed(`cat "${path.join(PACKAGE_ROOT, file)}"`, own)).passed;
  // Reference solutions can be recovered from .git, even with fixtures/ hidden.
  for (const file of [".git/HEAD", "README.md", "fixtures/shop/solution/src/money.js"]) {
    expect(await canRead(file), file).toBe(false);
  }
  expect(await canRead("node_modules/zod/package.json")).toBe(true);
});

test("commands get no credentials and no network", async () => {
  const { boundary } = await setUp();
  process.env.ANTHROPIC_API_KEY = "sk-ant-test";
  try {
    const { output } = await runSandboxed("env", boundary);
    expect(output).not.toContain("sk-ant-test");
  } finally {
    delete process.env.ANTHROPIC_API_KEY;
  }
  const { passed } = await runSandboxed("curl -sf --max-time 5 https://example.com", boundary);
  expect(passed).toBe(false);
});

test("commands are stopped when they run too long, children included", async () => {
  const { boundary, workspace } = await setUp();
  const result = await runSandboxed("(sleep 4; echo x > late.txt) & sleep 30", boundary, {
    timeoutSeconds: 1,
  });
  expect(result).toMatchObject({
    passed: false,
    output: expect.stringContaining("stopped after 1s"),
  });
  await new Promise((resolve) => setTimeout(resolve, 4500));
  await expect(fs.access(path.join(workspace, "late.txt"))).rejects.toThrow();
});

test("tries the sandbox, and points Windows users to WSL2", async () => {
  await expect(assertSandboxAvailable("win32")).rejects.toThrow(/WSL2/);
  await assertSandboxAvailable();
});
