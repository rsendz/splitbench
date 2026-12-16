import { z } from "zod";
import { ROLES } from "../../sdk/agents.ts";
import { Stop } from "../../sdk/query-wrapper.ts";
import { commitAll, mergeFrom, type Workspace } from "../sandbox.ts";
import type { ArchitectureRunner } from "./types.ts";

/** With a single worker this would just be a slower pipeline. */
const MIN_WORKERS = 2;
const MAX_WORKERS = 3;
/** The rest is held back so there is always something left to merge with. */
const WORKER_SHARE = 0.75;

const UNFINISHED =
  "This agent ran out of budget before it could finish or report. Its changes so far are merged. Check what is missing.";

interface Worker {
  agent: string;
  title: string;
  workspace: Workspace;
  /** Missing if it was cut short. */
  report?: string;
}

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
  const workers: Worker[] = [];
  const settled = await Promise.allSettled(
    subtasks.map(async (subtask, index) => {
      const agent = `worker-${index + 1}`;
      const copy = await fork(agent);
      const worker: Worker = { agent, title: subtask.title, workspace: copy.workspace };
      workers.push(worker);
      emit({ type: "subagent", agent });
      try {
        const { text } = await copy.call({
          agent,
          systemPrompt: ROLES.worker.prompt,
          tools: ROLES.worker.tools,
          prompt: `<task>\n${task}\n</task>\n\n<your_subtask title="${subtask.title}">\n${subtask.instructions}\n</your_subtask>`,
          budgetUsd,
        });
        worker.report = text;
      } catch (error) {
        // Using up its own share ends this worker, not the ones with money left.
        const ownShare = error instanceof Stop && error.status === "budget_exceeded";
        if (!ownShare || remainingUsd() <= 0) throw error;
      }
    }),
  );
  // In a fixed order, whichever copy was ready first.
  workers.sort((a, b) => a.agent.localeCompare(b.agent));
  for (const { workspace: copy, title } of workers) await commitAll(copy, title);

  // Wait for every worker before failing, so none is left running. What they did
  // until then counts, as it does for architectures that share one workspace.
  const failed = settled.find((outcome) => outcome.status === "rejected");
  if (failed) {
    for (const { agent, workspace: copy } of workers) {
      // No merger will run, and conflict markers would break the code.
      await mergeFrom(workspace, copy, agent, { keepOurs: true });
    }
    throw failed.reason;
  }

  emit({ type: "phase", phase: "Merging" });
  const conflicts = new Set<string>();
  for (const worker of workers) {
    for (const file of await mergeFrom(workspace, worker.workspace, worker.agent))
      conflicts.add(file);
  }
  const reports = workers.map(
    (w) => `<report agent="${w.agent}" subtask="${w.title}">\n${w.report ?? UNFINISHED}\n</report>`,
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
