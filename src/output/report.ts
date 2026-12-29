import { mean, TIE_POINTS } from "../metrics/aggregator.ts";
import type { ArchitectureResult, BenchmarkResult } from "../metrics/types.ts";
import { ARCHITECTURE_LABELS, type ArchitectureId } from "../types.ts";
import {
  COST_NOTE,
  formatCost,
  formatDuration,
  formatStages,
  formatTokens,
  STATUS_LABELS,
} from "./format.ts";

export interface Row {
  id: ArchitectureId;
  label: string;
  best: boolean;
  score: string;
  cost: string;
  latency: string;
  tokens: string;
  note: string;
}

/** The winner first, then by score. Architectures that did not finish go last. */
export function rows({ results, winner }: BenchmarkResult): Row[] {
  const entries = Object.entries(results) as [ArchitectureId, ArchitectureResult][];
  const winnerResult = winner.overall && results[winner.overall];
  const finished = (r: ArchitectureResult) =>
    r.trials.length > 0 && r.successes === r.trials.length;
  return entries
    .toSorted(
      ([, a], [, b]) =>
        Number(finished(b)) - Number(finished(a)) ||
        Number(b === winnerResult) - Number(a === winnerResult) ||
        b.score - a.score ||
        a.cost_usd - b.cost_usd,
    )
    .map(([id, r]) => {
      const repeated = r.trials.length > 1;
      const spread = (value: string) => (repeated ? ` ±${value}` : "");
      return {
        id,
        label: ARCHITECTURE_LABELS[id],
        best: winner.overall === id,
        // Runs that were cut off before grading have no score, which is not the same as a zero.
        score:
          Object.keys(r.rubric_scores).length === 0
            ? "-"
            : `${r.score.toFixed(1)}${spread(r.spread.score.toFixed(1))}`,
        cost: `${r.trials.some((t) => t.estimated) ? "~" : ""}${formatCost(r.cost_usd)}${spread(formatCost(r.spread.cost_usd))}`,
        latency: `${formatDuration(r.latency_seconds * 1000)}${spread(formatDuration(r.spread.latency_seconds * 1000))}`,
        tokens: `${formatTokens(r.total_tokens)}${spread(formatTokens(r.spread.total_tokens))}`,
        note: note(r),
      };
    });
}

function note(r: ArchitectureResult): string {
  if (r.trials.length === 0) return "Did not run";
  const notes: string[] = [];
  const failed = r.trials.filter((t) => t.status !== "success");
  const [first] = failed;
  if (first) {
    notes.push(
      r.trials.length === 1
        ? STATUS_LABELS[first.status]
        : `${failed.length} of ${r.trials.length} did not finish`,
    );
  }
  // Its score is over fewer criteria than the others, so say so.
  if (r.trials.some((t) => t.judge_error)) notes.push("Not judged");
  if (r.trials.some((t) => t.slept_seconds)) notes.push("Computer slept");
  return notes.join(", ");
}

export const HEADERS = ["Architecture", "Score", "Cost", "Latency", "Tokens"] as const;

export function winnerLines({ winner, results }: BenchmarkResult): [string, string][] {
  const line = (id: ArchitectureId | null, value: (r: ArchitectureResult) => string) => {
    const result = id && results[id];
    return id && result ? `${ARCHITECTURE_LABELS[id]} (${value(result)})` : "none";
  };
  return [
    ["Best accuracy", line(winner.accuracy, (r) => r.score.toFixed(1))],
    ["Best cost", line(winner.cost, (r) => formatCost(r.cost_usd))],
    ["Best speed", line(winner.speed, (r) => formatDuration(r.latency_seconds * 1000))],
    ["Best tokens", line(winner.tokens, (r) => formatTokens(r.total_tokens))],
  ];
}

/** Why the star is where it is, when the score alone did not decide. */
export function tieNote({ winner }: BenchmarkResult): string | undefined {
  if (!winner.overall || !winner.tied) return undefined;
  const names = winner.tied.map((id) => ARCHITECTURE_LABELS[id]);
  return `Scores within ${TIE_POINTS} are a tie: ${names.join(", ")}. The cheapest of them wins.`;
}

/** Where the money went, for architectures with more than one agent. */
function stageRows(result: BenchmarkResult): [label: string, stages: string][] {
  return rows(result)
    .map(({ id, label }): [string, string] => [
      label,
      formatStages(result.results[id]?.stages).join(", "),
    ])
    .filter(([, stages]) => stages);
}

/** Trials of a resumed run did not share the machine, the hour or the rate limit. */
export function resumedNote({ resumed, splitbench_version }: BenchmarkResult): string | undefined {
  if (!resumed) return undefined;
  const days = [...new Set(resumed.map((r) => r.timestamp.slice(0, 10)))];
  const mixed = resumed.some((r) => r.splitbench_version !== splitbench_version);
  return `Resumed on ${days.join(", ")}. Not everything ran at the same time, so compare latencies with care.${mixed ? " Part of it ran on another version of splitbench." : ""}`;
}

function table(header: string[], body: string[][]): string {
  const widths = header.map((h, i) =>
    Math.max(h.length, ...body.map((row) => row[i]?.length ?? 0)),
  );
  return [header, widths.map((w) => "-".repeat(w)), ...body]
    .map((row) =>
      row
        .map((cell, i) => cell.padEnd(widths[i] ?? 0))
        .join("  ")
        .trimEnd(),
    )
    .join("\n");
}

