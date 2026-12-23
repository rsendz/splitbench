import {
  type AgentEvent,
  type ArchitectureEvent,
  type ArchitectureId,
  addUsage,
  type LoggedEvent,
  NO_USAGE,
  type RunInfo,
  type RunStatus,
  totalTokens,
  type Usage,
} from "../types.ts";
import type { StageResult } from "./types.ts";

export interface Activity {
  agent: string;
  text: string;
}

interface Call {
  /** Estimated usage of each agent that took part, in the order they first spoke. */
  agents: Record<string, Usage>;
  /** What the call really cost. Missing until it reports that. */
  costUsd?: number;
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
  calls: Record<string, Call>;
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
    calls: {},
    partial: false,
    toolCalls: {},
    subagents: 0,
    activity: [],
  };
}

export function usageOf(metrics: ArchitectureMetrics): Usage {
  return Object.values(metrics.live).reduce(addUsage, metrics.settled);
}

/**
 * What each agent cost. A coordinator and its team share one call, which only
 * reports a total, so that total is divided in proportion to their estimates.
 */
export function stageCosts({ calls }: ArchitectureMetrics): StageResult[] {
  const stages = new Map<string, StageResult>();
  for (const { agents, costUsd } of Object.values(calls)) {
    const entries = Object.entries(agents);
    const estimate = entries.reduce((sum, [, usage]) => sum + usage.costUsd, 0);
    // A model without a listed price has no cost estimate, but it does have tokens.
    const weigh = (usage: Usage) => (estimate > 0 ? usage.costUsd : totalTokens(usage));
    const total = entries.reduce((sum, [, usage]) => sum + weigh(usage), 0);
    for (const [agent, usage] of entries) {
      const share = total > 0 ? weigh(usage) / total : 1 / entries.length;
      const before = stages.get(agent);
      stages.set(agent, {
        agent,
        cost_usd: (before?.cost_usd ?? 0) + (costUsd ?? estimate) * share,
        estimated: before?.estimated || costUsd === undefined || entries.length > 1,
      });
    }
  }
  // Workers start at the same time, so the order they first spoke in means nothing.
  const isWorker = ({ agent }: StageResult) => agent.startsWith("worker-");
  const list = [...stages.values()];
  const workers = list.filter(isWorker).sort((a, b) => a.agent.localeCompare(b.agent));
  return list.map((stage) => (isWorker(stage) ? (workers.shift() ?? stage) : stage));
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
        ...addEstimate(m, event),
      };
    case "output":
      return { ...m, ...addEstimate(m, event) };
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
      // It may have ended before its agent said anything.
      const agents =
        m.calls[event.callId]?.agents ?? (event.agent ? { [event.agent]: NO_USAGE } : {});
      return {
        ...m,
        live,
        calls: { ...m.calls, [event.callId]: { agents, costUsd: event.usage?.costUsd } },
        settled: addUsage(m.settled, event.usage ?? estimate),
        partial: m.partial || event.usage === null,
        model: event.model ?? m.model,
      };
    }
  }
}

function addEstimate(
  { live, calls }: ArchitectureMetrics,
  { callId, agent, estimate }: Extract<AgentEvent, { type: "turn" | "output" }>,
): Pick<ArchitectureMetrics, "live" | "calls"> {
  const agents = calls[callId]?.agents ?? {};
  return {
    live: { ...live, [callId]: addUsage(live[callId] ?? NO_USAGE, estimate) },
    calls: {
      ...calls,
      [callId]: {
        agents: { ...agents, [agent]: addUsage(agents[agent] ?? NO_USAGE, estimate) },
      },
    },
  };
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
      return {
        ...next,
        trial: entry.trial,
        metrics: state.metrics.map((m) =>
          (entry.architectures?.includes(m.id) ?? true) ? newMetrics(m.id) : m,
        ),
      };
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
