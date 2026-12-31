import type { ArchitectureMetrics } from "../metrics/collector.ts";
import { STATUS_LABELS } from "../output/format.ts";
import type { ArchitectureId, RunStatus } from "../types.ts";

// Named ANSI colors, so the terminal's own theme decides how they look.
export const COLORS: Record<ArchitectureId, string> = {
  single: "cyan",
  pipeline: "magenta",
  fan_out: "yellow",
  hierarchical: "blue",
};

// The architectures take four of the six ANSI hues, so these come from the 256-color palette.
const ORANGE = "ansi256(208)";
const PINK = "ansi256(211)";

export function statusColor(status: RunStatus): string {
  return status === "success" ? "green" : "red";
}

interface PaneState {
  icon: string;
  label: string;
  color?: string;
}

/** The last step of a pipeline and of a fan-out. The other two don't have a fixed one. */
const LAST_PHASE = /^(Verifier|Merging)\b/;

/** What an architecture is doing right now, in more detail than its status. */
export function paneState({
  status,
  phase,
  turns,
  grading,
  score,
}: ArchitectureMetrics): PaneState {
  switch (status) {
    case "pending":
      return { icon: "○", label: STATUS_LABELS.pending, color: "gray" };
    case "running":
      if (turns === 0) return { icon: "○", label: "Starting", color: "gray" };
      if (LAST_PHASE.test(phase)) return { icon: "◐", label: "Finishing" };
      return { icon: "●", label: STATUS_LABELS.running, color: ORANGE };
    case "success":
      if (score !== undefined) return { icon: "✓", label: "Scored", color: "green" };
      if (grading) return { icon: "◐", label: "Grading", color: PINK };
      return { icon: "✓", label: STATUS_LABELS.success, color: "green" };
    default:
      return { icon: "✗", label: STATUS_LABELS[status], color: statusColor(status) };
  }
}
