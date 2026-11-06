import { Box, Text } from "ink";
import type { Activity } from "../../metrics/collector.ts";

interface Props {
  activity: Activity[];
  height: number;
  /** How many of the newest entries to skip. */
  offset?: number;
}

export function ToolCallLog({ activity, height, offset = 0 }: Props) {
  if (height < 1) return null;
  const end = Math.max(0, activity.length - offset);
  const start = Math.max(0, end - height);
  return (
    <Box flexDirection="column">
      {activity.slice(start, end).map((entry, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: entries are only ever added at the end
        <Text key={start + i} wrap="truncate" dimColor={start + i < end - 1}>
          <Text bold>{entry.agent}</Text> {entry.text}
        </Text>
      ))}
    </Box>
  );
}
