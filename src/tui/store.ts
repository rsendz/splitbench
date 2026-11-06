import { EMPTY_RUN, type RunState, reduceRun } from "../metrics/collector.ts";
import type { BenchmarkResult } from "../metrics/types.ts";
import type { LoggedEvent } from "../types.ts";

export interface Finished {
  result: BenchmarkResult;
  directory: string;
}

export interface UiState {
  run: RunState;
  /** Wall clock of the last event, so timers can tick between events. */
  syncedAt: number;
  finished?: Finished;
}

/** Connects the event stream to React through useSyncExternalStore. */
export class RunStore {
  private state: UiState = { run: EMPTY_RUN, syncedAt: Date.now() };
  private listeners = new Set<() => void>();

  dispatch = (entry: LoggedEvent): void => {
    this.set({ ...this.state, run: reduceRun(this.state.run, entry), syncedAt: Date.now() });
  };

  finish(finished: Finished): void {
    this.set({ ...this.state, finished });
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): UiState => this.state;

  private set(state: UiState): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }
}
