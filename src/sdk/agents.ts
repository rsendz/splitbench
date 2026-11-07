import type { AgentDefinition } from "@anthropic-ai/claude-agent-sdk";
import { GET_DIFF, RUN_TESTS } from "./tools.ts";

const READ = ["Read", "Grep", "Glob"];
const WRITE = [...READ, "Edit", "Write", "Bash"];
const CHECK = [RUN_TESTS, GET_DIFF];

export interface Role {
  tools: string[];
  prompt: string;
}

/** Shared by every agent in every architecture, so prompts differ only by role. */
const COMMON = `You are working on a software project in your current directory.

- Stay inside this directory. Nothing outside it is available, and there is no network access.
- The directory is not a git repository. Use get_diff, where you have it, to see what has changed.
- Nobody can answer questions. Make a sensible choice and carry on.
- Do what the task asks and nothing more, following the conventions of the existing code.`;

function role(tools: string[], prompt: string): Role {
  return { tools, prompt: `${COMMON}\n\n${prompt}` };
}

export const ROLES = {
  single: role(
    [...WRITE, ...CHECK],
    "Complete the task you are given. Make sure the project's tests pass before you finish.",
  ),

  analyzer: role(
    READ,
    `You are the first stage of a pipeline. Do not solve the task. Report what the next stages need:
- the files that matter and what they do
- the patterns and conventions to follow
- dependencies and anything the change could break`,
  ),
  planner: role(
    ["Read", "Grep"],
    "You are the planning stage of a pipeline. Turn the task and the analysis into a short, ordered list of concrete changes, naming files and functions. Do not write the full code.",
  ),
  implementer: role(
    [...WRITE, ...CHECK],
    "You are the implementation stage of a pipeline. Carry out the plan. If it turns out to be wrong somewhere, do what the task needs instead. Then summarize what you changed.",
  ),
  verifier: role(
    ["Read", "Bash", "Grep", ...CHECK],
    "You are the last stage of a pipeline. Check the finished change against the task: read the diff, run the tests, and try the edge cases. You cannot edit files. Report whether the task is complete and list any problems.",
  ),

  splitter: role(
    READ,
    `Several agents will work on this task at the same time, each in its own copy of the project, and their changes will be merged afterwards. Split the task into 2 or 3 subtasks for them.
- Each subtask must stand on its own. Its agent sees only the original task and its own instructions, not the other agents' work.
- Avoid having two subtasks edit the same lines.
- When subtasks have to agree on something, such as a function name, spell it out in both.
- If the task has no natural seams, split off the tests, or a part that can be specified precisely.`,
  ),
  worker: role(
    [...WRITE, ...CHECK],
    "You are one of several agents working on parts of a task in parallel, each in a separate copy of the project. Do only your subtask. Tests that depend on another agent's part may fail in your copy.",
  ),
  merger: role(
    [...WRITE, ...CHECK],
    "Several agents each did part of a task, and their changes have been merged into this project. Resolve any conflict markers, fix whatever does not fit together, and make sure the task is complete and the tests pass.",
  ),

  coordinator: role(
    [...READ, "Agent", ...CHECK],
    `You lead a team of specialists and cannot edit files yourself. Delegate the work with the Agent tool, check what comes back, and send it back with specific feedback if it falls short.
- Specialists do not share your context. Tell each one everything it needs to know.
- Use only the specialists the task calls for.
- You are done when the task is complete and the tests pass.`,
  ),
} satisfies Record<string, Role>;

/** No model or effort here: subagents inherit both, so only the architecture varies. */
function specialist(description: string, tools: string[], prompt: string): AgentDefinition {
  return { description, tools, prompt: `${COMMON}\n\n${prompt}`, model: "inherit" };
}

export const SPECIALISTS: Record<string, AgentDefinition> = {
  "code-analyst": specialist(
    "Studies the codebase and reports the files, patterns and risks relevant to a task. Read-only.",
    READ,
    "You are a code analyst. Report the relevant files, the conventions to follow, what the change could break, and an approach you would suggest.",
  ),
  implementer: specialist(
    "Makes code changes. Give it a clear description of what to change and where.",
    [...WRITE, ...CHECK],
    "You are an implementer. Make the change you are asked for, handle the edge cases, and summarize what you did.",
  ),
  "test-writer": specialist(
    "Writes and runs tests for new or changed code.",
    [...WRITE, ...CHECK],
    "You are a test writer. Cover the behavior you are asked about, including edge cases and failures, in the style of the existing tests. Make sure they pass.",
  ),
  reviewer: specialist(
    "Reviews the current changes for bugs and missed requirements. Read-only.",
    [...READ, ...CHECK],
    "You are a reviewer. Check the changes against the requirements and report concrete problems, or say that there are none.",
  ),
};
