import { Box, Text } from "ink";
import type { BenchmarkResult } from "../../metrics/types.ts";
import { HEADERS, type Row, rows } from "../../output/report.ts";
import type { ArchitectureId } from "../../types.ts";
import { COLORS } from "../theme.ts";

const cells = (row: Row) => [row.label, row.score, row.cost, row.latency, row.tokens];

export function ComparisonTable({
  result,
  selected,
}: {
  result: BenchmarkResult;
  selected?: ArchitectureId;
}) {
  const body = rows(result);
  const widths = HEADERS.map((header, i) =>
    Math.max(header.length, ...body.map((row) => cells(row)[i]?.length ?? 0)),
  );
  return (
    <Box flexDirection="column">
      <Text dimColor wrap="truncate">
        {"    "}
        {HEADERS.map((header, i) => header.padEnd(widths[i] ?? 0)).join("   ")}
      </Text>
      {body.map((row) => {
        const [name = "", ...values] = cells(row);
        return (
          <Text key={row.id} wrap="truncate" bold={row.best}>
            {row.id === selected ? "› " : "  "}
            <Text color="yellow">{row.best ? "★ " : "  "}</Text>
            <Text color={COLORS[row.id]}>{name.padEnd(widths[0] ?? 0)}</Text>
            {values.map((value, i) => `   ${value.padEnd(widths[i + 1] ?? 0)}`).join("")}
            {row.note && <Text color="red">{`   ${row.note}`}</Text>}
          </Text>
        );
      })}
    </Box>
  );
}
