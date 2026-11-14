import { Box, Text } from "ink";

interface Props {
  items: string[];
  keys: [key: string, action: string][];
}

export function StatusBar({ items, keys }: Props) {
  return (
    <Box paddingX={1} justifyContent="space-between" height={1} flexGrow={1}>
      <Text wrap="truncate">{items.filter(Boolean).join("  │  ")}</Text>
      <Box flexShrink={0} marginLeft={2} gap={2}>
        {keys.map(([key, action]) => (
          <Text key={key}>
            <Text bold>{key}</Text> {action}
          </Text>
        ))}
      </Box>
    </Box>
  );
}
