import { Box, Text, useWindowSize } from "ink";
import { COST_NOTE, displayPath } from "../../output/format.ts";
import { resumedNote, tieNote, winnerLines } from "../../output/report.ts";
import type { ArchitectureId } from "../../types.ts";
import { ComparisonTable } from "../components/ComparisonTable.tsx";
import { Panel } from "../components/Panel.tsx";
import { StatusBar } from "../components/StatusBar.tsx";
import type { Finished } from "../store.ts";

interface Props {
  finished: Finished;
  selected?: ArchitectureId;
  message?: string;
  canRerun: boolean;
}

export function ResultsView({ finished, selected, message, canRerun }: Props) {
  const { columns } = useWindowSize();
  const { result, directory } = finished;
  const width = Math.min(columns, 92);
  const tie = tieNote(result);
  const resumed = resumedNote(result);
  return (
    <Box flexDirection="column">
      <Panel title="splitbench results" width={width}>
        <Box flexDirection="column" paddingY={1} gap={1}>
          <Box flexDirection="column">
            <Text bold>{result.task}</Text>
            <Text>{result.description}</Text>
            <Text dimColor>
              {result.model}, {result.effort} effort
              {result.repeat > 1 ? `, ${result.repeat} trials` : ""}
              {result.pipeline_retry ? ", with pipeline retry" : ""}
            </Text>
          </Box>
          {result.stopped && <Text color="red">Stopped early. {result.stopped}</Text>}
          {resumed && <Text>{resumed}</Text>}
          <ComparisonTable result={result} selected={selected} />
          <Box flexDirection="column">
            {winnerLines(result).map(([label, value]) => (
              <Text key={label}>
                <Text dimColor>{label.padEnd(15)}</Text>
                {value}
              </Text>
            ))}
          </Box>
          {tie && <Text>{tie}</Text>}
          <Text dimColor>{COST_NOTE[result.credential]}</Text>
          <Text>{message ?? `Saved to ${displayPath(directory)}`}</Text>
        </Box>
      </Panel>
      <Box width={width}>
        <StatusBar
          items={[]}
          keys={[
            ["↑↓", "select"],
            ["d", "details"],
            ["e", "export"],
            ...(canRerun ? ([["r", "run again"]] as [string, string][]) : []),
            ["q", "quit"],
          ]}
        />
      </Box>
    </Box>
  );
}
