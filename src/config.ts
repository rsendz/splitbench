import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ARCHITECTURES, EFFORTS } from "./types.ts";

const architecture = z
  .string()
  .transform((value) => value.trim().replaceAll("-", "_"))
  .pipe(z.enum(ARCHITECTURES));

const settings = z.strictObject({
  model: z.string().min(1).optional(),
  effort: z.enum(EFFORTS).optional(),
  maxTurns: z.coerce.number().int().positive().optional(),
  maxBudgetUsd: z.coerce.number().positive().optional(),
  timeoutSeconds: z.coerce.number().int().positive().optional(),
  architectures: z
    .array(architecture)
    .min(1)
    .transform((list) => ARCHITECTURES.filter((id) => list.includes(id)))
    .optional(),
  parallel: z.boolean().optional(),
  repeat: z.coerce.number().int().min(1).max(50).optional(),
  outputDir: z.string().min(1).optional(),
  judge: z.boolean().optional(),
  pipelineRetry: z.boolean().optional(),
  auth: z.enum(["auto", "plan", "api-key"]).optional(),
  allowOverage: z.boolean().optional(),
  keepWorkspaces: z.boolean().optional(),
  verbose: z.boolean().optional(),
});

export type Settings = z.infer<typeof settings>;

export type Config = Required<Omit<Settings, "maxTurns" | "maxBudgetUsd" | "timeoutSeconds">> &
  // These two fall back to the test case before the built-in default.
  Pick<Settings, "maxTurns" | "maxBudgetUsd" | "timeoutSeconds">;

const DEFAULTS: Config = {
  model: "claude-sonnet-5-6",
  effort: "high",
  architectures: [...ARCHITECTURES],
  parallel: true,
  repeat: 1,
  outputDir: "./splitbench-results",
  judge: false,
  pipelineRetry: false,
  auth: "auto",
  allowOverage: false,
  keepWorkspaces: false,
  verbose: false,
};

export const CONFIG_FILE = "splitbench.config.json";

/** An error whose message is meant for the user, printed without a stack. */
export class UserError extends Error {}

export function parseSettings(value: unknown, source: string): Settings {
  const parsed = settings.safeParse(value);
  if (!parsed.success) {
    throw new UserError(`Invalid ${source}:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

function fromEnv(env: NodeJS.ProcessEnv): Settings {
  return parseSettings(
    withoutUndefined({
      model: env.SPLITBENCH_MODEL || undefined,
      effort: env.SPLITBENCH_EFFORT || undefined,
      maxTurns: env.SPLITBENCH_MAX_TURNS || undefined,
      maxBudgetUsd: env.SPLITBENCH_MAX_BUDGET || undefined,
      outputDir: env.SPLITBENCH_OUTPUT_DIR || undefined,
      verbose: env.SPLITBENCH_VERBOSE ? env.SPLITBENCH_VERBOSE === "true" : undefined,
    }),
    "environment variables",
  );
}

function fromFile(cwd: string): Settings {
  const file = path.join(cwd, CONFIG_FILE);
  if (!fs.existsSync(file)) return {};
  return parseSettings(readJson(file), CONFIG_FILE);
}

/** Flags win over the environment, which wins over the config file. */
export function loadConfig(flags: Settings, env = process.env, cwd = process.cwd()): Config {
  return {
    ...DEFAULTS,
    ...withoutUndefined(fromFile(cwd)),
    ...withoutUndefined(fromEnv(env)),
    ...withoutUndefined(flags),
  };
}

export function readJson(file: string): unknown {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new UserError(`Cannot read ${file}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new UserError(`${file} is not valid JSON: ${(error as Error).message}`);
  }
}

function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}
