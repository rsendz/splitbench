import { Box, Text } from "ink";
import { type ArchitectureMetrics, elapsedMs } from "../../metrics/collector.ts";
import { formatDuration, STATUS_LABELS } from "../../output/format.ts";
import { ARCHITECTURE_LABELS } from "../../types.ts";
import { COLORS, statusColor } from "../theme.ts";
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
  const tools = Object.entries(metrics.toolCalls)
    .sort(([, a], [, b]) => b - a)
    .map(([name, count]) => `${name}(${count})`)
    .join(" ");
  const finished = metrics.endedAt !== undefined;
  const grade = metrics.score === undefined ? "Grading" : `Scored ${metrics.score}/10`;
  return (
    <Panel title={ARCHITECTURE_LABELS[metrics.id]} color={color} width={width} height={height}>
      <Box justifyContent="space-between">
        <Text color={statusColor(metrics.status)} wrap="truncate">
          ● {STATUS_LABELS[metrics.status]}
        </Text>
        <Text>{formatDuration(elapsedMs(metrics, now))}</Text>
      </Box>
      <Text wrap="truncate">
        <Text dimColor>Phase </Text>
        {finished ? grade : metrics.phase}
      </Text>
      <MetricsBar metrics={metrics} />
      <Text wrap="truncate">
        <Text dimColor>Tools </Text>
        {tools}
      </Text>
      <Box>
        <Text dimColor>Turns </Text>
        <Box width={8} flexShrink={0}>
          <Text>
            {metrics.turns}/{maxTurns}
          </Text>
        </Box>
        <ProgressBar value={metrics.turns} max={maxTurns} width={width - 19} color={color} />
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
