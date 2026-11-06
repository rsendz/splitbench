import type { ArchitectureMetrics } from "../metrics/collector.ts";
import type { ArchitectureId } from "../types.ts";

// Named ANSI colors, so the terminal's own theme decides how they look.
export const COLORS: Record<ArchitectureId, string> = {
  single: "cyan",
  pipeline: "magenta",
  fan_out: "yellow",
  hierarchical: "blue",
};

export function statusColor(status: ArchitectureMetrics["status"]): string | undefined {
  if (status === "running" || status === "success") return "green";
  if (status === "pending") return undefined;
  return "red";
}
