import type { AgentCall, AgentReply } from "../../sdk/query-wrapper.ts";
import type { AgentEvent } from "../../types.ts";
import type { Workspace } from "../sandbox.ts";

export interface ArchitectureContext {
  task: string;
  workspace: Workspace;
  emit: (event: AgentEvent) => void;
  /** Runs an agent in the main workspace. Throws `Stop` if it is cut short. */
  call: <T>(call: AgentCall<T>) => Promise<AgentReply<T>>;
  /** A separate copy of the workspace, with its own `call`. */
  fork: (name: string) => Promise<Pick<ArchitectureContext, "workspace" | "call">>;
  remainingUsd: () => number;
  /** Lets the pipeline act on a verifier that finds the task incomplete. */
  pipelineRetry: boolean;
}

/** Resolves once the workspace holds the finished work. */
export type ArchitectureRunner = (ctx: ArchitectureContext) => Promise<void>;