export function subtitle(result: BenchmarkResult): string {
  const repeats = result.repeat > 1 ? `, ${result.repeat} trials` : "";
  return `${result.model}, ${result.effort} effort, ${result.parallel ? "in parallel" : "in sequence"}${repeats}${result.pipeline_retry ? ", with pipeline retry" : ""}`;
}

/** What stays in the terminal once the UI closes, and all that --no-tui prints. */
export function textReport(result: BenchmarkResult): string {
  const slept = Object.values(result.results).some((r) => r.trials.some((t) => t.slept_seconds));
  const body = rows(result).map((r) => [
    `${r.best ? "* " : "  "}${r.label}`,
    r.score,
    r.cost,
    r.latency,
    r.tokens,
    r.note,
  ]);
  const tie = tieNote(result);
  const stages = stageRows(result);
  const resumed = resumedNote(result);
  return [
    `${result.task}: ${result.description}`,
    subtitle(result),
    ...(result.stopped ? ["", `Stopped early. ${result.stopped}`] : []),
    ...(resumed ? ["", resumed] : []),
    ...(slept ? ["", "The computer slept during this run. Do it again before trusting it."] : []),
    "",
    table(["  Architecture", "Score", "Cost", "Latency", "Tokens", ""], body),
    "",
    ...winnerLines(result).map(([label, value]) => `${`${label}:`.padEnd(15)}${value}`),
    ...(tie ? ["", tie] : []),
    ...(stages.length > 0
      ? ["", "Cost by agent", ...stages.map(([label, text]) => `  ${label.padEnd(12)}  ${text}`)]
      : []),
    "",
    COST_NOTE[result.credential],
  ].join("\n");
}

export function markdownReport(result: BenchmarkResult): string {
  const tie = tieNote(result);
  const stages = stageRows(result);
  const resumed = resumedNote(result);
  const entries = Object.entries(result.results) as [ArchitectureId, ArchitectureResult][];
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  const criteria = [...new Set(entries.flatMap(([, r]) => Object.keys(r.rubric_scores)))];
  return `${[
    `# ${result.task}`,
    "",
    result.description,
    "",
    `Run \`${result.run_id}\`: ${subtitle(result)}.${result.stopped ? ` Stopped early: ${result.stopped}` : ""}`,
    ...(resumed ? ["", resumed] : []),
    "",
    line([...HEADERS, "Status"]),
    line([...HEADERS, "Status"].map(() => "---")),
    ...rows(result).map((r) =>
      line([
        r.best ? `**${r.label}**` : r.label,
        r.score,
        r.cost,
        r.latency,
        r.tokens,
        r.note || "Finished",
      ]),
    ),
    ...(tie ? ["", tie] : []),
    "",
    line(["Criterion", ...entries.map(([id]) => ARCHITECTURE_LABELS[id])]),
    line(["---", ...entries.map(() => "---")]),
    ...criteria.map((name) =>
      line([name, ...entries.map(([, r]) => String(r.rubric_scores[name] ?? "-"))]),
    ),
    ...(stages.length > 0
      ? ["", "Cost by agent:", "", ...stages.map(([label, text]) => `- ${label}: ${text}`)]
      : []),
    "",
    COST_NOTE[result.credential],
  ].join("\n")}\n`;
}

export function compareReport(a: BenchmarkResult, b: BenchmarkResult): string {
  const warnings: string[] = [];
  for (const key of ["task", "model", "effort", "parallel", "judged"] as const) {
    if (a[key] !== b[key]) warnings.push(`The runs differ in ${key}: ${a[key]} and ${b[key]}.`);
  }
  if (Boolean(a.pipeline_retry) !== Boolean(b.pipeline_retry))
    warnings.push("Only one of the runs let the pipeline retry.");
  const ids = (Object.keys(a.results) as ArchitectureId[]).filter((id) => b.results[id]);
  const change = (from: number, to: number) => {
    if (from === 0) return to === 0 ? "0%" : "n/a";
    const percent = Math.round(((to - from) / from) * 100);
    return `${percent > 0 ? "+" : ""}${percent}%`;
  };
  const body = ids.map((id) => {
    const [x, y] = [a.results[id], b.results[id]] as [ArchitectureResult, ArchitectureResult];
    return [
      ARCHITECTURE_LABELS[id],
      `${x.score.toFixed(1)} -> ${y.score.toFixed(1)}`,
      `${formatCost(x.cost_usd)} -> ${formatCost(y.cost_usd)} (${change(x.cost_usd, y.cost_usd)})`,
      `${formatDuration(x.latency_seconds * 1000)} -> ${formatDuration(y.latency_seconds * 1000)} (${change(x.latency_seconds, y.latency_seconds)})`,
      `${formatTokens(x.total_tokens)} -> ${formatTokens(y.total_tokens)} (${change(x.total_tokens, y.total_tokens)})`,
    ];
  });
  const trials = mean([a.repeat, b.repeat]);
  if (trials < 3)
    warnings.push(
      "With so few trials, differences this size can be noise. Try --repeat 3 or more.",
    );
  return [
    `${a.run_id} -> ${b.run_id}`,
    "",
    ids.length > 0 ? table([...HEADERS], body) : "The runs have no architecture in common.",
    ...(warnings.length > 0 ? ["", ...warnings] : []),
  ].join("\n");
}
