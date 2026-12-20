import { z } from "zod";
import { ROLES } from "../../sdk/agents.ts";
import { oneLine } from "../../sdk/query-wrapper.ts";
import type { ArchitectureContext, ArchitectureRunner } from "./types.ts";

const STAGES = ["analyzer", "planner", "implementer", "verifier"] as const;
type Stage = (typeof STAGES)[number];

const verdict = z.object({
  complete: z.boolean().describe("False if anything still has to be fixed to complete the task"),
  report: z.string().describe("Your report, with every problem that has to be fixed"),
});

/** Each stage starts with a fresh context and sees only the previous stage's report. */
export const runPipeline: ArchitectureRunner = async (ctx) => {
  let handoff = "";
  for (const [index, stage] of STAGES.entries()) {
    ctx.emit({ type: "phase", phase: `${capitalize(stage)} (${index + 1}/${STAGES.length})` });
    const prompt = `<task>\n${ctx.task}\n</task>${handoff}`;
    if (stage === "verifier" && ctx.pipelineRetry) return verifyAndRetry(ctx, prompt);
    const { text } = await ctx.call({ agent: stage, ...roleFor(stage), prompt });
    handoff = report(stage, text);
  }
};

/** Without a second verdict, because nothing would act on it. */
async function verifyAndRetry({ task, call, emit }: ArchitectureContext, prompt: string) {
  const { output } = await call({
    agent: "verifier",
    ...roleFor("verifier"),
    prompt,
    output: verdict,
  });
  // Structured output is not logged as text, and this is the part worth reading.
  emit({ type: "text", agent: "verifier", text: oneLine(output.report) });
  if (output.complete) return;
  emit({ type: "phase", phase: "Implementer (retry)" });
  await call({
    // A name of its own, so that its cost shows up separately.
    agent: "implementer-retry",
    ...roleFor("implementer"),
    prompt: `<task>\n${task}\n</task>${report("verifier", output.report)}\n\nThe plan has already been carried out in this project, but the verifier found problems. Fix them.`,
  });
}

const roleFor = (stage: Stage) => ({
  systemPrompt: ROLES[stage].prompt,
  tools: ROLES[stage].tools,
});

const report = (stage: Stage, text: string) => `\n\n<${stage}_report>\n${text}\n</${stage}_report>`;

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
