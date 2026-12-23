import { EMPTY_RUN, elapsedMs, reduceRun, usageOf } from "../metrics/collector.ts";
import { ARCHITECTURE_LABELS, type LoggedEvent } from "../types.ts";
import { formatCost, formatDuration, STATUS_LABELS } from "./format.ts";

/**
 * Progress as plain lines, for CI and pipes. `verbose` adds every tool call.
 * `history` is what happened before a run was resumed, which is not printed again.
 */
export function plainReporter(
  verbose: boolean,
  print: (line: string) => void,
  history: LoggedEvent[] = [],
) {
  let state = history.reduce(reduceRun, EMPTY_RUN);
  return (entry: LoggedEvent) => {
    state = reduceRun(state, entry);
    if (entry.type === "notice") print(entry.message);
    if (entry.type === "trial" && (state.info?.repeat ?? 1) > 1) print(`Trial ${entry.trial}`);
    if (entry.type !== "arch") return;
    const metrics = state.metrics.find((m) => m.id === entry.arch);
    if (!metrics) return;
    const { event } = entry;
    const say = (text: string) =>
      print(
        `${formatDuration(entry.at).padStart(7)}  ${ARCHITECTURE_LABELS[entry.arch].padEnd(12)}  ${text}`,
      );
    if (event.type === "phase") say(event.phase);
    if (event.type === "subagent") say(`${event.agent} started`);
    if (event.type === "tool" && verbose) say(`${event.agent}: ${event.tool} ${event.detail}`);
    if (event.type === "graded") say(`Scored ${event.score}/10`);
    if (event.type === "end") {
      say(
        `${STATUS_LABELS[event.status]} in ${formatDuration(elapsedMs(metrics, entry.at))}, ${formatCost(usageOf(metrics).costUsd)}${event.error && event.status !== "cancelled" ? `: ${event.error}` : ""}`,
      );
    }
  };
}
