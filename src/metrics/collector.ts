import {
  type AgentEvent,
  type ArchitectureEvent,
  type ArchitectureId,
  addUsage,
  type LoggedEvent,
  NO_USAGE,
  type RunInfo,
  type RunStatus,
  type Usage,
} from "../types.ts";

export interface Activity {
  agent: string;
  text: string;
}

export interface ArchitectureMetrics {
  id: ArchitectureId;
  status: "pending" | "running" | RunStatus;
  phase: string;
  turns: number;
  /** Exact usage of finished calls. */
  settled: Usage;
  /** Running estimates of calls still in flight, by call id. */
  live: Record<string, Usage>;
  /** True once a call ended without reporting its usage. */
  partial: boolean;
  toolCalls: Record<string, number>;
  subagents: number;
  activity: Activity[];
  startedAt?: number;
  endedAt?: number;
  grading?: boolean;
  score?: number;
  error?: string;
  model?: string;
}

const MAX_ACTIVITY = 200;

export function newMetrics(id: ArchitectureId): ArchitectureMetrics {
  return {
    id,
    status: "pending",
    phase: "",
    turns: 0,
    settled: NO_USAGE,
    live: {},
    partial: false,
    toolCalls: {},
    subagents: 0,
    activity: [],
  };
}

export function usageOf(metrics: ArchitectureMetrics): Usage {
  return Object.values(metrics.live).reduce(addUsage, metrics.settled);
}

export function isEstimate(metrics: ArchitectureMetrics): boolean {
  return metrics.partial || Object.keys(metrics.live).length > 0;
}

export function elapsedMs(metrics: ArchitectureMetrics, now: number): number {
  if (metrics.startedAt === undefined) return 0;
  return Math.max(0, (metrics.endedAt ?? now) - metrics.startedAt);
}

/** Pure, so the live view and a replay of the event log cannot disagree. */
export function applyEvent(
  m: ArchitectureMetrics,
  event: ArchitectureEvent,
  at: number,
): ArchitectureMetrics {
  switch (event.type) {
    case "start":
      return { ...m, status: "running", startedAt: at };
    case "end":
      return { ...m, status: event.status, error: event.error, endedAt: at };
    case "grading":
      return { ...m, grading: true };
    case "graded":
      return { ...m, score: event.score };
    default:
      return applyAgentEvent(m, event);
  }
}

function applyAgentEvent(m: ArchitectureMetrics, event: AgentEvent): ArchitectureMetrics {
  switch (event.type) {
    case "phase":
      return { ...m, phase: event.phase };
    case "turn":
      return {
        ...m,
        turns: m.turns + 1,
        phase: m.id === "hierarchical" ? hierarchicalPhase(event.agent) : m.phase,
        live: {
          ...m.live,
          [event.callId]: addUsage(m.live[event.callId] ?? NO_USAGE, event.estimate),
        },
      };
    case "tool":
      return {
        ...m,
        toolCalls: { ...m.toolCalls, [event.tool]: (m.toolCalls[event.tool] ?? 0) + 1 },
        activity: log(m, event.agent, event.detail ? `${event.tool} ${event.detail}` : event.tool),
      };
    case "text":
      return { ...m, activity: log(m, event.agent, event.text) };
    case "subagent":
      return { ...m, subagents: m.subagents + 1 };
    case "call_end": {
      const { [event.callId]: estimate = NO_USAGE, ...live } = m.live;
      return {
        ...m,
        live,
        settled: addUsage(m.settled, event.usage ?? estimate),
        partial: m.partial || event.usage === null,
        model: event.model ?? m.model,
      };
    }
  }
}

/** Control moves back and forth here, so the phase follows whoever spoke last. */
function hierarchicalPhase(agent: string): string {
  return agent === "coordinator" ? "Coordinating" : `${agent} working`;
}

function log(m: ArchitectureMetrics, agent: string, text: string): Activity[] {
  return [...m.activity, { agent, text }].slice(-MAX_ACTIVITY);
}

export interface RunState {
  info?: RunInfo;
  trial: number;
  now: number;
  notice?: string;
  done: boolean;
  metrics: ArchitectureMetrics[];
}

export const EMPTY_RUN: RunState = { trial: 1, now: 0, done: false, metrics: [] };

export function reduceRun(state: RunState, entry: LoggedEvent): RunState {
  const next = { ...state, now: entry.at };
  switch (entry.type) {
    case "run":
      return { ...next, info: entry.info, metrics: entry.info.architectures.map(newMetrics) };
    case "trial":
      return { ...next, trial: entry.trial, metrics: state.metrics.map((m) => newMetrics(m.id)) };
    case "notice":
      return { ...next, notice: entry.message };
    case "done":
      return { ...next, done: true };
    case "arch":
      return {
        ...next,
        metrics: state.metrics.map((m) =>
          m.id === entry.arch ? applyEvent(m, entry.event, entry.at) : m,
        ),
      };
  }
}
