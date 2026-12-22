import { pickWinners, summarize } from "../../src/metrics/aggregator.ts";
import type { BenchmarkResult, TrialResult } from "../../src/metrics/types.ts";

export function mockTrial(changes: Partial<TrialResult> = {}): TrialResult {
  return {
    trial: 1,
    status: "success",
    score: 8,
    cost_usd: 0.22,
    estimated: false,
    latency_seconds: 111,
    total_tokens: 38_900,
    input_tokens: 28_100,
    cache_read_tokens: 20_000,
    cache_write_tokens: 5000,
    output_tokens: 10_800,
    turns: 18,
    subagents: 0,
    tool_calls: { Read: 12, Edit: 4 },
    rubric_scores: { validation: 2, tests_pass: 2 },
    rubric_details: { validation: "misses one case", tests_pass: "" },
    diff_file: "single-1.diff",
    ...changes,
  };
}

export function mockResult(changes: Partial<BenchmarkResult> = {}): BenchmarkResult {
  const results = {
    single: summarize([mockTrial()]),
    fan_out: summarize([
      mockTrial({
        status: "timeout",
        error: "Ran out of time after 300s",
        score: 4,
        cost_usd: 0.034,
      }),
    ]),
  };
  return {
    format: 1,
    run_id: "run-1",
    timestamp: "2027-01-02T14:30:22.000Z",
    splitbench_version: "0.1.0",
    task: "demo",
    description: "A demo",
    model: "claude-sonnet-5-6",
    effort: "high",
    credential: "plan",
    parallel: true,
    repeat: 1,
    max_turns: 50,
    max_budget_usd: 2,
    judged: false,
    judge_cost_usd: 0,
    rubric_points: { validation: 3, tests_pass: 2 },
    results,
    winner: pickWinners(results),
    ...changes,
  };
}
