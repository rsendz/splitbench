import { type AccountInfo, query } from "@anthropic-ai/claude-agent-sdk";
import { type Config, UserError } from "./config.ts";
import { agentEnv } from "./sdk/env.ts";
import type { Credential } from "./types.ts";

export const CREDENTIAL_LABELS: Record<Credential, string> = {
  plan: "Claude plan",
  api_key: "API key",
  cloud: "cloud provider",
};

export function classify(account: AccountInfo): Credential | null {
  if (account.apiProvider && account.apiProvider !== "firstParty") return "cloud";
  if (account.apiKeySource && account.apiKeySource !== "none") return "api_key";
  if (account.subscriptionType) return "plan";
  if (account.tokenSource && account.tokenSource !== "none") return "plan";
  return null;
}

/**
 * Finds out which credential Claude Code will use, without spending anything.
 * splitbench never sees the credential itself: signing in is up to Claude Code.
 */
export async function detectCredential(auth: Config["auth"]): Promise<Credential> {
  let finish = () => {};
  const idle = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const session = query({
    // Never sends a message, so the process only starts up and answers questions.
    // biome-ignore lint/correctness/useYield: an input stream that stays empty
    prompt: (async function* () {
      await idle;
    })(),
    options: {
      env: agentEnv({ usePlan: auth === "plan" }),
      settingSources: [],
      strictMcpConfig: true,
      persistSession: false,
      tools: [],
    },
  });
  let credential: Credential | null;
  try {
    credential = classify(await session.accountInfo());
  } finally {
    finish();
    session.close();
  }
  if (auth === "api-key" && credential !== "api_key") {
    throw new UserError("--auth api-key was given, but ANTHROPIC_API_KEY is not set.");
  }
  if (auth === "plan" && credential !== "plan") {
    throw new UserError(
      "--auth plan was given, but Claude Code is not signed in to a Claude plan.",
    );
  }
  if (!credential) {
    throw new UserError(
      "No Claude credentials found. Either:\n" +
        "  - set ANTHROPIC_API_KEY, or\n" +
        "  - sign in to Claude Code by running `claude` and typing /login",
    );
  }
  return credential;
}
