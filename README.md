# splitbench

[![check](https://github.com/rsendz/splitbench/actions/workflows/ci.yml/badge.svg)](https://github.com/rsendz/splitbench/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Should this be one agent, or several? splitbench gives the same coding task to
four agent architectures, grades what each one produced with tests they never
see, and compares score, cost and latency.

![Four architectures racing in the terminal, followed by the results](docs/demo.gif)

*A real run on Claude Sonnet 5.5, played back at twenty times its speed.*

**A single agent on a newer model beats a specialized architecture on an older
one.** Asked to find and fix eight faulty rules in the ESLint codebase, a single
agent fixed all eight on Claude Sonnet 5.6 and 5.5. On Sonnet 4.6, no
architecture fixed more than four. Extra agents were no safe upgrade either: they
helped some models and got in the way of others.
[The numbers](#what-i-found) are below.

```
       ┌─▶ single        one agent ───────────────────────────────────────┐
       ├─▶ pipeline      analyzer ─▶ planner ─▶ implementer ─▶ verifier ──┤
task ──┼─▶ fan-out       splitter ─▶ 2 or 3 workers ─▶ merger ────────────┼─▶ tests ─▶ score
       └─▶ hierarchical  coordinator ◀─▶ specialists ─────────────────────┘
```

Each architecture works in its own sandboxed copy of the project.

It is built on the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview)
and runs on your machine, with your own Claude credentials. There is no server
and no telemetry.

## Try it

You need Node 22.18 or newer, and either a paid Claude plan or an API key.

```sh
git clone https://github.com/rsendz/splitbench && cd splitbench
npm install
npx splitbench run add-input-validation --model haiku --effort low
```

That costs a few cents for all four. Leave out the options to run it on Sonnet.
`npm link` makes `splitbench` available everywhere, without `npx`.

macOS needs nothing else. On Ubuntu and Debian, run
`sudo sh scripts/setup-ubuntu.sh` once. It installs the sandbox tools and, on
Ubuntu, replaces the AppArmor profile that keeps them from working. On other
Linux distributions, install `bubblewrap`, `socat` and `ripgrep`. On Windows,
use WSL2.

### Credentials

splitbench never sees your credentials. It starts the Claude Code binary that
ships with the SDK, which uses whatever is already set up:

- **A Claude plan.** Install [Claude Code](https://code.claude.com), run
  `claude`, and sign in with `/login`. Runs count toward your plan's limits.
- **An API key.** Set `ANTHROPIC_API_KEY`. It wins if you have both, unless you
  pass `--auth plan`.

When a plan's limit is reached, splitbench stops, grades what is finished and
tells you when the limit resets. `splitbench resume` does the rest later. It
also stops before a plan starts billing for extra usage, unless you pass
`--allow-overage`.

Anthropic recommends API keys for anything built on the SDK. Read their
[policy](https://code.claude.com/docs/en/legal-and-compliance) before using a
plan for more than your own runs.

## The four architectures

| | How it works | Worth trying when |
| --- | --- | --- |
| **Single agent** | One agent with every tool does the whole job. | The task is small, or its parts depend on each other. |
| **Pipeline** | Analyzer, planner, implementer, verifier. Each starts fresh and sees only the previous one's report. | The exploring would clutter the context of the writing. |
| **Fan-out** | A splitter divides the task in two or three. Workers run in parallel in separate copies, git merges them, and a merger agent resolves conflicts. | The parts are independent. |
| **Hierarchical** | A coordinator that cannot edit files delegates to an analyst, an implementer, a test writer and a reviewer, in whatever order it likes. | The task needs judgment about what to do next. |

The last column is the reasoning behind each design, not a finding. Finding out
is what the tool is for.

Everything else is held constant. Every agent, subagents included, uses the same
model, effort and base instructions. Budget and turn limits apply to an
architecture as a whole, however many agents it uses. Your own `CLAUDE.md`,
settings, skills and MCP servers are not loaded.

## What I found

I ran three of the built-in tasks on four models on December 30, 2026, with
splitbench 1.8 and version 0.3.358 of the Agent SDK. Every model got the same
settings: low effort, the test case's own limits, all four architectures at once
and no judge. Scores are out of 10, and the cost is for all four architectures
together.

`keep-comments`, the largest task, is to find and fix eight faulty rules in the
ESLint codebase. **This is one run per model**, so a single unlucky agent can
change a row:

| Model | Single Agent | Pipeline | Fan-Out | Hierarchical | Cost |
| --- | --- | --- | --- | --- | --- |
| Claude Sonnet 5.6 | 10.0 | 10.0 | 10.0 | 10.0 | $5.78 |
| Claude Sonnet 5.5 | 10.0 | 10.0 | 7.5 | 10.0 | $4.46 |
| Claude Haiku 5.5 | 7.5* | 10.0 | 7.5 | 6.7 | $0.97 |
| Claude Sonnet 4.6 | 5.8 | 5.8 | 6.7 | 5.8* | $13.44 |

\* Ran out of time after 30 minutes, and was graded on what it had done by then.

`fix-root-causes` hides four causes behind four bug reports. These are averages
of three runs:

| Model | Single Agent | Pipeline | Fan-Out | Hierarchical | Cost |
| --- | --- | --- | --- | --- | --- |
| Claude Sonnet 5.6 | 10.0 | 10.0 | 10.0 | 10.0 | $1.06 |
| Claude Sonnet 5.5 | 8.2 | 9.8 | 9.1 | 9.5 | $0.68 |
| Claude Haiku 5.5 | 10.0 | 9.8 | 9.3 | 10.0 | $0.10 |
| Claude Sonnet 4.6 | 6.0 | 6.7 | 6.7 | 6.7 | $1.37 |

`add-input-validation` turned out to be too easy to tell them apart. All 48
agent runs scored 10, and the single agent was the cheapest and the fastest on
every model.

- **Sonnet 5.6 never needed the extra agents.** It scored 10 every time, and the
  single agent was always the cheapest. On `keep-comments` the pipeline and the
  hierarchical team took about three times as long as the single agent. Fan-out
  was slightly faster.
- **Extra agents helped where one agent fell short.** On `fix-root-causes` they
  scored higher than the single agent on Sonnet 5.5 and 4.6. Splitting up the
  work also hurt: fan-out missed three of the ESLint rules on Sonnet 5.5, where
  the other three architectures missed none.
- **Haiku 5.5 did far better than its price suggests.** Its pipeline fixed all
  eight ESLint rules for $0.24, where the cheapest Sonnet agents to do that cost
  $0.86. Its other architectures missed one to four of them.
- **Sonnet 4.6 often fixed the symptom.** In 11 of 12 runs of `fix-root-causes`
  it stopped a refund from crashing but left the import that broke the order, so
  the refund was still wrong.

The result files are in [`docs/results`](docs/results). Their timestamps are in
UTC, so the `keep-comments` ones say December 31.

**These are few runs of few tasks, so don't read a ranking into them.** Agents do
something different every time. Use `--repeat 5` to see the spread, and
`--sequential` when latency matters, so they don't compete for your rate limit.

The star goes to the highest score. Scores within 0.5 of it are a tie, which the
lower cost decides, then the lower latency. An architecture that hit a limit or
crashed is still graded, but it cannot win.

## Usage

```
splitbench run <test-case>       run a built-in test case, or a JSON file of your own
splitbench resume <run>          finish a run that was cancelled or hit a plan limit
splitbench list                  list the built-in test cases
splitbench init                  create a test case by answering a few questions
splitbench history               list past runs
splitbench compare <a> <b>       compare two runs
splitbench replay <run>          play a past run back in the live view, for free
splitbench report <run>          write a run as a web page to share, in one file
```

The options of `run`:

| Option | Default | |
| --- | --- | --- |
| `-a, --arch <list>` | all four | any of `single,pipeline,fan-out,hierarchical` |
| `-m, --model <model>` | `claude-sonnet-5-6` | an alias or a full model id |
| `-e, --effort <level>` | `high` | `low`, `medium`, `high`, `xhigh` or `max` |
| `-b, --budget <usd>` | from the test case | limit per architecture |
| `-t, --max-turns <n>` | from the test case | limit per architecture |
| `--timeout <seconds>` | from the test case | limit per architecture |
| `-n, --repeat <n>` | `1` | trials of each architecture |
| `--sequential` | | one architecture at a time |
| `--pipeline-retry` | | if the pipeline's verifier finds the task incomplete, send it back to an implementer once |
| `--judge` | | let a model score the criteria that call for judgment |
| `--auth <source>` | `auto` | `auto`, `plan` or `api-key` |
| `--allow-overage` | | keep going when a plan starts billing extra usage |
| `--no-tui` | | plain lines, for CI and pipes |
| `-o, --output <file>` | | also write the result JSON here |
| `--keep` | | keep the agents' working copies |

`resume` keeps the settings the run was started with and every trial that
finished, even one that hit its own limits. With `--failed` it also repeats
trials that crashed, were not judged, or during which the computer slept. It
refuses if the project or the test case has changed since, because the results
would not be comparable.

Settings you use every time can go in `splitbench.config.json`, in the directory
you run it from:

```json
{
  "model": "sonnet",
  "effort": "high",
  "maxTurns": 50,
  "maxBudgetUsd": 2.0,
  "architectures": ["single", "pipeline"],
  "parallel": true,
  "outputDir": "./splitbench-results"
}
```

`SPLITBENCH_MODEL`, `SPLITBENCH_EFFORT`, `SPLITBENCH_MAX_TURNS`,
`SPLITBENCH_MAX_BUDGET`, `SPLITBENCH_OUTPUT_DIR` and `SPLITBENCH_VERBOSE`
override the file, and options override both.

### Keys

| Key | Action |
| --- | --- |
| `↑` `↓` | select an architecture, or scroll its log or changes |
| `d` | open or close its details: criteria, tools and everything it did |
| `v` | in the details, switch between the log and what it changed |
| `PgUp` `PgDn` | scroll a page at a time |
| `←` `→` | switch between architectures in the details |
| `e` | export the results as Markdown |
| `r` | run the same thing again |
| `q` | quit. During a run this stops the agents, then grades and saves what finished. Press it again to skip the grading |

## Test cases

| Name | Task |
| --- | --- |
| `add-input-validation` | Validate email and password on an Express signup endpoint |
| `add-error-handling` | Turn Express's HTML error pages into proper JSON errors |
| `fix-async-bug` | Find and fix race conditions in an inventory service |
| `fix-root-causes` | Trace four bug reports in a small shop to their shared causes |
| `implement-toolkit` | Implement three unrelated modules from their specs, which suits agents working in parallel |
| `keep-comments` | Find and fix the ESLint rules whose autofix deletes comments. Downloads ESLint, and takes 10 to 30 minutes |
| `refactor-to-typescript` | Convert a JavaScript module to strict TypeScript |
| `add-test-coverage` | Write tests for a module, graded by how many deliberately broken versions they catch |
| `extract-component` | Move part of a React component into its own file without changing the output |

Each one is graded mostly by hidden tests. The test suite checks that every
rubric fails the untouched project and gives a reference solution full marks.

### Your own

`splitbench init` writes a first version. This is a complete one:

```json
{
  "name": "rate-limit",
  "description": "Rate limit the login endpoint",
  "task_prompt": "Limit POST /login to 5 attempts per minute per IP address...",
  "target_dir": "./my-app",
  "setup": "npm ci",
  "test_command": "npm test",
  "hidden_tests": "./rate-limit-tests",
  "rubric": {
    "criteria": [
      {
        "name": "limits_attempts",
        "description": "The sixth attempt is refused",
        "points": 5,
        "check": "test",
        "test_command": "node --test hidden/limit.test.js"
      },
      {
        "name": "tests_pass",
        "description": "Nothing else broke",
        "points": 2,
        "check": "test"
      },
      {
        "name": "readable",
        "description": "The limiter is easy to follow",
        "points": 3,
        "check": "judge"
      }
    ],
    "total_points": 10
  },
  "timeout_seconds": 600,
  "max_budget_usd": 2.0,
  "max_turns": 50
}
```

Paths are relative to the JSON file. `setup` runs once, before the project is
copied for each architecture.

| Check | Passes when |
| --- | --- |
| `test` | `test_command` exits with 0. Falls back to the test case's own command. |
| `grep` | `pattern` matches in one of `files`. Set `absent` to require that it doesn't. |
| `diff` | something changed in each of `must_change` and nothing in `must_not_change`. |
| `judge` | A model gives 0 to `points`, without being told whose work it is reading. Left out of the score unless you pass `--judge`. |

**Prefer hidden tests.** The files in `hidden_tests` are copied over the
finished project before grading, so agents can neither see them nor get past
them by editing the existing tests. Say in the prompt whatever they depend on,
such as names, status codes and response formats. Otherwise you are grading
guesses.

## Results

Every run gets a directory in `splitbench-results/`:

| File | |
| --- | --- |
| `result.json` | scores, cost (also by agent), tokens, turns and tool calls, per trial and on average |
| `<architecture>-<trial>.diff` | what the agents changed |
| `events.jsonl` | everything that happened, for `splitbench replay` |

`splitbench report` turns a run into one web page, with what each architecture got
right, where the money went, what it changed and its last message.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/report-dark.png">
  <img src="docs/report-light.png" width="600" alt="A report on keep-comments: scores, cost and latency, then which rules each architecture fixed">
</picture>

It shows what each agent cost. Hierarchical figures are marked `~`, because the
SDK reports one total for the coordinator and its team, which splitbench divides
by how much each of them read and wrote.

`scripts/analyze.py` pools trials that used the same task, model and settings.
It needs nothing beyond Python 3.9:

```sh
python3 scripts/analyze.py compare splitbench-results
python3 scripts/analyze.py export splitbench-results --output results.csv
```

## How agents are contained

Agents run commands without asking, so they are boxed in:

- Each one works in a temporary copy. Your project is never touched. In a git
  repository, ignored files such as `.env` are not copied.
- Commands run in an operating system sandbox (Seatbelt on macOS, bubblewrap on
  Linux) that can write only to that copy and has no network access. This
  includes the tests run for grading, since they execute code the agents wrote.
- Reading and editing files outside the copy is refused, symlinks included.
- Hidden tests, past results, the other architectures' copies and splitbench's own
  repository cannot be read. Other clones of it on the same computer can.

This keeps ordinary mistakes from doing damage. It is not a guarantee against a
hostile project, so don't point it at code you don't trust. The `setup` command
in particular runs outside the sandbox, because installing packages needs the
network.

## Limits

- Cost is the SDK's estimate at list prices, not a bill. On a plan, it is what the
  same tokens would cost on the API.
- A turn limit counts every agent's turns, so architectures with more agents
  reach it sooner.
- The judge is a model from the same family as the agents. Treat its points as an
  opinion.
- A computer that sleeps during a run spoils it. splitbench keeps macOS and Linux
  with systemd awake, but not with the lid closed, and Linux may not allow it over
  SSH. If it sleeps anyway, the result is marked "Computer slept".
- Most of the built-in tasks are small. They are no substitute for a task from
  your own codebase.

## Development

```sh
npm run dev -- run fix-async-bug     # run from source
npm run check                        # types, lint, build and tests, same as CI
```

The tests replace the SDK with a fake, so they need no credentials and cost
nothing. They do run real sandboxed commands, install the fixtures' packages
from npm, and download ESLint from GitHub.

| Path | What's in it |
| --- | --- |
| `src/runner/architecture` | The four architectures, one short file each |
| `src/runner` | Workspaces, the sandbox, and the loop that runs everything |
| `src/sdk` | Agent roles, tools, and the only code that calls the SDK |
| `src/eval` | Test cases and grading |
| `src/tui` | The terminal UI, in Ink |
| `fixtures` | The projects agents work on, with hidden tests and solutions |

## License

MIT. See [LICENSE](LICENSE).
