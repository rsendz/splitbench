import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { pickWinners, summarize } from "../../src/metrics/aggregator.ts";
import { readEventLog } from "../../src/output/event-log.ts";
import { formatCost, formatDuration, formatTokens } from "../../src/output/format.ts";
import { listRuns, readResult, resolveRun, writeResult } from "../../src/output/json-writer.ts";
import { plainReporter } from "../../src/output/plain.ts";
import { compareReport, markdownReport, textReport } from "../../src/output/report.ts";
import { mockResult, mockTrial } from "../fixtures/mock-result.ts";
import { tempDir } from "../helpers.ts";

test("formats numbers", () => {
  expect([0, 999, 1234, 999_960].map(formatTokens)).toEqual(["0", "999", "1.2k", "1.00M"]);
  expect([0, 0.0064, 0.224].map(formatCost)).toEqual(["$0.00", "$0.0064", "$0.22"]);
  expect([900, 59_900, 124_000].map(formatDuration)).toEqual(["0s", "59s", "2m 04s"]);
});

test("the text report", () => {
  expect(textReport(mockResult())).toMatchSnapshot();
});

test("the Markdown report", () => {
  expect(markdownReport(mockResult())).toMatchSnapshot();
});

test("both reports show the cost of each agent, unless there is only one", () => {
  const stages = [
    { agent: "coordinator", cost_usd: 0.05, estimated: true },
    { agent: "implementer", cost_usd: 0.15, estimated: true },
  ];
  const alone = [{ agent: "agent", cost_usd: 0.1, estimated: false }];
  const results = {
    single: summarize([mockTrial({ stages: alone })]),
    hierarchical: summarize([mockTrial({ stages })]),
  };
  const expected = "coordinator ~$0.0500 (25%), implementer ~$0.15 (75%)";
  expect(textReport(mockResult({ results }))).toContain(`  Hierarchical  ${expected}`);
  expect(markdownReport(mockResult({ results }))).toContain(`- Hierarchical: ${expected}`);
  expect(textReport(mockResult({ results }))).not.toContain("agent $0.1");
  expect(textReport(mockResult())).not.toContain("Cost by agent");
});

test("repeated runs show their spread and count failures", () => {
  const single = summarize([mockTrial({ score: 8 }), mockTrial({ score: 10, status: "error" })]);
  const text = textReport(mockResult({ repeat: 2, results: { single } }));
  expect(text).toContain("9.0 ±1.4");
  expect(text).toContain("1 of 2 did not finish");
});

test("a run that was never graded has no score", () => {
  const single = summarize([mockTrial({ status: "cancelled", score: 0, rubric_scores: {} })]);
  expect(textReport(mockResult({ results: { single } }))).toMatch(/Single Agent {2}- +\$0\.22/);
});

test("comparing points out what makes it unfair", () => {
  const after = mockResult({
    run_id: "run-2",
    model: "claude-haiku-5-5",
    results: { single: summarize([mockTrial({ cost_usd: 0.11 })]) },
  });
  const text = compareReport(mockResult(), after);
  expect(text).toContain("$0.22 -> $0.11 (-50%)");
  expect(text).toContain("differ in model");
  expect(text).toContain("--repeat");
  expect(text).not.toContain("Fan-Out");
});

test("a run with a pipeline retry says so, and is not compared silently", () => {
  const retry = mockResult({ pipeline_retry: true });
  expect(textReport(retry)).toContain("in parallel, with pipeline retry");
  expect(compareReport(mockResult(), retry)).toContain("Only one of the runs let the pipeline");
  expect(compareReport(mockResult(), mockResult({ pipeline_retry: false }))).not.toContain("retry");
});

test("finds runs by id, directory or file, newest first", async () => {
  const dir = await tempDir({ "unfinished/events.jsonl": "" });
  writeResult(path.join(dir, "run-1", "result.json"), mockResult());
  writeResult(
    path.join(dir, "run-2", "result.json"),
    mockResult({ run_id: "run-2", timestamp: "2027-02-01T00:00:00.000Z" }),
  );
  expect(listRuns(dir).map((r) => r.result.run_id)).toEqual(["run-2", "run-1"]);
  expect(readResult(resolveRun("run-1", dir)).run_id).toBe("run-1");
  expect(resolveRun(path.join(dir, "run-1"), "/nowhere")).toBe(
    path.join(dir, "run-1", "result.json"),
  );
  expect(() => resolveRun("run-9", dir)).toThrow(/No run called/);
  fs.writeFileSync(path.join(dir, "other.json"), "{}");
  expect(() => readResult(path.join(dir, "other.json"))).toThrow(/not a splitbench result/);
});

test("reads an event log whose last line was cut off", async () => {
  const dir = await tempDir({
    "a.jsonl": '{"at":0,"type":"run"}\n{"at":1,"type":"tri',
    "b.jsonl": "{}\n",
  });
  expect(readEventLog(path.join(dir, "a.jsonl"))).toHaveLength(1);
  expect(() => readEventLog(path.join(dir, "b.jsonl"))).toThrow(/not a splitbench event log/);
});

test("plain output covers the milestones, and tool calls when verbose", () => {
  const run = (verbose: boolean) => {
    const lines: string[] = [];
    const report = plainReporter(verbose, (line) => lines.push(line));
    const { task, description, model, effort, credential, parallel, repeat } = mockResult();
    report({
      at: 0,
      type: "run",
      info: {
        runId: "r",
        task,
        description,
        model,
        effort,
        credential,
        parallel,
        repeat,
        architectures: ["single"],
        maxTurns: 5,
        maxBudgetUsd: 1,
      },
    });
    const send = (at: number, event: object) =>
      report({ at, type: "arch", arch: "single", event } as Parameters<typeof report>[0]);
    send(0, { type: "start" });
    send(500, { type: "tool", agent: "agent", tool: "Read", detail: "a.js" });
    send(2000, { type: "end", status: "error", error: "boom" });
    return lines.join("\n");
  };
  expect(run(false)).toMatch(/Failed in 2s, \$0\.00: boom/);
  expect(run(false)).not.toContain("a.js");
  expect(run(true)).toContain("Read a.js");
});

test("a run during which the computer slept says so", () => {
  const single = summarize([mockTrial({ slept_seconds: 600 }), mockTrial()]);
  const report = textReport(mockResult({ results: { single } }));
  expect(report).toMatch(/Single Agent .*Computer slept/);
  expect(report).toContain("The computer slept during this run.");
  expect(textReport(mockResult())).not.toContain("slept");
});

test("a tie says that cost decided, and puts the winner first", () => {
  const at = (score: number, cost_usd: number) => summarize([mockTrial({ score, cost_usd })]);
  const results = { pipeline: at(10, 0.4), single: at(9.7, 0.1) };
  const report = textReport(mockResult({ results, winner: pickWinners(results) }));
  expect(report).toContain("Scores within 0.5 are a tie: Pipeline, Single Agent.");
  expect(report.indexOf("* Single Agent")).toBeLessThan(report.indexOf("  Pipeline"));
});
