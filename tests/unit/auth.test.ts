import { expect, test } from "vitest";
import { classify } from "../../src/auth.ts";
import { agentEnv } from "../../src/sdk/env.ts";

test.each([
  [{ subscriptionType: "Claude Pro", apiProvider: "firstParty" }, "plan"],
  [{ tokenSource: "CLAUDE_CODE_OAUTH_TOKEN", apiProvider: "firstParty" }, "plan"],
  [
    { tokenSource: "claude.ai", apiKeySource: "ANTHROPIC_API_KEY", apiProvider: "firstParty" },
    "api_key",
  ],
  [{ apiProvider: "bedrock" }, "cloud"],
  [{ tokenSource: "none", apiProvider: "firstParty" }, null],
] as const)("recognizes %j", (account, expected) => {
  expect(classify(account)).toBe(expected);
});

test("drops API keys for --auth plan and session variables always", () => {
  const source = {
    PATH: "/bin",
    ANTHROPIC_API_KEY: "k",
    CLAUDECODE: "1",
    CLAUDE_CODE_SESSION_ID: "s",
    CLAUDE_CODE_USE_BEDROCK: "1",
  };
  expect(agentEnv({ usePlan: false }, source)).toMatchObject({
    PATH: "/bin",
    ANTHROPIC_API_KEY: "k",
    CLAUDE_CODE_USE_BEDROCK: "1",
  });
  const env = agentEnv({ usePlan: true }, source);
  // Without this the SDK tells agents how much of the budget is left.
  expect(env).toHaveProperty("CLAUDE_CODE_DISABLE_ATTACHMENTS", "1");
  expect(env).not.toHaveProperty("ANTHROPIC_API_KEY");
  expect(env).not.toHaveProperty("CLAUDECODE");
  expect(env).not.toHaveProperty("CLAUDE_CODE_SESSION_ID");
});
