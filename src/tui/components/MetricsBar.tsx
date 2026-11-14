import { type ArchitectureMetrics, isEstimate, usageOf } from "../../metrics/collector.ts";
import { formatCost, formatTokens } from "../../output/format.ts";
import { tokensIn } from "../../types.ts";
import { Field } from "./Field.tsx";

export function MetricsBar({ metrics }: { metrics: ArchitectureMetrics }) {
  const usage = usageOf(metrics);
  const about = isEstimate(metrics) ? "~" : "";
  return (
    <>
      <Field label="Tokens">
        {about}
        {formatTokens(tokensIn(usage))} in / {about}
        {formatTokens(usage.outputTokens)} out
      </Field>
      <Field label="Cost">
        {about}
        {formatCost(usage.costUsd)}
      </Field>
    </>
  );
}
