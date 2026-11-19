import { render } from "ink-testing-library";
import { afterEach, expect, test, vi } from "vitest";
import { applyEvent, newMetrics } from "../../src/metrics/collector.ts";
import { App } from "../../src/tui/App.tsx";
import { ArchitecturePane } from "../../src/tui/components/ArchitecturePane.tsx";
import { RunStore } from "../../src/tui/store.ts";
import type { ArchitectureEvent, LoggedEvent } from "../../src/types.ts";
import { mockResult } from "../fixtures/mock-result.ts";

const info: Extract<LoggedEvent, { type: "run" }>["info"] = {
  runId: "run-1",
  task: "demo",
  description: "A demo",
  model: "sonnet",
  effort: "high",
  credential: "plan",
  architectures: ["single", "fan_out"],
  maxTurns: 50,
  maxBudgetUsd: 2,
  repeat: 1,
  parallel: true,
};

const events: ArchitectureEvent[] = [
  { type: "start" },
  { type: "phase", phase: "Working" },
  {
    type: "turn",
    callId: "1",
    agent: "agent",
    estimate: {
      inputTokens: 1200,
      outputTokens: 340,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costUsd: 0.14,
    },
  },
  { type: "tool", agent: "agent", tool: "Edit", detail: "src/app.js" },
];

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
afterEach(() => void vi.useRealTimers());

test("a pane shows what its architecture is doing", () => {
  const metrics = events.reduce((m, e, i) => applyEvent(m, e, i * 1000), newMetrics("single"));
  const { lastFrame } = render(
    <ArchitecturePane metrics={metrics} maxTurns={50} now={83_000} width={50} height={13} />,
  );
  expect(lastFrame()).toMatchSnapshot();
});

test("a short pane keeps its first lines", () => {
  const metrics = events.reduce((m, e, i) => applyEvent(m, e, i * 1000), newMetrics("single"));
  const { lastFrame } = render(
    <ArchitecturePane metrics={metrics} maxTurns={50} now={83_000} width={50} height={6} />,
  );
  expect(lastFrame()?.split("\n")).toHaveLength(6);
  for (const text of ["Running", "Phase", "Tokens", "Cost"]) expect(lastFrame()).toContain(text);
});

test("a pane shows why a run failed", () => {
  const metrics = applyEvent(
    newMetrics("single"),
    { type: "end", status: "timeout", error: "Ran out of time" },
    1,
  );
  const { lastFrame } = render(
    <ArchitecturePane metrics={metrics} maxTurns={50} now={1} width={50} height={13} />,
  );
  expect(lastFrame()).toContain("Timed out");
  expect(lastFrame()).toContain("Ran out of time");
});

test("goes from the race to the results and into the details", async () => {
  const store = new RunStore();
  const onQuit = vi.fn();
  const onRerun = vi.fn();
  const { lastFrame, stdin } = render(
    <App store={store} onQuit={onQuit} onRerun={onRerun} onExport={() => "/tmp/report.md"} />,
  );
  store.dispatch({ at: 0, type: "run", info });
  for (const event of events) store.dispatch({ at: 1000, type: "arch", arch: "single", event });
  await settle();
  expect(lastFrame()).toContain("Edit(1)");
  expect(lastFrame()).toContain("Fan-Out");

  store.dispatch({ at: 2000, type: "done" });
  store.finish({ result: mockResult(), directory: "/tmp/run-1" });
  await settle();
  expect(lastFrame()).toMatchSnapshot();

  stdin.write("e");
  await settle();
  expect(lastFrame()).toContain("Exported to /tmp/report.md");
  stdin.write("d");
  await settle();
  expect(lastFrame()).toContain("2/3 validation");
  stdin.write("\u001B[C");
  await settle();
  expect(lastFrame()).toContain("Timed out");
  stdin.write("d");
  stdin.write("r");
  stdin.write("q");
  await settle();
  expect(onRerun).toHaveBeenCalledOnce();
  expect(onQuit).toHaveBeenCalledOnce();
});
