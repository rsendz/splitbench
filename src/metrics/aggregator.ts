import type { ArchitectureId } from "../types.ts";
import type { ArchitectureResult, StageResult, TrialResult, Winner } from "./types.ts";

export function mean(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, v) => sum + v, 0) / values.length;
}

/** Sample standard deviation. Zero for a single value. */
export function deviation(values: number[]): number {
  if (values.length < 2) return 0;
  const average = mean(values);
  return Math.sqrt(values.reduce((sum, v) => sum + (v - average) ** 2, 0) / (values.length - 1));
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

export function summarize(trials: TrialResult[]): ArchitectureResult {
  const average = (pick: (t: TrialResult) => number, digits: number) =>
    round(mean(trials.map(pick)), digits);
  const spread = (pick: (t: TrialResult) => number, digits: number) =>
    round(deviation(trials.map(pick)), digits);
  const averageRecord = (pick: (t: TrialResult) => Record<string, number>, digits: number) => {
    const keys = new Set(trials.flatMap((t) => Object.keys(pick(t))));
    return Object.fromEntries(
      [...keys].map((key) => [key, average((t) => pick(t)[key] ?? 0, digits)]),
    );
  };
  return {
    successes: trials.filter((t) => t.status === "success").length,
    score: average((t) => t.score, 2),
    cost_usd: average((t) => t.cost_usd, 6),
    stages: averageStages(trials),
    latency_seconds: average((t) => t.latency_seconds, 2),
    total_tokens: average((t) => t.total_tokens, 0),
    input_tokens: average((t) => t.input_tokens, 0),
    output_tokens: average((t) => t.output_tokens, 0),
    turns: average((t) => t.turns, 1),
    tool_calls: averageRecord((t) => t.tool_calls, 1),
    rubric_scores: averageRecord((t) => t.rubric_scores, 2),
    spread: {
      score: spread((t) => t.score, 2),
      cost_usd: spread((t) => t.cost_usd, 6),
      latency_seconds: spread((t) => t.latency_seconds, 2),
      total_tokens: spread((t) => t.total_tokens, 0),
    },
    trials,
  };
}

function averageStages(trials: TrialResult[]): StageResult[] | undefined {
  if (trials.length === 0 || trials.some((t) => !t.stages)) return undefined;
  const all = trials.flatMap((t) => t.stages ?? []);
  return [...new Set(all.map((s) => s.agent))].map((agent) => {
    const same = all.filter((s) => s.agent === agent);
    const total = same.reduce((sum, s) => sum + s.cost_usd, 0);
    return {
      agent,
      cost_usd: round(total / trials.length, 6),
      estimated: same.some((s) => s.estimated),
    };
  });
}

/** Scores this close are a tie. One opinion of the judge should not decide the winner. */
export const TIE_POINTS = 0.5;

/** An architecture that failed any of its trials is not in the running. */
export function pickWinners(results: Partial<Record<ArchitectureId, ArchitectureResult>>): Winner {
  const eligible = (Object.entries(results) as [ArchitectureId, ArchitectureResult][]).filter(
    ([, r]) => r.trials.length > 0 && r.successes === r.trials.length,
  );
  const bestOf = (
    candidates: typeof eligible,
    ...keys: ((r: ArchitectureResult) => number)[]
  ): ArchitectureId | null => {
    const sorted = candidates.toSorted(([, a], [, b]) => {
      for (const key of keys) {
        const difference = key(a) - key(b);
        if (difference !== 0) return difference;
      }
      return 0;
    });
    return sorted[0]?.[0] ?? null;
  };
  const best = (...keys: ((r: ArchitectureResult) => number)[]) => bestOf(eligible, ...keys);
  const score = (r: ArchitectureResult) => -r.score;
  const cost = (r: ArchitectureResult) => r.cost_usd;
  const latency = (r: ArchitectureResult) => r.latency_seconds;
  const top = Math.max(...eligible.map(([, r]) => r.score));
  const tied = eligible.filter(([, r]) => round(top - r.score, 2) <= TIE_POINTS);
  return {
    accuracy: best(score, cost, latency),
    cost: best(cost),
    speed: best(latency),
    tokens: best((r) => r.total_tokens),
    overall: bestOf(tied, cost, latency),
    tied: tied.length > 1 ? tied.map(([id]) => id) : undefined,
  };
}
