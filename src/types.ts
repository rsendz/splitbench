export const ARCHITECTURES = ["single", "pipeline", "fan_out", "hierarchical"] as const;
export type ArchitectureId = (typeof ARCHITECTURES)[number];

export const ARCHITECTURE_LABELS: Record<ArchitectureId, string> = {
  single: "Single Agent",
  pipeline: "Pipeline",
  fan_out: "Fan-Out",
  hierarchical: "Hierarchical",
};

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

/** How an architecture's run ended. Only "success" is eligible to win. */
export type RunStatus =
  "success" | "max_turns" | "budget_exceeded" | "timeout" | "rate_limited" | "cancelled" | "error";

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

export const NO_USAGE: Usage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costUsd: 0,
};

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    costUsd: a.costUsd + b.costUsd,
  };
}

/** Everything the model read, cached or not. */
export function tokensIn(usage: Usage): number {
  return usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
}

export function totalTokens(usage: Usage): number {
  return tokensIn(usage) + usage.outputTokens;
}

/** What a runner reports while it works. Runners know nothing about the UI. */
export type AgentEvent =
  | { type: "phase"; phase: string }
  | { type: "turn"; callId: string; agent: string; estimate: Usage }
  /** More of the same turn: one response arrives in several parts. */
  | { type: "output"; callId: string; agent: string; estimate: Usage }
  | { type: "tool"; agent: string; tool: string; detail: string }
  | { type: "text"; agent: string; text: string }
  | { type: "subagent"; agent: string }
  | { type: "call_end"; callId: string; agent?: string; usage: Usage | null; model?: string };

export type ArchitectureEvent =
  | AgentEvent
  | { type: "start" }
  | { type: "end"; status: RunStatus; error?: string }
  | { type: "grading" }
  | { type: "graded"; score: number };

export interface RunInfo {
  runId: string;
  task: string;
  description: string;
  model: string;
  effort: Effort;
  credential: Credential;
  architectures: ArchitectureId[];
  maxTurns: number;
  maxBudgetUsd: number;
  repeat: number;
  parallel: boolean;
}

/** One line of the event log. `at` is milliseconds since the run started. */
export type LoggedEvent =
  | { at: number; type: "run"; info: RunInfo }
  /** `architectures` is set in a resumed run, where the others already have this trial. */
  | { at: number; type: "trial"; trial: number; architectures?: ArchitectureId[] }
  | { at: number; type: "notice"; message: string }
  | { at: number; type: "arch"; arch: ArchitectureId; event: ArchitectureEvent }
  | { at: number; type: "done" };

export type Credential = "plan" | "api_key" | "cloud";
