import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Works from both src/ (tsx) and dist/ (the published bundle).
function findRoot(dir: string): string {
  if (fs.existsSync(path.join(dir, "package.json"))) return dir;
  return findRoot(path.dirname(dir));
}

export const PACKAGE_ROOT = findRoot(path.dirname(fileURLToPath(import.meta.url)));
export const BUILT_IN_CASES = path.join(PACKAGE_ROOT, "test-cases");

export const VERSION: string = JSON.parse(
  fs.readFileSync(path.join(PACKAGE_ROOT, "package.json"), "utf8"),
).version;

/** Resolves symlinks in the part of the path that exists, so a file that is about to be created can be checked too. */
export function realPath(target: string): string {
  try {
    return fs.realpathSync(target);
  } catch {
    // A dangling symlink must resolve to where a write through it would land.
    try {
      const link = fs.readlinkSync(target);
      return realPath(path.resolve(path.dirname(target), link));
    } catch {
      const parent = path.dirname(target);
      return parent === target ? target : path.join(realPath(parent), path.basename(target));
    }
  }
}

export function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))
  );
}
