# splitbench

[![check](https://github.com/rsendz/splitbench/actions/workflows/ci.yml/badge.svg)](https://github.com/rsendz/splitbench/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Should this be one agent, or several? splitbench gives the same coding task to
four agent architectures at once, grades what each one produced, and shows you
the score, cost and latency side by side.

It is built on the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview)
and runs on your machine. There is no server and no telemetry. The only thing
it talks to is Claude, with your own credentials.

## Try it

You need Node 22.18 or newer, and either a paid Claude plan or an API key.

```sh
git clone https://github.com/rsendz/splitbench && cd splitbench
npm install
npx splitbench run add-input-validation
```

That is the whole setup. Sign in to Claude Code first if you haven't, as
described under [Credentials](#credentials). To use `splitbench` from any
directory, without `npx`, run `npm link` once.

macOS needs nothing else. On Ubuntu and Debian, run
`sudo sh scripts/setup-ubuntu.sh` once. It installs the sandbox tools and, on
Ubuntu, replaces the AppArmor profile that keeps them from working. On other
Linux distributions, install `bubblewrap`, `socat` and `ripgrep`. On Windows,
use WSL2.

For a cheap first look, add `--model haiku --effort low`.

## Credentials

splitbench has no login of its own and never sees your credentials. It starts
the Claude Code binary that ships with the SDK, which uses whatever is already
set up:

- **A Claude plan.** Install [Claude Code](https://code.claude.com), run
  `claude`, and sign in with `/login`. Runs count toward your plan's usage
  limits, and the cost shown is what the same tokens would cost on the API.
- **An API key.** Set `ANTHROPIC_API_KEY`.

If you have both, the API key wins, because that is how Claude Code resolves
them. Pass `--auth plan` to ignore the key for one run. The status bar always
says which one is in use.

A full run is four agents working at once, which can take a real bite out of a
plan's five hour window. When the limit is reached, splitbench stops, saves
and grades what it has, and tells you when the limit resets. After that,
`splitbench resume` finishes the run. It also stops before a plan starts billing
for extra usage, unless you pass `--allow-overage`.

Anthropic recommends API keys for anything built on the SDK, and does not let
other products offer Claude login. Read their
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

By default the pipeline ends with the verifier's report, whatever it says. With
`--pipeline-retry`, a verifier that finds the task incomplete sends its report
to a fresh implementer, once and within the same limits. Runs with and without
it are not pooled or compared without saying so.

Everything except the architecture is held constant. Every agent, subagents
included, uses the same model, the same effort and the same base instructions.
Budget and turn limits apply to an architecture as a whole, however many agents
it uses. Your own `CLAUDE.md`, settings, skills and MCP servers are not loaded.

## Reading a result

**Don't read a ranking into one trial of one small task.** Agents do something
different every time. Use `--repeat 5` to run each architecture several times and
see the mean with its spread, and `--sequential` when latency matters, so they
are not competing with each other for your rate limit.

The star goes to the highest score. Scores within 0.5 of it count as a tie,
since that is less than one opinion of the judge is worth, and then the lower
cost wins, followed by the lower latency. An architecture that hit a limit or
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

`splitbench resume` uses the settings the run was started with. It keeps every
trial that finished, including those that hit their own turn, budget or time
limit, and runs the ones that were cut off or never started. If the project, the
test case or its hidden tests have changed since, it refuses, because the results
would not be comparable. The report says that the run was resumed, since latency
depends on what else is running at the time.

Settings you use every time can go in `splitbench.config.json`, in the
directory you run it from:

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
| `q` | quit. During a run this stops the agents and saves what there is |

## Built-in test cases

| Name | Task |
| --- | --- |
| `add-input-validation` | Validate email and password on an Express signup endpoint |
| `add-error-handling` | Turn Express's HTML error pages into proper JSON errors |
| `fix-async-bug` | Find and fix race conditions in an inventory service |
| `fix-root-causes` | Trace four bug reports in a small shop to their shared causes |
| `implement-toolkit` | Implement three unrelated modules from their specs, which suits agents working in parallel |
| `keep-comments` | Find and fix the ESLint rules whose autofix deletes comments. Downloads ESLint |
| `refactor-to-typescript` | Convert a JavaScript module to strict TypeScript |
| `add-test-coverage` | Write tests for a module, graded by how many deliberately broken versions they catch |
| `extract-component` | Move part of a React component into its own file without changing the output |

Each one is graded mostly by tests the agents never see. The test suite checks
that every rubric fails the untouched project and gives a reference solution
full marks.

## Your own test cases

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
copied for each architecture, and is not part of anyone's time.

| Check | Passes when |
| --- | --- |
| `test` | `test_command` exits with 0. Falls back to the test case's own command. |
| `grep` | `pattern` matches in one of `files`. Set `absent` to require that it doesn't. |
| `diff` | something changed in each of `must_change` and nothing in `must_not_change`. |
| `judge` | A model gives 0 to `points`, without being told whose work it is reading. Left out of the score unless you pass `--judge`. |

Grading starts once every agent has stopped, so it cannot slow down one that is
still working. If the judge fails, its criteria are left out and the result is
marked "Not judged".

Keep the computer awake during a run. splitbench does that for you on macOS, and
on Linux with systemd, except when you close the lid. Linux may not allow it over
SSH. If it sleeps anyway, the agents lose time and connections, so the result is
marked "Computer slept" and is best thrown away.

**Prefer hidden tests.** The files in `hidden_tests` are copied over the
finished project before grading, so agents can neither see them nor get past
them by editing the existing tests. A `grep` only shows that the right words are
there.

Say in the prompt whatever your tests depend on, such as names, status codes and
response formats. Otherwise you are grading guesses.

## Results

Every run gets a directory in `splitbench-results/`:

| File | |
| --- | --- |
| `result.json` | scores, cost (also by agent), tokens, turns and tool calls, per trial and on average |
| `<architecture>-<trial>.diff` | what the agents changed |
| `events.jsonl` | everything that happened, for `splitbench replay` |

The cost of each agent is in the report, the details and `result.json`.
In the hierarchical architecture these figures are marked `~`. The SDK reports
one total for the coordinator and its team, so splitbench divides it by how much
each of them read and wrote.

`scripts/analyze.py` looks across runs, with nothing to install beyond Python
3.9. It pools trials that used the same task, model and settings:

```sh
python3 scripts/analyze.py compare splitbench-results
python3 scripts/analyze.py summary splitbench-results --format table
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
- Hidden tests, past results and the other architectures' copies cannot be read.

This keeps ordinary mistakes from doing damage. It is not a guarantee against a
hostile project, so don't point it at code you don't trust. The `setup` command
in particular runs outside the sandbox, because installing packages needs the
network.

## Limits

- Cost is the SDK's estimate at list prices, not a bill. Figures marked `~` are
  rougher still. During a run, they settle once the agent finishes.
- A turn limit counts every agent's turns, so architectures with more agents
  reach it sooner.
- The judge is a model from the same family as the agents. Treat its points as
  an opinion.
- It compares architectures, not models. To compare models, do two runs and use
  `splitbench compare`.
- Most of the built-in tasks are small. They show overhead well, but they are no
  substitute for a task from your own codebase.

## Development

```sh
npm run dev -- run fix-async-bug     # run from source
npm run check                        # types, lint, build and tests, same as CI
```

The tests replace the SDK with a fake, so they need no credentials and cost
nothing. They do run real sandboxed commands, install the fixtures' packages from
npm, and download ESLint from GitHub.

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
