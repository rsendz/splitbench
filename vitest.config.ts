import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    testTimeout: 30_000,
    env: { FORCE_COLOR: "0" },
    coverage: { include: ["src/**"], exclude: ["src/index.ts"] },
  },
});
