import { randomUUID } from "node:crypto";
import {
  type AgentDefinition,
  type McpSdkServerConfigWithInstance,
  type Options,
  type Query,
  query,
  type SDKRateLimitInfo,
  type SDKResultMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { estimateCost } from "../metrics/pricing.ts";
import { type Boundary, bashSandbox, pathGuard } from "../runner/isolation.ts";
import type { AgentEvent, Effort, RunStatus, Usage } from "../types.ts";
import { SERVER_NAME } from "./tools.ts";

/** Ends an architecture's run early. Also used as the reason on abort signals. */
export class Stop extends Error {
  constructor(
    readonly status: Exclude<RunStatus, "success">,
    message: string,
  ) {
    super(message);
  }
}

/** Budget and turns are for the whole architecture, however many calls it makes. */
export class Allowance {
  turns = 0;
  spentUsd = 0;

  constructor(
    readonly maxTurns: number,
    readonly maxBudgetUsd: number,
  ) {}

  get remainingUsd(): number {
    return this.maxBudgetUsd - this.spentUsd;
  }
}

export interface Session {
  model: string;
  effort: Effort;
  env: Record<string, string | undefined>;
  boundary: Boundary;
  allowance: Allowance;
  tools: McpSdkServerConfigWithInstance;
  signal: AbortSignal;
  allowOverage: boolean;
  emit: (event: AgentEvent) => void;
  /** Called when the account's usage limit is reached, which affects every architecture. */
  onUsageLimit: (stop: Stop) => void;
}

export interface AgentCall<T = unknown> {
  agent: string;
  systemPrompt: string;
  prompt: string;
  tools: string[];
  /** Subagents this agent can delegate to. */
  agents?: Record<string, AgentDefinition>;
  output?: z.ZodType<T>;
  /** Share of the remaining budget this call may use. */
  budgetUsd?: number;
}

export interface AgentReply<T = unknown> {
  text: string;
  output: T;
}

const INTERRUPT_GRACE_MS = 8000;

/** The only place that talks to the SDK. Throws `Stop` unless the agent finished its work. */
export async function callAgent<T>(session: Session, call: AgentCall<T>): Promise<AgentReply<T>> {
  const { allowance, emit, signal } = session;
  if (signal.aborted) throw asStop(signal.reason);
  if (allowance.turns >= allowance.maxTurns) throw turnLimit(allowance);
  const budget = Math.min(call.budgetUsd ?? Infinity, allowance.remainingUsd);
  if (budget <= 0) throw budgetLimit(allowance);

  const callId = randomUUID();
  const kill = new AbortController();
  const stream = query({
    prompt: call.prompt,
    options: buildOptions(session, call, budget, kill),
  });

  let stopped: Stop | undefined;
  let graceTimer: NodeJS.Timeout | undefined;
  // An interrupt lets the SDK report what was spent, which a kill does not.
  const stop = (reason: Stop) => {
    if (stopped) return;
    stopped = reason;
    graceTimer = setTimeout(() => kill.abort(), INTERRUPT_GRACE_MS);
    stream.interrupt().catch(() => kill.abort());
  };
  const onAbort = () => stop(asStop(signal.reason));
  signal.addEventListener("abort", onAbort, { once: true });

  let result: SDKResultMessage | undefined;
  let model: string | undefined;
  let estimatedUsd = 0;
  try {
    result = await consume(stream, {
      session,
      callId,
      agent: call.agent,
      stop,
      onModel: (name) => {
        model = name;
      },
      onEstimate: (usage) => {
        estimatedUsd += usage.costUsd;
      },
    });
  } catch (error) {
    if (!stopped) throw error;
  } finally {
    clearTimeout(graceTimer);
    signal.removeEventListener("abort", onAbort);
    const usage = result ? usageFrom(result) : null;
    allowance.spentUsd += usage?.costUsd ?? estimatedUsd;
    emit({ type: "call_end", callId, agent: call.agent, usage, model });
    stream.close();
  }

  if (stopped) throw stopped;
  if (!result) throw new Error("The agent process ended without a result");
  if (result.subtype === "error_max_turns") throw turnLimit(allowance);
  if (result.subtype === "error_max_budget_usd") throw budgetLimit(allowance);
  if (result.subtype !== "success") {
    throw new Error(result.errors.join("; ") || result.subtype);
  }
  if (result.is_error) throw new Error(result.result);
  return {
    text: result.result,
    output: call.output ? call.output.parse(result.structured_output) : (undefined as T),
  };
}

function buildOptions(
  session: Session,
  call: AgentCall<unknown>,
  maxBudgetUsd: number,
  abortController: AbortController,
): Options {
  const { boundary, allowance } = session;
  const team = call.agents;
  // `tools` is the ceiling for the whole session, subagents included, so it has
  // to cover the team. The lead is then narrowed down by its own definition.
  const all = [
    ...new Set([...call.tools, ...Object.values(team ?? {}).flatMap((a) => a.tools ?? [])]),
  ];
  const usesServer = all.some((tool) => tool.startsWith("mcp__"));
  return {
    abortController,
    cwd: boundary.workspace,
    env: session.env,
    model: session.model,
    effort: session.effort,
    systemPrompt: call.systemPrompt,
    tools: all.filter((tool) => !tool.startsWith("mcp__")),
    allowedTools: all,
    ...(team && {
      agent: call.agent,
      agents: { ...team, [call.agent]: leadDefinition(call, team) },
      // Otherwise their text is left out, and so are its turns and its part of the cost.
      forwardSubagentText: true,
    }),
    mcpServers: usesServer ? { [SERVER_NAME]: session.tools } : {},
    outputFormat: call.output && {
      type: "json_schema",
      schema: z.toJSONSchema(call.output, { target: "draft-7" }) as Record<string, unknown>,
    },
    maxTurns: allowance.maxTurns - allowance.turns,
    maxBudgetUsd,
    // Anything not listed above is refused instead of waiting for an answer.
    permissionMode: "dontAsk",
    sandbox: bashSandbox(boundary),
    hooks: {
      PreToolUse: [{ hooks: [pathGuard(boundary.workspace)] }],
      PostToolUse: [{ hooks: [traceTools(session, call.agent)] }],
      PostToolUseFailure: [{ hooks: [traceTools(session, call.agent)] }],
    },
    // Nothing from the user's own setup may influence the result.
    settingSources: [],
    strictMcpConfig: true,
    skills: [],
    persistSession: false,
  };
}

/** Naming the team keeps the lead from falling back on built-in agent types. */
function leadDefinition(
  call: AgentCall<unknown>,
  team: Record<string, AgentDefinition>,
): AgentDefinition {
  const members = Object.keys(team).join(", ");
  return {
    description: "Leads the team",
    prompt: call.systemPrompt,
    tools: call.tools.map((tool) => (tool === "Agent" ? `Agent(${members})` : tool)),
    model: "inherit",
  };
}

interface StreamContext {
  session: Session;
  callId: string;
  agent: string;
  stop: (reason: Stop) => void;
  onModel: (model: string) => void;
  onEstimate: (usage: Usage) => void;
}

async function consume(stream: Query, ctx: StreamContext): Promise<SDKResultMessage | undefined> {
  const { session, callId, agent, stop, onModel, onEstimate } = ctx;
  const { allowance, emit } = session;
  const seen = new Set<string>();
  const subagents = new Map<string, string>();
  let result: SDKResultMessage | undefined;
  try {
    for await (const message of stream) {
      if (message.type === "system" && message.subtype === "init") onModel(message.model);
      if (
        message.type === "system" &&
        message.subtype === "task_started" &&
        message.subagent_type
      ) {
        if (message.tool_use_id) subagents.set(message.tool_use_id, message.subagent_type);
        emit({ type: "subagent", agent: message.subagent_type });
      }
      if (message.type === "rate_limit_event") {
        const limit = usageLimit(message.rate_limit_info, session.allowOverage);
        if (limit) {
          session.onUsageLimit(limit);
          stop(limit);
        }
      }
      if (message.type === "assistant") {
        const { message: body, parent_tool_use_id: parent } = message;
        const speaker = (parent && subagents.get(parent)) || agent;
        // One API response arrives as several messages that share an id. Each has the
        // same input usage, but a content block of its own.
        const isNew = !seen.has(body.id);
        const usage = estimate(body, isNew);
        onEstimate(usage);
        emit({ type: isNew ? "turn" : "output", callId, agent: speaker, estimate: usage });
        if (isNew) {
          seen.add(body.id);
          allowance.turns++;
          if (allowance.turns > allowance.maxTurns) stop(turnLimit(allowance));
        }
        for (const block of body.content) {
          if (block.type === "text" && block.text.trim()) {
            emit({ type: "text", agent: speaker, text: oneLine(block.text) });
          }
        }
      }
      // With background subagents there can be more than one, each a running total.
      if (message.type === "result") result = message;
    }
  } catch (error) {
    // The SDK throws after delivering an error result. The result says more.
    if (!result) throw error;
  }
  return result;
}

type AssistantBody = {
  model: string;
  content: unknown[];
  usage: {
    input_tokens: number;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
  };
};

/** Output tokens on a streamed message are a placeholder, so go by its length. */
function estimate(body: AssistantBody, withInput: boolean): Usage {
  const usage = {
    inputTokens: withInput ? body.usage.input_tokens : 0,
    cacheReadTokens: (withInput && body.usage.cache_read_input_tokens) || 0,
    cacheWriteTokens: (withInput && body.usage.cache_creation_input_tokens) || 0,
    outputTokens: Math.ceil(JSON.stringify(body.content).length / 4),
  };
  return { ...usage, costUsd: estimateCost(body.model, usage) };
}

/** `modelUsage` covers subagents. The top-level `usage` field does not. */
export function usageFrom(result: SDKResultMessage): Usage {
  const usage: Usage = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: result.total_cost_usd,
  };
  for (const model of Object.values(result.modelUsage)) {
    usage.inputTokens += model.inputTokens;
    usage.outputTokens += model.outputTokens;
    usage.cacheReadTokens += model.cacheReadInputTokens;
    usage.cacheWriteTokens += model.cacheCreationInputTokens;
  }
  return usage;
}

