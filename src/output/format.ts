import path from "node:path";
import type { ArchitectureMetrics } from "../metrics/collector.ts";
import type { StageResult } from "../metrics/types.ts";
import type { Credential } from "../types.ts";

/** Relative when that is shorter to read, which it is inside the current directory. */
export function displayPath(file: string): string {
  const relative = path.relative(process.cwd(), file);
  return relative.startsWith("..") ? file : `./${relative}`;
}

export function formatTokens(value: number): string {
  if (value < 1000) return String(Math.round(value));
  if (value < 999_950) return `${(value / 1000).toFixed(1)}k`;
  return `${(value / 1_000_000).toFixed(2)}M`;
}

/** Cheap runs cost fractions of a cent, so small amounts get more digits. */
export function formatCost(usd: number): string {
  return `$${usd.toFixed(usd > 0 && usd < 0.1 ? 4 : 2)}`;
}

/** One entry per agent. Empty when there is nothing to divide. */
export function formatStages(stages: StageResult[] = []): string[] {
  if (stages.length < 2) return [];
  const total = stages.reduce((sum, s) => sum + s.cost_usd, 0);
  return stages.map(({ agent, cost_usd, estimated }) => {
    const share = total > 0 ? ` (${Math.round((cost_usd / total) * 100)}%)` : "";
    return `${agent} ${estimated ? "~" : ""}${formatCost(cost_usd)}${share}`;
  });
}

export function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? `${minutes}m ${String(seconds % 60).padStart(2, "0")}s` : `${seconds}s`;
}

export const STATUS_LABELS: Record<ArchitectureMetrics["status"], string> = {
  pending: "Waiting",
  running: "Running",
  success: "Finished",
  max_turns: "Hit turn limit",
  budget_exceeded: "Out of budget",
  timeout: "Timed out",
  rate_limited: "Plan limit reached",
  cancelled: "Cancelled",
  error: "Failed",
};

export const COST_NOTE: Record<Credential, string> = {
  plan: "Cost is what the same tokens would cost on the API. On a Claude plan they count toward your usage limits instead.",
  api_key: "Cost is the SDK's estimate. Your Console has the billed amount.",
  cloud:
    "Cost is the SDK's estimate at Anthropic's list prices. Your cloud provider bills separately.",
};
