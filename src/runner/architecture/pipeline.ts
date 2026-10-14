import { ROLES } from "../../sdk/agents.ts";
import type { ArchitectureRunner } from "./types.ts";

const STAGES = ["analyzer", "planner", "implementer", "verifier"] as const;

/** Each stage starts with a fresh context and sees only the previous stage's report. */
export const runPipeline: ArchitectureRunner = async ({ task, call, emit }) => {
  let handoff = "";
  for (const [index, stage] of STAGES.entries()) {
    emit({ type: "phase", phase: `${capitalize(stage)} (${index + 1}/${STAGES.length})` });
    const { text } = await call({
      agent: stage,
      systemPrompt: ROLES[stage].prompt,
      tools: ROLES[stage].tools,
      prompt: `<task>\n${task}\n</task>${handoff}`,
    });
    handoff = `\n\n<${stage}_report>\n${text}\n</${stage}_report>`;
  }
};

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
