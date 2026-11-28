import { VERSION } from "../paths.ts";

/**
 * Environment for the Claude Code process behind every query.
 *
 * Variables an enclosing Claude Code session sets for its children are dropped,
 * so a benchmark started from inside one behaves like any other.
 */
export function agentEnv(
  { usePlan }: { usePlan: boolean },
  source: NodeJS.ProcessEnv = process.env,
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(source)) {
    if (
      /^(CLAUDECODE|CLAUDE_EFFORT|CLAUDE_CODE_(SESSION|ENTRYPOINT|SSE|CHILD|SUBAGENT).*)$/.test(key)
    )
      continue;
    if (usePlan && /^ANTHROPIC_(API_KEY|AUTH_TOKEN)$/.test(key)) continue;
    env[key] = value;
  }
  return {
    ...env,
    CLAUDE_AGENT_SDK_CLIENT_APP: `splitbench/${VERSION}`,
    // Memories from past sessions would leak into the benchmark.
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    // Agents would be told how much of the budget is left, and some misread that
    // and give up. The budget itself is still enforced.
    CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
    // Otherwise side calls such as title generation show up in the token counts.
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  };
}
