import fs from "node:fs/promises";
import path from "node:path";
import picomatch from "picomatch";
import { listFiles, type Workspace } from "../../runner/sandbox.ts";
import type { Criterion } from "../rubric.ts";

export async function checkGrep(
  criterion: Extract<Criterion, { check: "grep" }>,
  workspace: Workspace,
): Promise<{ passed: boolean; detail: string }> {
  const matches = picomatch(criterion.files ?? ["**"], { dot: true });
  const pattern = new RegExp(criterion.pattern, "m");
  let hit: string | undefined;
  for (const file of (await listFiles(workspace)).filter((name) => matches(name))) {
    const full = path.join(workspace.dir, file);
    // An agent could leave a symlink that points at something outside.
    if (!(await fs.lstat(full)).isFile()) continue;
    if (pattern.test(await fs.readFile(full, "utf8"))) {
      hit = file;
      break;
    }
  }
  const detail = hit ? `matched in ${hit}` : "no match";
  return { passed: criterion.absent ? !hit : Boolean(hit), detail };
}
