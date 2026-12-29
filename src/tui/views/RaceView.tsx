import { Box, Text, useWindowSize } from "ink";
import type { RunState } from "../../metrics/collector.ts";
import { formatCost, formatDuration } from "../../output/format.ts";
import { ArchitecturePane } from "../components/ArchitecturePane.tsx";
import { StatusBar } from "../components/StatusBar.tsx";

const MIN_PANE_WIDTH = 40;
/** Room for the status, phase and tokens. The rest is cut off first. */
const MIN_PANE_HEIGHT = 5;

interface Props {
  run: RunState;
  now: number;
  credential: string;
  costLimitUsd?: number;
  stopping: boolean;
}

export function RaceView({ run, now, credential, costLimitUsd, stopping }: Props) {
  const { columns, rows } = useWindowSize();
  const { info, metrics } = run;
  const perRow = metrics.length > 1 && columns >= MIN_PANE_WIDTH * 2 ? 2 : 1;
  const lines = Math.max(1, Math.ceil(metrics.length / perRow));
  const height = Math.max(MIN_PANE_HEIGHT, Math.floor((rows - 2) / lines));
  const width = Math.floor(columns / perRow);
  return (
    <Box flexDirection="column" height={rows} overflow="hidden">
      <Box flexWrap="wrap" flexGrow={1} alignContent="flex-start" overflow="hidden">
        {metrics.length === 0 && <Text> Preparing the project...</Text>}
        {metrics.map((m) => (
          <ArchitecturePane
            key={m.id}
            metrics={m}
            maxTurns={info?.maxTurns ?? 0}
            now={now}
            width={width}
            height={height}
          />
        ))}
      </Box>
      <StatusBar
        items={[
          stopping ? "Stopping, then grading what finished" : "",
          formatDuration(now),
          info && info.repeat > 1 ? `Trial ${run.trial}/${info.repeat}` : "",
          info?.task ?? "",
          info ? `${info.model} · ${credential}` : "",
          costLimitUsd ? `limit ${formatCost(costLimitUsd)}` : "",
        ]}
        keys={[["q", stopping ? "stop now" : "quit"]]}
      />
    </Box>
  );
}
