import { Text } from "ink";

interface Props {
  value: number;
  max: number;
  width: number;
  color?: string;
}

/** How much of a limit has been used. It says nothing about how close the task is to done. */
export function ProgressBar({ value, max, width, color }: Props) {
  const size = Math.max(0, width);
  const share = Math.min(1, max > 0 ? value / max : 0);
  const filled = value > 0 ? Math.max(1, Math.round(share * size)) : 0;
  return (
    <Text wrap="truncate">
      <Text color={color}>{"█".repeat(Math.min(size, filled))}</Text>
      <Text dimColor>{"░".repeat(Math.max(0, size - filled))}</Text>
    </Text>
  );
}
