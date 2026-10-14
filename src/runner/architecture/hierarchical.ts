import { ROLES, SPECIALISTS } from "../../sdk/agents.ts";
import type { ArchitectureRunner } from "./types.ts";

export const runHierarchical: ArchitectureRunner = async ({ task, call, emit }) => {
  emit({ type: "phase", phase: "Coordinating" });
  await call({
    agent: "coordinator",
    systemPrompt: ROLES.coordinator.prompt,
    tools: ROLES.coordinator.tools,
    agents: SPECIALISTS,
    prompt: task,
  });
};
