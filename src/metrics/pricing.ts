import type { Usage } from "../types.ts";

/**
 * USD per million tokens: input, cache read, cache write (1 hour), output.
 *
 * Only used for the approximate cost on screen while an agent is working. Every
 * saved figure comes from the SDK, unless a run died before it could report one.
 * From https://platform.claude.com/docs/en/about-claude/pricing
 */
const PRICES: [prefix: string, input: number, read: number, write: number, output: number][] = [
  ["claude-sonnet-5-6", 2, 0.1, 4, 10],
  ["claude-sonnet-5-5", 2, 0.1, 4, 10],
  ["claude-sonnet-4-6", 3, 0.3, 6, 15],
  ["claude-haiku-5-5", 0.1, 0.01, 0.2, 0.5],
];

/** Returns 0 for a model without a listed price. */
export function estimateCost(model: string, usage: Omit<Usage, "costUsd">): number {
  const price = PRICES.find(([prefix]) => model.includes(prefix));
  if (!price) return 0;
  const [, input, read, write, output] = price;
  return (
    (usage.inputTokens * input +
      usage.cacheReadTokens * read +
      usage.cacheWriteTokens * write +
      usage.outputTokens * output) /
    1_000_000
  );
}
