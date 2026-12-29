import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { summarize } from "../metrics/aggregator.ts";
import {
  type ArchitectureMetrics,
  applyEvent,
  newMetrics,
  stageCosts,
} from "../metrics/collector.ts";
import type { BenchmarkResult, StageResult, TrialResult } from "../metrics/types.ts";
import { ARCHITECTURE_LABELS, type ArchitectureId, type LoggedEvent } from "../types.ts";
import type { Diff } from "./diff.ts";
import { COST_NOTE, formatCost, formatDuration, STATUS_LABELS } from "./format.ts";
import { HEADERS, resumedNote, rows, subtitle, tieNote } from "./report.ts";

export interface HtmlReport {
  result: BenchmarkResult;
  events: LoggedEvent[];
  /** By the name of the diff file. */
  diffs: Map<string, Diff | undefined>;
}

/** One page without scripts or outside files, so it can be sent or hosted as it is. */
export function htmlReport({ result: saved, events, diffs }: HtmlReport): string {
  const history = replayTrials(events);
  const result = withStages(saved, history);
  const title = `${result.task}: ${result.description}`;
  const order = rows(result);
  const notes = [
    result.stopped && `Stopped early. ${result.stopped}`,
    resumedNote(result),
    tieNote(result),
  ].filter(Boolean);
  const page = (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`${result.task} - splitbench`}</title>
        {/* As text, React would escape the selectors. */}
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a constant from this file */}
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
      </head>
      <body>
        <main>
          <header>
            <h1>{title}</h1>
            <p className="dim">
              {subtitle(result)}. Run on {result.timestamp.slice(0, 10)}.
            </p>
          </header>

          <Scroll>
            <table>
              <thead>
                <tr>
                  {[...HEADERS, "Status"].map((name) => (
                    <th key={name}>{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {order.map((row) => (
                  <tr key={row.id} className={row.best ? "best" : undefined}>
                    <th>
                      {row.label}
                      {row.best && <span className="star"> ★ best</span>}
                    </th>
                    <td>{row.score}</td>
                    <td>{row.cost}</td>
                    <td>{row.latency}</td>
                    <td>{row.tokens}</td>
                    <td>{row.note || "Finished"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}

          <h2>What each one got right</h2>
          {result.repeat > 1 && (
            <p className="dim">Points on average over {result.repeat} trials.</p>
          )}
          <Criteria result={result} order={order.map((row) => row.id)} />

          <h2>Where the money went</h2>
          <p className="dim">
            Cost of each agent{result.repeat > 1 ? ", on average" : ""}. All bars share one scale.
          </p>
          <Costs result={result} order={order.map((row) => row.id)} />

          <h2>What they changed</h2>
          {order.map(({ id, label }) =>
            result.results[id]?.trials.map((trial) => (
              <Trial
                key={`${id}-${trial.trial}`}
                title={result.repeat > 1 ? `${label}, trial ${trial.trial}` : label}
                trial={trial}
                lastWords={history.get(`${id}-${trial.trial}`)?.lastWords}
                diff={diffs.get(trial.diff_file)}
              />
            )),
          )}

          <footer className="dim">
            <p>{COST_NOTE[result.credential]}</p>
            <p>
              Made with <a href="https://github.com/rsendz/splitbench">splitbench</a>{" "}
              {result.splitbench_version}, run <code>{result.run_id}</code>.
            </p>
          </footer>
        </main>
      </body>
    </html>
  );
  return `<!doctype html>\n${renderToStaticMarkup(page)}\n`;
}

const Scroll = ({ children }: { children: ReactNode }) => <div className="scroll">{children}</div>;

function Criteria({ result, order }: { result: BenchmarkResult; order: ArchitectureId[] }) {
  // Without the judge, nobody has points for its criteria.
  const graded = Object.entries(result.rubric_points).filter(([name]) =>
    order.some((id) => result.results[id]?.rubric_scores[name] !== undefined),
  );
  return (
    <Scroll>
      <table>
        <thead>
          <tr>
            <th>Criterion</th>
            {order.map((id) => (
              <th key={id}>{ARCHITECTURE_LABELS[id]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {graded.map(([name, max]) => (
            <tr key={name}>
              <th>
                <code>{name}</code>
              </th>
              {order.map((id) => {
                const points = result.results[id]?.rubric_scores[name];
                if (points === undefined) return <td key={id}>-</td>;
                const [kind, mark] =
                  points >= max ? ["good", "✓"] : points > 0 ? ["part", "◐"] : ["bad", "✗"];
                return (
                  <td key={id}>
                    <span className={`mark ${kind}`} aria-hidden="true">
                      {mark}
                    </span>{" "}
                    {Number(points.toFixed(1))}/{max}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </Scroll>
  );
}

function Costs({ result, order }: { result: BenchmarkResult; order: ArchitectureId[] }) {
  const groups = order.flatMap((id) => {
    const architecture = result.results[id];
    return architecture?.stages?.length ? [{ id, architecture, stages: architecture.stages }] : [];
  });
  const largest = Math.max(...groups.flatMap((g) => g.stages.map((s) => s.cost_usd)));
  const divided = groups.some((g) => g.id === "hierarchical");
  return (
    <>
      <table className="costs">
        {groups.map(({ id, architecture, stages }) => (
          <tbody key={id}>
            <tr>
              <th colSpan={2}>{ARCHITECTURE_LABELS[id]}</th>
              <td>{formatCost(architecture.cost_usd)}</td>
            </tr>
            {stages.map((stage: StageResult) => (
              <tr key={stage.agent}>
                <td>{stage.agent}</td>
                <td className="track">
                  <div
                    className="bar"
                    style={{ width: `${largest > 0 ? (stage.cost_usd / largest) * 100 : 0}%` }}
                  />
                </td>
                <td>
                  {stage.estimated && "~"}
                  {formatCost(stage.cost_usd)}
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      {divided && (
        <p className="dim">
          ~ marks an estimate. The coordinator and its team share one total, which is divided by how
          much each of them read and wrote.
        </p>
      )}
    </>
  );
}

interface TrialProps {
  title: string;
  trial: TrialResult;
  lastWords?: string;
  diff?: Diff;
}

function Trial({ title, trial, lastWords, diff }: TrialProps) {
  const graded = Object.keys(trial.rubric_scores).length > 0;
  return (
    <section>
      <h3>
        {title} <span className="dim">{graded ? `${trial.score}/10` : "not graded"}</span>
      </h3>
      <p className="dim">
        {STATUS_LABELS[trial.status]} after {formatDuration(trial.latency_seconds * 1000)} and{" "}
        {trial.turns} turns, for {formatCost(trial.cost_usd)}
        {trial.error && `. ${trial.error}`}
      </p>
      {lastWords && (
        <figure>
          <figcaption className="dim">Its last message</figcaption>
          <blockquote>{lastWords}</blockquote>
        </figure>
      )}
      {!diff && <p>The saved diff is missing.</p>}
      {diff && diff.lines.length === 0 && <p>It changed nothing.</p>}
      {diff && diff.lines.length > 0 && (
        <details>
          <summary>
            {diff.files} {diff.files === 1 ? "file" : "files"}: +{diff.added} -{diff.removed}
          </summary>
          <pre>
            {diff.lines.map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rendered once
              <span key={i} className={line.kind}>
                {`${line.text}\n`}
              </span>
            ))}
          </pre>
        </details>
      )}
    </section>
  );
}

interface TrialHistory {
  metrics: ArchitectureMetrics;
  lastWords?: string;
}

/** What the event log knows about each trial, by architecture and number. */
function replayTrials(events: LoggedEvent[]): Map<string, TrialHistory> {
  const trials = new Map<string, TrialHistory>();
  let trial = 1;
  for (const entry of events) {
    if (entry.type === "trial") trial = entry.trial;
    if (entry.type !== "arch") continue;
    const key = `${entry.arch}-${trial}`;
    const before = trials.get(key) ?? { metrics: newMetrics(entry.arch) };
    const { event } = entry;
    trials.set(key, {
      metrics: applyEvent(before.metrics, event, entry.at),
      lastWords: event.type === "text" ? shortened(event.text) : before.lastWords,
    });
  }
  return trials;
}

/** The log cuts long messages off, which should not look like the agent did. */
const shortened = (text: string) => (text.length >= 300 ? `${text.trimEnd()}…` : text);

/** Runs from before 1.2 did not save the cost of each agent, but their log has it. */
function withStages(result: BenchmarkResult, history: Map<string, TrialHistory>): BenchmarkResult {
  const entries = Object.entries(result.results).map(([id, architecture]) => {
    const trials = architecture.trials.map((trial) => {
      const metrics = history.get(`${id}-${trial.trial}`)?.metrics;
      return { ...trial, stages: trial.stages ?? (metrics && stageCosts(metrics)) };
    });
    return [id, { ...architecture, stages: summarize(trials).stages }];
  });
  return { ...result, results: Object.fromEntries(entries) };
}

const CSS = `
:root {
  color-scheme: light dark;
  --page: light-dark(#ffffff, #191919);
  --text: light-dark(#191919, #efefef);
  --dim: light-dark(#666666, #9c9c9c);
  --line: light-dark(#e2e2e2, #383838);
  --soft: light-dark(#f6f6f6, #222222);
  --bar: light-dark(#257de0, #338ced);
  --good: light-dark(#006c10, #0aac23);
  --part: light-dark(#8a5a00, #fbb315);
  --bad: light-dark(#b52a2b, #eb6263);
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--page);
  color: var(--text);
  font: 16px/1.55 system-ui, sans-serif;
}
main { max-width: 60rem; margin: 0 auto; padding: 3rem 1.25rem; }
h1 { font-size: 1.6rem; line-height: 1.3; margin: 0; text-wrap: balance; }
h2 { font-size: 1.25rem; margin: 3rem 0 0.5rem; }
h3 { font-size: 1rem; margin: 2rem 0 0; }
p { margin: 0.5rem 0; max-width: 45rem; }
a { color: inherit; }
code, pre { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 0.85rem; }
.dim { color: var(--dim); }
h3 .dim { font-weight: normal; }
.scroll { overflow-x: auto; margin: 1rem 0; }
table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
th, td { padding: 0.45rem 1rem 0.45rem 0; text-align: left; white-space: nowrap; }
th { font-weight: normal; }
thead th { color: var(--dim); font-size: 0.85rem; }
tr { border-bottom: 1px solid var(--line); }
.best > * { font-weight: 600; }
.star { color: var(--dim); font-size: 0.85rem; font-weight: normal; }
.mark { font-weight: 600; }
.mark.good { color: var(--good); }
.mark.part { color: var(--part); }
.mark.bad { color: var(--bad); }
.costs { max-width: 45rem; }
.costs tr { border: 0; }
.costs th { font-weight: 600; padding-top: 1.1rem; }
.costs tr:first-child td { padding-top: 1.1rem; font-weight: 600; }
.costs td { padding-block: 0.15rem; }
.costs td:last-child { text-align: right; padding-right: 0; }
.track { width: 100%; }
.bar { height: 14px; min-width: 2px; background: var(--bar); border-radius: 0 4px 4px 0; }
figure { margin: 0.75rem 0; }
figcaption { font-size: 0.85rem; }
blockquote { margin: 0.25rem 0 0; padding: 0.75rem 1rem; background: var(--soft); border-radius: 6px; }
blockquote, .bar { overflow-wrap: anywhere; }
summary { cursor: pointer; }
pre { overflow-x: auto; margin: 0.75rem 0; padding: 1rem; background: var(--soft); border-radius: 6px; line-height: 1.45; }
pre .file { font-weight: 600; }
pre .meta, pre .hunk { color: var(--dim); }
pre .added { color: var(--good); }
pre .removed { color: var(--bad); }
footer { margin-top: 4rem; font-size: 0.85rem; }
`;
