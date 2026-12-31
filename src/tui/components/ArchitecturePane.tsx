import { Box, Text } from "ink";
import { type ArchitectureMetrics, elapsedMs } from "../../metrics/collector.ts";
import { formatDuration } from "../../output/format.ts";
import { ARCHITECTURE_LABELS } from "../../types.ts";
import { COLORS, paneState } from "../theme.ts";
import { Field } from "./Field.tsx";
import { MetricsBar } from "./MetricsBar.tsx";
import { Panel } from "./Panel.tsx";
import { ProgressBar } from "./ProgressBar.tsx";
import { ToolCallLog } from "./ToolCallLog.tsx";

interface Props {
  metrics: ArchitectureMetrics;
  maxTurns: number;
  now: number;
  width: number;
  height: number;
}

const FIXED_LINES = 8;

export function ArchitecturePane({ metrics, maxTurns, now, width, height }: Props) {
  const color = COLORS[metrics.id];
  const state = paneState(metrics);
  const tools = Object.entries(metrics.toolCalls)
    .sort(([, a], [, b]) => b - a)
    .map(([name, count]) => `${name}(${count})`)
    .join(" ");
  const finished = metrics.endedAt !== undefined;
  const waiting = metrics.grading ? "Grading" : "Waiting to be graded";
  const grade = metrics.score === undefined ? waiting : `Scored ${metrics.score}/10`;
  return (
    <Panel title={ARCHITECTURE_LABELS[metrics.id]} color={color} width={width} height={height}>
      {/* Never shrinks, so a short pane loses lines from the bottom instead of overlapping them. */}
      <Box flexDirection="column" flexShrink={0}>
        <Box justifyContent="space-between">
          <Text bold color={state.color} wrap="truncate">
            {state.icon} {state.label}
          </Text>
          <Text>{formatDuration(elapsedMs(metrics, now))}</Text>
        </Box>
        <Field label="Phase">{finished ? grade : metrics.phase}</Field>
        <MetricsBar metrics={metrics} />
        <Field label="Tools">{tools}</Field>
        <Box>
          <Box width={16} flexShrink={0}>
            <Field label="Turns">
              {metrics.turns}/{maxTurns}
            </Field>
          </Box>
          <ProgressBar value={metrics.turns} max={maxTurns} width={width - 20} color={color} />
        </Box>
      </Box>
      <Box flexGrow={1} flexDirection="column" justifyContent="flex-end" overflow="hidden">
        {metrics.error ? (
          <Text color="red">{metrics.error}</Text>
        ) : (
          <ToolCallLog activity={metrics.activity} height={height - FIXED_LINES - 1} />
        )}
      </Box>
    </Panel>
  );
}
