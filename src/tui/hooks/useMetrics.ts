import { useEffect, useState, useSyncExternalStore } from "react";
import type { RunStore } from "../store.ts";

/** The current run, plus a clock that keeps moving while agents are thinking. */
export function useMetrics(store: RunStore) {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const running = !state.run.done && !state.finished;
  const [clock, setClock] = useState(Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setClock(Date.now()), 500);
    return () => clearInterval(timer);
  }, [running]);
  const now = running ? state.run.now + Math.max(0, clock - state.syncedAt) : state.run.now;
  return { ...state, now };
}