export function usageLimit(info: SDKRateLimitInfo, allowOverage: boolean): Stop | null {
  const resets = info.resetsAt
    ? ` It resets ${new Date(info.resetsAt * 1000).toLocaleString()}.`
    : "";
  if (info.status === "rejected") {
    return new Stop("rate_limited", `Your Claude plan's usage limit was reached.${resets}`);
  }
  if (info.isUsingOverage && !allowOverage) {
    return new Stop(
      "rate_limited",
      `Your plan's included usage ran out and further usage would be billed.${resets} Pass --allow-overage to continue anyway.`,
    );
  }
  return null;
}

function traceTools(session: Session, agent: string) {
  return async (input: { hook_event_name: string }) => {
    const { tool_name, tool_input, agent_type } = input as unknown as {
      tool_name: string;
      tool_input: unknown;
      agent_type?: string;
    };
    if (tool_name !== "StructuredOutput") {
      session.emit({
        type: "tool",
        agent: agent_type || agent,
        tool: tool_name.replace(/^mcp__.+?__/, "").replace(/^Task$/, "Agent"),
        detail: describeInput(tool_input, session.boundary.workspace),
      });
    }
    return {};
  };
}

function describeInput(input: unknown, workspace: string): string {
  const fields = (input ?? {}) as Record<string, unknown>;
  for (const key of ["file_path", "command", "pattern", "description", "path"]) {
    const value = fields[key];
    if (typeof value === "string") return oneLine(value.replaceAll(`${workspace}/`, ""));
  }
  return "";
}

/** Short enough for one line of the activity log. */
export function oneLine(text: string): string {
  return text.trim().replace(/\s+/g, " ").slice(0, 300);
}

function asStop(reason: unknown): Stop {
  return reason instanceof Stop ? reason : new Stop("cancelled", "Cancelled");
}

const turnLimit = (a: Allowance) => new Stop("max_turns", `Reached the ${a.maxTurns} turn limit`);
const budgetLimit = (a: Allowance) =>
  new Stop("budget_exceeded", `Reached its $${a.maxBudgetUsd.toFixed(2)} budget`);
