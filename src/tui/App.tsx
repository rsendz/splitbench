import { useState } from "react";
import { displayPath } from "../output/format.ts";
import { rows } from "../output/report.ts";
import type { Credential } from "../types.ts";
import { useKeyboard } from "./hooks/useKeyboard.ts";
import { useMetrics } from "./hooks/useMetrics.ts";
import type { Finished, RunStore } from "./store.ts";
import { DetailView } from "./views/DetailView.tsx";
import { RaceView } from "./views/RaceView.tsx";
import { ResultsView } from "./views/ResultsView.tsx";

const CREDENTIALS: Record<Credential, string> = {
  plan: "Claude plan",
  api_key: "API key",
  cloud: "cloud",
};

interface Props {
  store: RunStore;
  /** Stops a run in progress, or closes the results. */
  onQuit: () => void;
  onRerun?: () => void;
  /** Returns where the report was written. */
  onExport: (finished: Finished) => string;
}

export function App({ store, onQuit, onRerun, onExport }: Props) {
  const { run, now, finished } = useMetrics(store);
  const [index, setIndex] = useState(0);
  const [detail, setDetail] = useState(false);
  const [offset, setOffset] = useState(0);
  const [message, setMessage] = useState<string>();
  const [stopping, setStopping] = useState(false);

  const ids = finished ? rows(finished.result).map((row) => row.id) : [];
  const id = ids[index];
  const activity = run.metrics.find((m) => m.id === id)?.activity.length ?? 0;

  const quit = () => {
    setStopping(true);
    onQuit();
  };
  const move = (step: number) => {
    if (ids.length === 0) return;
    setIndex((index + step + ids.length) % ids.length);
    setOffset(0);
  };
  const scroll = (step: number) => setOffset(Math.max(0, Math.min(activity - 1, offset + step)));
  const vertical = (step: number) => (detail ? scroll(-step) : move(step));

  useKeyboard({
    q: quit,
    interrupt: quit,
    ...(finished && {
      up: () => vertical(-1),
      down: () => vertical(1),
      left: () => detail && move(-1),
      right: () => detail && move(1),
      tab: () => move(1),
      d: () => setDetail(!detail),
      escape: () => setDetail(false),
      e: () => setMessage(`Exported to ${displayPath(onExport(finished))}`),
      r: () => onRerun?.(),
    }),
  });

  if (!finished) {
    const credential = run.info ? CREDENTIALS[run.info.credential] : "";
    return <RaceView run={run} now={now} credential={credential} stopping={stopping} />;
  }
  if (detail && id) {
    const metrics = run.metrics.find((m) => m.id === id);
    return <DetailView finished={finished} id={id} metrics={metrics} offset={offset} />;
  }
  return (
    <ResultsView finished={finished} selected={id} message={message} canRerun={Boolean(onRerun)} />
  );
}
