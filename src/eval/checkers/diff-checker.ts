import picomatch from "picomatch";
import type { Criterion } from "../rubric.ts";

export function checkDiff(
  criterion: Extract<Criterion, { check: "diff" }>,
  changed: string[],
): { passed: boolean; detail: string } {
  const missing = (criterion.must_change ?? []).filter((glob) => !matching(changed, glob).length);
  if (missing.length > 0) return { passed: false, detail: `unchanged: ${missing.join(", ")}` };
  const forbidden = criterion.must_not_change;
  const touched = forbidden ? matching(changed, forbidden) : [];
  if (touched.length > 0) return { passed: false, detail: `changed: ${touched.join(", ")}` };
  return { passed: true, detail: "" };
}

function matching(files: string[], globs: string | string[]): string[] {
  const matches = picomatch(globs, { dot: true });
  return files.filter((file) => matches(file));
}
