import { expect, test } from "vitest";
import { deviation, pickWinners, summarize } from "../../src/metrics/aggregator.ts";
import { applyEvent, isEstimate, newMetrics, usageOf } from "../../src/metrics/collector.ts";
import { estimateCost } from "../../src/metrics/pricing.ts";
import type { TrialResult } from "../../src/metrics/types.ts";
import { type ArchitectureEvent, NO_USAGE } from "../../src/types.ts";

const usage = (outputTokens: number, costUsd: number) => ({ ...NO_USAGE, outputTokens, costUsd });
const play = (events: ArchitectureEvent[]) =>
  events.reduce((m, event, i) => applyEvent(m, event, i * 1000), newMetrics("single"));

test("replaces the estimate with the real usage when a call ends", () => {
  const turn: ArchitectureEvent = {
    type: "turn",
    callId: "1",
    agent: "a",
    estimate: usage(10, 0.1),
  };
  const running = play([{ type: "start" }, turn, turn]);
  expect(usageOf(running)).toMatchObject({ outputTokens: 20, costUsd: 0.2 });
  expect(isEstimate(running)).toBe(true);

  const ended = applyEvent(running, { type: "call_end", callId: "1", usage: usage(33, 0.5) }, 0);
  expect(usageOf(ended)).toMatchObject({ outputTokens: 33, costUsd: 0.5 });
  expect(isEstimate(ended)).toBe(false);
  expect(ended.turns).toBe(2);
});

test("keeps the estimate, and says so, when a call dies without reporting", () => {
  const m = play([
    { type: "turn", callId: "1", agent: "a", estimate: usage(10, 0.1) },
    { type: "call_end", callId: "1", usage: null },
  ]);
  expect(usageOf(m).costUsd).toBe(0.1);
  expect(isEstimate(m)).toBe(true);
});

test("prices a known model and gives up on others", () => {
  const million = { ...NO_USAGE, inputTokens: 1e6, outputTokens: 1e6 };
  expect(estimateCost("claude-sonnet-5-5", million)).toBeCloseTo(12);
  expect(estimateCost("claude-sonnet-4-6", million)).toBeCloseTo(18);
  expect(estimateCost("something-else", million)).toBe(0);
});

function trial(changes: Partial<TrialResult>): TrialResult {
  return {
    trial: 1,
    status: "success",
    score: 5,
    cost_usd: 1,
    estimated: false,
    latency_seconds: 10,
    total_tokens: 100,
    input_tokens: 80,
    cache_read_tokens: 0,
    cache_write_tokens: 0,
    output_tokens: 20,
    turns: 3,
    subagents: 0,
    tool_calls: {},
    rubric_scores: {},
    rubric_details: {},
    diff_file: "",
    ...changes,
  };
}

test("averages trials and measures their spread", () => {
  const result = summarize([
    trial({ score: 8, tool_calls: { Read: 4 } }),
    trial({ score: 10, tool_calls: { Edit: 1 } }),
  ]);
  expect(result).toMatchObject({ score: 9, successes: 2, tool_calls: { Read: 2, Edit: 0.5 } });
  expect(result.spread.score).toBeCloseTo(1.41);
  expect(deviation([3])).toBe(0);
});

test("the best score wins, then the lower cost, and failures never do", () => {
  const winner = pickWinners({
    single: summarize([trial({ score: 9, cost_usd: 0.5 })]),
    pipeline: summarize([trial({ score: 9, cost_usd: 0.3, latency_seconds: 30 })]),
    fan_out: summarize([
      trial({ score: 10, cost_usd: 0.1, latency_seconds: 1, status: "timeout" }),
    ]),
  });
  expect(winner).toMatchObject({ overall: "pipeline", cost: "pipeline", speed: "single" });
  expect(pickWinners({ single: summarize([trial({ status: "error" })]) }).overall).toBeNull();
  expect(pickWinners({ single: summarize([]) }).overall).toBeNull();
});

test("scores that are too close to call are a tie, which cost decides", () => {
  const at = (score: number, cost_usd: number) => summarize([trial({ score, cost_usd })]);
  const close = pickWinners({
    single: at(9.5, 0.1),
    pipeline: at(10, 0.3),
    fan_out: at(9.4, 0.01),
  });
  expect(close).toMatchObject({
    overall: "single",
    accuracy: "pipeline",
    tied: ["single", "pipeline"],
  });
  const clear = pickWinners({ single: at(9.4, 0.1), pipeline: at(10, 0.3) });
  expect(clear.overall).toBe("pipeline");
  expect(clear.tied).toBeUndefined();
});
