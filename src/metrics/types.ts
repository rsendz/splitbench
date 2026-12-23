import type { ArchitectureId, Credential, Effort, RunStatus } from "../types.ts";

// These are the saved file format, hence the snake_case. scripts/analyze.py reads it too.

export interface StageResult {
  agent: string;
  cost_usd: number;
  /** Set when the cost was divided between agents that share a call, or never reported. */
  estimated: boolean;
}

export interface TrialResult {
  trial: number;
  status: RunStatus;
  error?: string;
  score: number;
  cost_usd: number;
  /** The run died before reporting its usage, so tokens and cost are estimates. */
  estimated: boolean;
  /** What each agent cost. Missing in runs from before 1.2. */
  stages?: StageResult[];
  latency_seconds: number;
  total_tokens: number;
  /** Includes cached input, which is broken out below. */
  input_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  output_tokens: number;
  turns: number;
  subagents: number;
  tool_calls: Record<string, number>;
  rubric_scores: Record<string, number>;
  rubric_details: Record<string, string>;
  /** Set when the judge failed, which leaves its criteria out of the score. */
  judge_error?: string;
  /** Set when the computer slept during the trial, which makes its numbers meaningless. */
  slept_seconds?: number;
  diff_file: string;
}

/** Means over all trials. */
export interface ArchitectureResult {
  successes: number;
  score: number;
  cost_usd: number;
  /** An agent that was not used in a trial counts as zero there. */
  stages?: StageResult[];
  latency_seconds: number;
  total_tokens: number;
  input_tokens: number;
  output_tokens: number;
  turns: number;
  tool_calls: Record<string, number>;
  rubric_scores: Record<string, number>;
  /** Sample standard deviation. */
  spread: { score: number; cost_usd: number; latency_seconds: number; total_tokens: number };
  trials: TrialResult[];
}

export interface Winner {
  accuracy: ArchitectureId | null;
  cost: ArchitectureId | null;
  speed: ArchitectureId | null;
  tokens: ArchitectureId | null;
  overall: ArchitectureId | null;
  /** Set when several scores were too close to call, so cost decided. */
  tied?: ArchitectureId[];
}

export interface BenchmarkResult {
  format: 1;
  run_id: string;
  timestamp: string;
  splitbench_version: string;
  task: string;
  description: string;
  model: string;
  effort: Effort;
  credential: Credential;
  parallel: boolean;
  repeat: number;
  max_turns: number;
  max_budget_usd: number;
  judged: boolean;
  judge_cost_usd: number;
  /** Whether the pipeline could send the work back once. Missing in runs from before 1.3. */
  pipeline_retry?: boolean;
  /** The most each criterion can score. */
  rubric_points: Record<string, number>;
  /** What `splitbench resume` needs to carry on. Missing in runs from before 1.4. */
  timeout_seconds?: number;
  /** A name if it is built in, otherwise a path. */
  test_case?: { path: string; sha256: string };
  /** Identifies the files the agents started from. */
  project_tree?: string;
  /** Every time the run was resumed. */
  resumed?: { timestamp: string; splitbench_version: string }[];
  /** Set when the run ended before every trial had finished. */
  stopped?: string;
  results: Partial<Record<ArchitectureId, ArchitectureResult>>;
  winner: Winner;
}
