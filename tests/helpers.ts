import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { onTestFinished } from "vitest";
import { realPath } from "../src/paths.ts";

/** A temporary directory with the given files, removed after the test. */
export async function tempDir(files: Record<string, string> = {}): Promise<string> {
  const dir = realPath(await fs.mkdtemp(path.join(os.tmpdir(), "splitbench-test-")));
  onTestFinished(() => fs.rm(dir, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await fs.writeFile(path.join(dir, name), content);
  }
  return dir;
}
