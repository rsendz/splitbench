import { Box, Text, type TextProps, useWindowSize } from "ink";
import type { Diff, DiffLine } from "../../output/diff.ts";
import { displayPath } from "../../output/format.ts";
import { ARCHITECTURE_LABELS, type ArchitectureId } from "../../types.ts";
import { Panel } from "../components/Panel.tsx";
import { StatusBar } from "../components/StatusBar.tsx";
import { COLORS } from "../theme.ts";

/** The panel's edges, the summary with a blank line, and the status bar. */
export const DIFF_FIXED_LINES = 6;

const STYLES: Record<DiffLine["kind"], TextProps> = {
  file: { bold: true },
  meta: { dimColor: true },
  hunk: { color: "cyan" },
  added: { color: "green" },
  removed: { color: "red" },
  context: {},
};

interface Props {
  id: ArchitectureId;
  file?: string;
  diff?: Diff;
  /** The diff's lines, cut to the width of the screen. */
  lines: DiffLine[];
  /** How many lines are scrolled out at the top. */
  offset: number;
}

/** What one architecture changed in its last trial. */
export function DiffView({ id, file, diff, lines, offset }: Props) {
  const { columns, rows } = useWindowSize();
  const height = Math.max(1, rows - DIFF_FIXED_LINES);
  const end = Math.min(lines.length, offset + height);
  return (
    <Box flexDirection="column" height={rows} overflow="hidden">
      <Panel
        title={`${ARCHITECTURE_LABELS[id]} changes`}
        color={COLORS[id]}
        width={columns}
        height={rows - 2}
      >
        {diff && diff.lines.length > 0 ? (
          <Box flexDirection="column" gap={1}>
            <Box justifyContent="space-between" flexShrink={0}>
              <Text>
                {diff.files} {diff.files === 1 ? "file" : "files"}{" "}
                <Text color="green">+{diff.added}</Text> <Text color="red">-{diff.removed}</Text>
              </Text>
              <Text dimColor>
                {offset + 1}-{end} of {lines.length}
              </Text>
            </Box>
            <Box flexDirection="column">
              {lines.slice(offset, end).map((line, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the lines never change
                <Text key={offset + i} wrap="truncate" {...STYLES[line.kind]}>
                  {line.text || " "}
                </Text>
              ))}
            </Box>
          </Box>
        ) : (
          <Text>{emptyMessage(file, diff)}</Text>
        )}
      </Panel>
      <StatusBar
        items={[file ? displayPath(file) : ""]}
        keys={[
          ["←→", "switch"],
          ["↑↓", "scroll"],
          ["v", "log"],
          ["d", "back"],
          ["q", "quit"],
        ]}
      />
    </Box>
  );
}

function emptyMessage(file?: string, diff?: Diff): string {
  if (!file) return "This architecture did not run.";
  return diff ? "It changed nothing." : "The saved diff is missing.";
}
