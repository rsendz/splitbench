import { Text } from "ink";
import { type ArchitectureMetrics, isEstimate, usageOf } from "../../metrics/collector.ts";
import { formatCost, formatTokens } from "../../output/format.ts";
import { tokensIn } from "../../types.ts";

export function MetricsBar({ metrics }: { metrics: ArchitectureMetrics }) {
  const usage = usageOf(metrics);
  const about = isEstimate(metrics) ? "~" : "";
  return (
    <>
      <Text wrap="truncate">
        <Text dimColor>Tokens </Text>
        {about}
        {formatTokens(tokensIn(usage))} in / {about}
        {formatTokens(usage.outputTokens)} out
      </Text>
      <Text wrap="truncate">
        <Text dimColor>Cost </Text>
        {about}
        {formatCost(usage.costUsd)}
      </Text>
    </>
  );
}
