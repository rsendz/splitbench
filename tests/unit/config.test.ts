import path from "node:path";
import { expect, test } from "vitest";
import { loadConfig, parseSettings } from "../../src/config.ts";
import { tempDir } from "../helpers.ts";

test("uses the defaults when nothing is set", async () => {
  const config = loadConfig({}, {}, await tempDir());
  expect(config).toMatchObject({
    model: "claude-sonnet-5-5",
    effort: "high",
    maxTurns: 50,
    parallel: true,
  });
  expect(config.architectures).toEqual(["single", "pipeline", "fan_out", "hierarchical"]);
  expect(config.maxBudgetUsd).toBeUndefined();
});

test("flags win over the environment, which wins over the file", async () => {
  const cwd = await tempDir({
    "splitbench.config.json": JSON.stringify({ model: "file", maxTurns: 10, effort: "low" }),
  });
  const env = { SPLITBENCH_MODEL: "env", SPLITBENCH_MAX_TURNS: "20" };
  expect(loadConfig({ model: "flag" }, env, cwd)).toMatchObject({
    model: "flag",
    maxTurns: 20,
    effort: "low",
  });
});

test("accepts fan-out with a dash and keeps the display order", () => {
  const { architectures } = parseSettings({ architectures: ["fan-out", "single"] }, "flags");
  expect(architectures).toEqual(["single", "fan_out"]);
});

test.each([
  [{ maxTurns: 0 }, /maxTurns/],
  [{ effort: "extreme" }, /effort/],
  [{ architectures: ["swarm"] }, /architectures/],
  [{ modle: "sonnet" }, /modle/],
])("rejects %j", (value, message) => {
  expect(() => parseSettings(value, "config")).toThrow(message);
});

test("names the file when it is not JSON", async () => {
  const cwd = await tempDir({ "splitbench.config.json": "{" });
  expect(() => loadConfig({}, {}, cwd)).toThrow(path.join(cwd, "splitbench.config.json"));
});
