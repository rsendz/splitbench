import fs from "node:fs";
import path from "node:path";
import { render } from "ink";
import { markdownReport } from "../output/report.ts";
import { App } from "./App.tsx";
import { type Finished, RunStore } from "./store.ts";

export type Choice = "quit" | "rerun";

export interface Ui {
  store: RunStore;
  /** Shows the results and waits for the user to leave them. */
  finish: (finished: Finished) => Promise<Choice>;
  close: () => void;
}

interface UiOptions {
  /** Called when the user quits while the run is still going, and again if they insist. */
  onStop: () => void;
  canRerun: boolean;
  /** Missing in a replay, which costs nothing. */
  costLimitUsd?: number;
}

export function openUi({ onStop, canRerun, costLimitUsd }: UiOptions): Ui {
  const store = new RunStore();
  let choose: ((choice: Choice) => void) | undefined;
  const app = render(
    <App
      store={store}
      costLimitUsd={costLimitUsd}
      onQuit={() => (choose ? choose("quit") : onStop())}
      onRerun={canRerun ? () => choose?.("rerun") : undefined}
      onExport={exportReport}
    />,
    { alternateScreen: true, exitOnCtrlC: false },
  );
  return {
    store,
    finish: (finished) =>
      new Promise((resolve) => {
        choose = resolve;
        store.finish(finished);
      }),
    close: () => app.unmount(),
  };
}

function exportReport({ result, directory }: Finished): string {
  const file = path.join(directory, "report.md");
  fs.writeFileSync(file, markdownReport(result));
  return file;
}
