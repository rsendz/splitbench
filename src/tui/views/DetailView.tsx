import path from "node:path";
import { Box, Text, useWindowSize } from "ink";
import { type ArchitectureMetrics, stageCosts } from "../../metrics/collector.ts";
import {
  displayPath,
  formatCost,
  formatDuration,
  formatStages,
  formatTokens,
  STATUS_LABELS,
} from "../../output/format.ts";
import { ARCHITECTURE_LABELS, type ArchitectureId } from "../../types.ts";
import { Panel } from "../components/Panel.tsx";
import { StatusBar } from "../components/StatusBar.tsx";
import { ToolCallLog } from "../components/ToolCallLog.tsx";
import type { Finished } from "../store.ts";
import { COLORS, statusColor } from "../theme.ts";

interface Props {
  finished: Finished;
  id: ArchitectureId;
  metrics?: ArchitectureMetrics;
  offset: number;
}

/** One architecture's last trial: what it scored, what it used and what it did. */
export function DetailView({ finished, id, metrics, offset }: Props) {
  const { columns, rows } = useWindowSize();
  const trial = finished.result.results[id]?.trials.at(-1);
  const criteria = Object.entries(trial?.rubric_scores ?? {});
  const nameWidth = Math.max(0, ...criteria.map(([name]) => name.length));
  // Runs from before 1.2 did not save this, but their event log has it.
  const stages = formatStages(trial?.stages ?? (metrics && stageCosts(metrics)));
  const stageLines = wrapItems(stages, columns - 4);
  return (
    <Box flexDirection="column" height={rows} overflow="hidden">
      <Panel title={ARCHITECTURE_LABELS[id]} color={COLORS[id]} width={columns} height={rows - 2}>
        {trial ? (
          <Box flexDirection="column" gap={1} flexGrow={1} overflow="hidden">
            <Box flexDirection="column" flexShrink={0}>
              <Text>
                <Text color={statusColor(trial.status)}>{STATUS_LABELS[trial.status]}</Text>
                {`  ${trial.score}/10  ${formatCost(trial.cost_usd)}  ${formatDuration(trial.latency_seconds * 1000)}  ${trial.turns} turns  ${trial.subagents} ${trial.subagents === 1 ? "subagent" : "subagents"}`}
              </Text>
              {trial.error && <Text color="red">{trial.error}</Text>}
              {trial.slept_seconds && (
                <Text color="red">
                  The computer slept for {formatDuration(trial.slept_seconds * 1000)}
                </Text>
              )}
              {trial.judge_error && <Text color="red">The judge failed: {trial.judge_error}</Text>}
              <Text>
                {formatTokens(trial.input_tokens)} in ({formatTokens(trial.cache_read_tokens)} from
                cache) / {formatTokens(trial.output_tokens)} out
              </Text>
              <Text>
                {Object.entries(trial.tool_calls)
                  .map(([name, count]) => `${name}(${count})`)
                  .join(" ")}
              </Text>
              {stageLines.map((line) => (
                <Text key={line}>{line}</Text>
              ))}
            </Box>
            <Box flexDirection="column" flexShrink={0}>
              {criteria.map(([name, points]) => (
                <Text key={name} wrap="truncate">
                  <Text
                    color={
                      points === 0
                        ? "red"
                        : points === finished.result.rubric_points[name]
                          ? "green"
                          : "yellow"
                    }
                  >
                    {`${points}/${finished.result.rubric_points[name]}`.padStart(5)}{" "}
                  </Text>
                  {name.padEnd(nameWidth)}{" "}
                  <Text dimColor>{lastLine(trial.rubric_details[name] ?? "")}</Text>
                </Text>
              ))}
            </Box>
            <ToolCallLog
              activity={metrics?.activity ?? []}
              height={rows - criteria.length - stageLines.length - 11}
              offset={offset}
            />
          </Box>
        ) : (
          <Text>This architecture did not run.</Text>
        )}
      </Panel>
      <StatusBar
        items={[trial ? displayPath(path.join(finished.directory, trial.diff_file)) : ""]}
        keys={[
          ["←→", "switch"],
          ["↑↓", "scroll"],
          ["v", "changes"],
          ["d", "back"],
          ["q", "quit"],
        ]}
      />
    </Box>
  );
}

/** Breaks between items only. The height of the log depends on the number of lines. */
function wrapItems(items: string[], width: number): string[] {
  const lines: string[] = [];
  for (const item of items) {
    const longer = `${lines.at(-1)}  ${item}`;
    if (lines.length > 0 && longer.length <= width) lines[lines.length - 1] = longer;
    else lines.push(item);
  }
  return lines;
}

const lastLine = (text: string) => text.trim().split("\n").at(-1) ?? "";
