import type { Options } from "@anthropic-ai/claude-agent-sdk";

type Message = Record<string, unknown>;

export interface FakeCall {
  prompt: string;
  options: Options;
}

/** What a fake agent does: may edit files in `options.cwd`, and returns its result. */
export type Script = (call: FakeCall) => Promise<FakeResult> | FakeResult;

export interface FakeResult {
  text?: string;
  output?: unknown;
  turns?: number;
  costUsd?: number;
  subtype?: string;
  /** Sent before the result. */
  messages?: Message[];
  /** Never finishes unless it is interrupted. */
  hang?: boolean;
  throws?: string;
  /** Dies after its messages, without a result. */
  crash?: string;
}

let nextId = 0;

/** Stands in for `query()`, including how it behaves when interrupted. */
export function fakeQuery(script: Script, calls: FakeCall[], account: object = {}) {
  return ({ prompt, options }: FakeCall) => {
    calls.push({ prompt, options });
    let interrupt = () => {};
    const interrupted = new Promise<void>((resolve) => {
      interrupt = resolve;
    });
    const result = (subtype: string, cost: number, extra: Message = {}) => ({
      type: "result",
      subtype,
      is_error: subtype !== "success",
      errors: subtype === "success" ? undefined : [subtype],
      total_cost_usd: cost,
      modelUsage: {
        "claude-haiku-5-5": {
          inputTokens: 100,
          outputTokens: 50,
          cacheReadInputTokens: 10,
          cacheCreationInputTokens: 5,
        },
      },
      ...extra,
    });

    async function* stream() {
      yield { type: "system", subtype: "init", model: "claude-haiku-5-5" };
      const reply = await script({ prompt, options });
      if (reply.throws) throw new Error(reply.throws);
      for (let turn = 0; turn < (reply.turns ?? 1); turn++) {
        const message = {
          id: `msg-${nextId++}`,
          model: "claude-haiku-5-5",
          content: [{ type: "text", text: "working" }],
          usage: { input_tokens: 10 },
        };
        // One response with two content blocks, which arrive one at a time.
        yield { type: "assistant", message, parent_tool_use_id: null };
        yield {
          type: "assistant",
          message: { ...message, content: [{ type: "text", text: "x".repeat(4000) }] },
          parent_tool_use_id: null,
        };
        await new Promise((resolve) => setImmediate(resolve));
      }
      yield* reply.messages ?? [];
      if (reply.crash) throw new Error(reply.crash);
      const cost = reply.costUsd ?? 0.01;
      if (reply.hang) {
        await interrupted;
        yield result("error_during_execution", cost);
        throw new Error("Claude Code returned an error result");
      }
      yield result(reply.subtype ?? "success", cost, {
        result: reply.text ?? "done",
        structured_output: reply.output,
      });
    }
    return Object.assign(stream(), {
      interrupt: async () => interrupt(),
      close: () => {},
      accountInfo: async () => account,
    });
  };
}
