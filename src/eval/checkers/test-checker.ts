import { type Boundary, runSandboxed } from "../../runner/isolation.ts";

/** Criteria often share a command, so each one runs once per workspace. */
export function testChecker(boundary: Boundary, signal: AbortSignal) {
  const results = new Map<string, Promise<{ passed: boolean; detail: string }>>();
  return (command: string) => {
    let result = results.get(command);
    if (!result) {
      result = runSandboxed(command, boundary, { signal }).then(({ passed, output }) => ({
        passed,
        detail: passed ? "" : output.slice(-1500),
      }));
      results.set(command, result);
    }
    return result;
  };
}
