import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { VERSION } from "../paths.ts";
import { type Boundary, runSandboxed } from "../runner/isolation.ts";
import { getDiff, type Workspace } from "../runner/sandbox.ts";

export const SERVER_NAME = "splitbench";
export const RUN_TESTS = `mcp__${SERVER_NAME}__run_tests`;
export const GET_DIFF = `mcp__${SERVER_NAME}__get_diff`;

const MAX_DIFF = 60_000;

const text = (value: string, isError = false) => ({
  content: [{ type: "text" as const, text: value }],
  isError,
});

/** Tools every architecture gets, bound to one workspace. */
export function benchmarkTools(
  workspace: Workspace,
  boundary: Boundary,
  testCommand: string | undefined,
  signal: AbortSignal,
) {
  const runTests = tool(
    "run_tests",
    "Run the project's test suite and return whether it passed, with its output.",
    {},
    async () => {
      if (!testCommand) return text("This project has no test command configured.", true);
      const result = await runSandboxed(testCommand, boundary, { signal });
      return text(
        `${result.passed ? "PASSED" : `FAILED (exit ${result.exitCode})`}\n${result.output}`,
      );
    },
    { annotations: { readOnlyHint: false, destructiveHint: false } },
  );

  const diff = tool(
    "get_diff",
    "Show everything that has changed in the project since the task started, as a git diff.",
    {},
    async () => {
      const value = await getDiff(workspace);
      if (!value) return text("Nothing has changed yet.");
      return text(value.length > MAX_DIFF ? `${value.slice(0, MAX_DIFF)}\n[truncated]` : value);
    },
    { annotations: { readOnlyHint: true } },
  );

  return createSdkMcpServer({
    name: SERVER_NAME,
    version: VERSION,
    tools: [runTests, diff],
    alwaysLoad: true,
  });
}
