import { z } from "zod";
import { ROLES } from "../../sdk/agents.ts";
import { commitAll, mergeFrom, type Workspace } from "../sandbox.ts";
import type { ArchitectureRunner } from "./types.ts";

/** With a single worker this would just be a slower pipeline. */
const MIN_WORKERS = 2;
const MAX_WORKERS = 3;
/** The rest is held back so there is always something left to merge with. */
const WORKER_SHARE = 0.75;

const plan = z.object({
  subtasks: z
    .array(z.object({ title: z.string(), instructions: z.string() }))
    .min(MIN_WORKERS)
    .max(MAX_WORKERS),
});

export const runFanOut: ArchitectureRunner = async ({
  task,
  workspace,
  call,
  fork,
  emit,
  remainingUsd,
}) => {
  emit({ type: "phase", phase: "Splitting" });
  const { output } = await call({
    agent: "splitter",
    systemPrompt: ROLES.splitter.prompt,
    tools: ROLES.splitter.tools,
    prompt: `<task>\n${task}\n</task>`,
    output: plan,
  });
  const { subtasks } = output;

  emit({
    type: "phase",
    phase: `Parallel (${subtasks.length} agents)`,
  });
  const budgetUsd = (remainingUsd() * WORKER_SHARE) / subtasks.length;
  const copies: { agent: string; workspace: Workspace }[] = [];
  const settled = await Promise.allSettled(
    subtasks.map(async (subtask, index) => {
      const agent = `worker-${index + 1}`;
      const copy = await fork(agent);
      emit({ type: "subagent", agent });
      copies.push({ agent, workspace: copy.workspace });
      const { text } = await copy.call({
        agent,
        systemPrompt: ROLES.worker.prompt,
        tools: ROLES.worker.tools,
        prompt: `<task>\n${task}\n</task>\n\n<your_subtask title="${subtask.title}">\n${subtask.instructions}\n</your_subtask>`,
        budgetUsd,
      });
      await commitAll(copy.workspace, subtask.title);
      return { agent, title: subtask.title, workspace: copy.workspace, report: text };
    }),
  );
  // Wait for every worker before failing, so none is left running. What they did
  // until then counts, as it does for architectures that share one workspace.
  if (settled.some((outcome) => outcome.status === "rejected")) {
    for (const { agent, workspace: copy } of copies) {
      await commitAll(copy, agent);
      // No merger will run, and conflict markers would break the code.
      await mergeFrom(workspace, copy, agent, { keepOurs: true });
    }
  }
  const workers = settled.map((outcome) => {
    if (outcome.status === "rejected") throw outcome.reason;
    return outcome.value;
  });

  emit({ type: "phase", phase: "Merging" });
  const conflicts = new Set<string>();
  for (const worker of workers) {
    for (const file of await mergeFrom(workspace, worker.workspace, worker.agent))
      conflicts.add(file);
  }
  const reports = workers.map(
    (w) => `<report agent="${w.agent}" subtask="${w.title}">\n${w.report}\n</report>`,
  );
  await call({
    agent: "merger",
    systemPrompt: ROLES.merger.prompt,
    tools: ROLES.merger.tools,
    prompt: [
      `<task>\n${task}\n</task>`,
      ...reports,
      conflicts.size > 0
        ? `These files have merge conflicts to resolve:\n${[...conflicts].map((file) => `- ${file}`).join("\n")}`
        : "The changes merged without conflicts.",
    ].join("\n\n"),
  });
};
