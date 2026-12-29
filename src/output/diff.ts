import fs from "node:fs";
import { stripVTControlCharacters } from "node:util";

export interface DiffLine {
  kind: "file" | "meta" | "hunk" | "added" | "removed" | "context";
  text: string;
}

export interface Diff {
  lines: DiffLine[];
  files: number;
  added: number;
  removed: number;
}

/** Undefined if the file is gone. */
export function readDiff(file: string): Diff | undefined {
  try {
    return parseDiff(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

export function parseDiff(text: string): Diff {
  const lines: DiffLine[] = [];
  // A removed line can start with "---" too, so what a line means depends on where it is.
  let inHeader = true;
  for (const raw of text.replace(/\n$/, "").split("\n")) {
    if (raw.startsWith("diff --git ")) inHeader = true;
    else if (raw.startsWith("@@")) inHeader = false;
    lines.push({ kind: kindOf(raw, inHeader), text: printable(raw) });
  }
  const count = (kind: DiffLine["kind"]) => lines.filter((line) => line.kind === kind).length;
  return {
    lines: text ? lines : [],
    files: count("file"),
    added: count("added"),
    removed: count("removed"),
  };
}

function kindOf(line: string, inHeader: boolean): DiffLine["kind"] {
  if (inHeader) return line.startsWith("diff --git ") ? "file" : "meta";
  if (line.startsWith("@@")) return "hunk";
  if (line.startsWith("+")) return "added";
  if (line.startsWith("-")) return "removed";
  return line.startsWith("\\") ? "meta" : "context";
}

/** Agents wrote this, so it must not be able to control the terminal. */
function printable(line: string): string {
  return stripVTControlCharacters(line)
    .replaceAll("\t", "    ")
    .replace(/\p{Cc}/gu, "");
}

/** One entry per row on screen, so that scrolling never skips part of a long line. */
export function wrapDiff(lines: DiffLine[], width: number): DiffLine[] {
  const size = Math.max(1, width);
  return lines.flatMap(({ kind, text }) => {
    const parts = Math.max(1, Math.ceil(text.length / size));
    return Array.from({ length: parts }, (_, i) => ({
      kind,
      text: text.slice(i * size, (i + 1) * size),
    }));
  });
}
