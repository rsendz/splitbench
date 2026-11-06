import { Box, Text } from "ink";
import type { ReactNode } from "react";

interface Props {
  title: string;
  color?: string;
  width: number;
  height?: number;
  children: ReactNode;
}

/** A bordered box with its title set into the top edge, which Ink cannot draw itself. */
export function Panel({ title, color, width, height, children }: Props) {
  const label = ` ${title} `.slice(0, Math.max(0, width - 4));
  return (
    <Box flexDirection="column" width={width} height={height}>
      <Text color={color} wrap="truncate">
        ╭─<Text bold>{label}</Text>
        {"─".repeat(Math.max(0, width - label.length - 3))}╮
      </Text>
      <Box
        flexDirection="column"
        borderStyle="round"
        borderTop={false}
        borderColor={color}
        paddingX={1}
        flexGrow={1}
        overflow="hidden"
      >
        {children}
      </Box>
    </Box>
  );
}
