import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SleepWatch } from "../../src/runner/sleep.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test("time passing normally is not sleep", () => {
  const onSleep = vi.fn();
  const watch = new SleepWatch(onSleep);
  vi.advanceTimersByTime(600_000);
  vi.setSystemTime(Date.now() + 20_000);
  vi.advanceTimersByTime(5000);
  expect(watch.sleptMs()).toBe(0);
  expect(onSleep).not.toHaveBeenCalled();
  watch.stop();
});

test("jumps of the clock add up, and are noticed without waiting for a check", () => {
  const onSleep = vi.fn();
  const watch = new SleepWatch(onSleep);
  vi.setSystemTime(Date.now() + 605_000);
  expect(watch.sleptMs()).toBe(600_000);
  vi.setSystemTime(Date.now() + 100_000);
  vi.advanceTimersByTime(5000);
  expect(watch.sleptMs()).toBe(700_000);
  expect(onSleep).toHaveBeenCalledTimes(2);
  watch.stop();
});
