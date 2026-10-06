import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  format: "esm",
  platform: "node",
  target: "node22",
  outExtensions: () => ({ js: ".js" }),
  dts: false,
  clean: true,
});
