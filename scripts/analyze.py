#!/usr/bin/env python3
"""Analyze splitbench results across runs. Needs nothing beyond Python 3.9.

    analyze.py compare ./splitbench-results
    analyze.py summary ./splitbench-results --format table
    analyze.py export ./splitbench-results --output results.csv
"""

from __future__ import annotations

import argparse
import csv
import json
import statistics
import sys
from collections import defaultdict
from pathlib import Path
from typing import Iterable, Iterator, NamedTuple

LABELS = {
    "single": "Single Agent",
    "pipeline": "Pipeline",
    "fan_out": "Fan-Out",
    "hierarchical": "Hierarchical",
}

METRICS = {
    "score": ("Score", lambda v: f"{v:.1f}"),
    "cost_usd": ("Cost", lambda v: f"${v:.4f}"),
    "latency_seconds": ("Latency", lambda v: f"{v:.0f}s"),
    "total_tokens": ("Tokens", lambda v: f"{v / 1000:.1f}k"),
}

EXPORT_FIELDS = [
    "run_id", "timestamp", "task", "model", "effort", "parallel", "judged", "pipeline_retry", "architecture",
    "trial", "status", "score", "cost_usd", "estimated", "latency_seconds", "total_tokens",
    "input_tokens", "cache_read_tokens", "cache_write_tokens", "output_tokens", "turns", "subagents",
]


class Group(NamedTuple):
    """Trials are only pooled when they are comparable."""

    task: str
    model: str
    effort: str
    parallel: bool
    judged: bool
    pipeline_retry: bool

    def __str__(self) -> str:
        order = "in parallel" if self.parallel else "in sequence"
        return f"{self.task} ({self.model}, {self.effort} effort, {order}{', judged' if self.judged else ''}{', with pipeline retry' if self.pipeline_retry else ''})"


def find_results(paths: Iterable[Path]) -> Iterator[Path]:
    for path in paths:
        if path.is_dir():
            yield from sorted(path.rglob("result.json"))
        else:
            yield path


def load_trials(paths: Iterable[Path]) -> list[dict]:
    """Returns one flat row per trial."""
    rows = []
    for file in find_results(paths):
        try:
            result = json.loads(file.read_text(encoding="utf-8"))
        except (OSError, ValueError) as error:
            sys.exit(f"Cannot read {file}: {error}")
        if not isinstance(result, dict) or result.get("format") != 1:
            sys.exit(f"{file} is not a splitbench result file")
        for architecture, summary in result["results"].items():
            for trial in summary["trials"]:
                # Missing in runs from before 1.3.
                rows.append({"pipeline_retry": False, **result, **trial, "architecture": architecture})
    if not rows:
        sys.exit("No results found.")
    return rows


def group_trials(rows: list[dict]) -> dict[Group, dict[str, list[dict]]]:
    groups: dict[Group, dict[str, list[dict]]] = defaultdict(lambda: defaultdict(list))
    for row in rows:
        key = Group(*(row[field] for field in Group._fields))
        groups[key][row["architecture"]].append(row)
    return groups


def summarize(rows: list[dict]) -> list[dict]:
    """Means and spread per architecture, over the trials that finished."""
    summaries = []
    for group, architectures in group_trials(rows).items():
        for architecture, trials in architectures.items():
            finished = [t for t in trials if t["status"] == "success"]
            summary = {
                **group._asdict(),
                "architecture": architecture,
                "trials": len(trials),
                "finished": len(finished),
            }
            for metric in METRICS:
                values = [t[metric] for t in finished]
                summary[metric] = statistics.mean(values) if values else None
                summary[f"{metric}_stdev"] = statistics.stdev(values) if len(values) > 1 else None
            summaries.append(summary)
    return summaries


def format_table(header: list[str], body: list[list[str]]) -> str:
    widths = [max(len(row[i]) for row in [header, *body]) for i in range(len(header))]
    lines = [header, ["-" * width for width in widths], *body]
    return "\n".join("  ".join(c.ljust(w) for c, w in zip(line, widths)).rstrip() for line in lines)


def command_summary(args: argparse.Namespace) -> str:
    summaries = summarize(load_trials(args.paths))
    if args.format == "json":
        return json.dumps(summaries, indent=2)
    sections = []
    for group in dict.fromkeys(Group(*(s[f] for f in Group._fields)) for s in summaries):
        body = []
        for s in summaries:
            if Group(*(s[f] for f in Group._fields)) != group:
                continue
            cells = []
            for metric, (_, show) in METRICS.items():
                mean, stdev = s[metric], s[f"{metric}_stdev"]
                cells.append("-" if mean is None else show(mean) + (f" ±{show(stdev)}" if stdev is not None else ""))
            body.append([LABELS[s["architecture"]], f"{s['finished']}/{s['trials']}", *cells])
        header = ["Architecture", "Finished", *(label for label, _ in METRICS.values())]
        sections.append(f"{group}\n\n{format_table(header, body)}")
    return "\n\n".join(sections)


def command_compare(args: argparse.Namespace) -> str:
    """A bar chart per metric, scaled to the largest value in it."""
    sections = []
    summaries = summarize(load_trials(args.paths))
    for group in dict.fromkeys(Group(*(s[f] for f in Group._fields)) for s in summaries):
        members = [s for s in summaries if Group(*(s[f] for f in Group._fields)) == group]
        lines = [str(group)]
        for metric, (label, show) in METRICS.items():
            shown = [s for s in members if s[metric] is not None]
            if not shown:
                continue
            # Scores have a fixed scale, so their bars should not be relative.
            top = 10 if metric == "score" else max(s[metric] for s in shown)
            lines += ["", label]
            for s in sorted(shown, key=lambda s: s[metric], reverse=metric == "score"):
                bar = "█" * round(args.width * s[metric] / top) if top else ""
                lines.append(f"  {LABELS[s['architecture']]:<13} {bar:<{args.width}} {show(s[metric])}")
        if len(lines) == 1:
            lines += ["", "No trial finished."]
        sections.append("\n".join(lines))
    return "\n\n".join(sections)


def command_export(args: argparse.Namespace) -> str:
    rows = load_trials(args.paths)
    criteria = sorted({name for row in rows for name in row["rubric_scores"]})
    fields = EXPORT_FIELDS + [f"rubric_{name}" for name in criteria]
    with open(args.output, "w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fields, extrasaction="ignore", restval="")
        writer.writeheader()
        for row in rows:
            writer.writerow({**row, **{f"rubric_{k}": v for k, v in row["rubric_scores"].items()}})
    return f"Wrote {len(rows)} trials to {args.output}"


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Analyze splitbench results across runs.")
    commands = parser.add_subparsers(required=True, metavar="command")

    def add(name: str, run, text: str) -> argparse.ArgumentParser:
        command = commands.add_parser(name, help=text, description=text)
        command.add_argument("paths", nargs="+", type=Path, help="result files, or directories to search")
        command.set_defaults(run=run)
        return command

    compare = add("compare", command_compare, "Draw the architectures side by side.")
    compare.add_argument("--width", type=int, default=40, help="length of the longest bar")
    summary = add("summary", command_summary, "Print means and standard deviations.")
    summary.add_argument("--format", choices=["table", "json"], default="table")
    export = add("export", command_export, "Write every trial to a CSV file.")
    export.add_argument("--output", type=Path, default=Path("results.csv"))
    return parser


def main(argv: list[str] | None = None) -> None:
    args = build_parser().parse_args(argv)
    print(args.run(args))


if __name__ == "__main__":
    main()
