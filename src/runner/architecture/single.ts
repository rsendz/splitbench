import { ROLES } from "../../sdk/agents.ts";
import type { ArchitectureRunner } from "./types.ts";

export const runSingle: ArchitectureRunner = async ({ task, call, emit }) => {
  emit({ type: "phase", phase: "Working" });
  await call({
    agent: "agent",
    systemPrompt: ROLES.single.prompt,
    tools: ROLES.single.tools,
    prompt: task,
  });
};
