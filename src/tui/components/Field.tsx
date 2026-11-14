import { Text } from "ink";
import type { ReactNode } from "react";

/** One line with a dimmed label, padded so the values line up. */
export function Field({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <Text wrap="truncate">
      <Text dimColor>{label.padEnd(8)}</Text>
      {children}
    </Text>
  );
}
