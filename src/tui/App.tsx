import path from "node:path";
import { useWindowSize } from "ink";
import { useMemo, useState } from "react";
import { readDiff, wrapDiff } from "../output/diff.ts";
import { displayPath } from "../output/format.ts";
import { rows } from "../output/report.ts";
import type { Credential } from "../types.ts";
import { useKeyboard } from "./hooks/useKeyboard.ts";
import { useMetrics } from "./hooks/useMetrics.ts";
import type { Finished, RunStore } from "./store.ts";
import { DetailView } from "./views/DetailView.tsx";
import { DIFF_FIXED_LINES, DiffView } from "./views/DiffView.tsx";
import { RaceView } from "./views/RaceView.tsx";
import { ResultsView } from "./views/ResultsView.tsx";

const CREDENTIALS: Record<Credential, string> = {
  plan: "Claude plan",
  api_key: "API key",
  cloud: "cloud",
};

interface Props {
  store: RunStore;
  costLimitUsd?: number;
  /** Stops a run in progress, or closes the results. */
  onQuit: () => void;
  onRerun?: () => void;
  /** Returns where the report was written. */
  onExport: (finished: Finished) => string;
}

export function App({ store, costLimitUsd, onQuit, onRerun, onExport }: Props) {
  const { run, now, finished } = useMetrics(store);
  const [index, setIndex] = useState(0);
  const { columns, rows: screenRows } = useWindowSize();
  const [detail, setDetail] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [offset, setOffset] = useState(0);
  const [message, setMessage] = useState<string>();
  const [stopping, setStopping] = useState(false);

  const ids = finished ? rows(finished.result).map((row) => row.id) : [];
  const id = ids[index];
  const activity = run.metrics.find((m) => m.id === id)?.activity.length ?? 0;

  const trial = id && finished?.result.results[id]?.trials.at(-1);
  const diffFile =
    showDiff && finished && trial ? path.join(finished.directory, trial.diff_file) : undefined;
  const diff = useMemo(() => (diffFile ? readDiff(diffFile) : undefined), [diffFile]);
  const diffLines = useMemo(() => wrapDiff(diff?.lines ?? [], columns - 4), [diff, columns]);
  const page = Math.max(1, screenRows - DIFF_FIXED_LINES);
  const lastPage = Math.max(0, diffLines.length - page);

  const quit = () => {
    setStopping(true);
    onQuit();
  };
  const move = (step: number) => {
    if (ids.length === 0) return;
    setIndex((index + step + ids.length) % ids.length);
    setOffset(0);
  };
  // The log starts at its end and the diff at its beginning.
  const scroll = (step: number) =>
    showDiff
      ? setOffset(Math.max(0, Math.min(lastPage, offset + step)))
      : setOffset(Math.max(0, Math.min(activity - 1, offset - step)));
  const vertical = (step: number) => (detail ? scroll(step) : move(step));
  const show = (view: "results" | "log" | "diff") => {
    setDetail(view !== "results");
    setShowDiff(view === "diff");
    setOffset(0);
  };

  useKeyboard({
    q: quit,
    interrupt: quit,
    ...(finished && {
      up: () => vertical(-1),
      down: () => vertical(1),
      pageUp: () => detail && scroll(-page),
      pageDown: () => detail && scroll(page),
      left: () => detail && move(-1),
      right: () => detail && move(1),
      tab: () => move(1),
      d: () => show(detail ? "results" : "log"),
      v: () => detail && show(showDiff ? "log" : "diff"),
      escape: () => show("results"),
      e: () => setMessage(`Exported to ${displayPath(onExport(finished))}`),
      r: () => onRerun?.(),
    }),
  });

  if (!finished) {
    const credential = run.info ? CREDENTIALS[run.info.credential] : "";
    return (
      <RaceView
        run={run}
        now={now}
        credential={credential}
        costLimitUsd={costLimitUsd}
        stopping={stopping}
      />
    );
  }
  if (showDiff && id) {
    // The window may have grown since the last key press.
    const offsetNow = Math.min(offset, lastPage);
    return <DiffView id={id} file={diffFile} diff={diff} lines={diffLines} offset={offsetNow} />;
  }
  if (detail && id) {
    const metrics = run.metrics.find((m) => m.id === id);
    return <DetailView finished={finished} id={id} metrics={metrics} offset={offset} />;
  }
  return (
    <ResultsView finished={finished} selected={id} message={message} canRerun={Boolean(onRerun)} />
  );
}
