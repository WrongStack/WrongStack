# Loom — agent pipelines

A **pipeline** is a saved workflow. A **run** is one attempt to carry it out.
For example, `implement-review` makes a change, runs your checks and asks a
reviewer to assess the work. If the checks or review fail, the implementer
gets the feedback and can try again up to a limit.

Use Loom for repeatable work with several steps, a decision, or an independent
review. For a one-line edit or a single question, ask the agent directly.

- **Ask the agent** to [find and run a workflow](#ask-the-agent-to-use-loom).
- **Choose it yourself** in WebUI or Desktop: open **Loom → Run**, review the
  inputs, then start. **Results** shows what happened.
- **Use a terminal** for [commands and examples](#quick-start).

Pipelines live in a **library** with three tiers:

| Tier | Location | Notes |
|---|---|---|
| bundled | ships with WrongStack | read-only; `duplicate` to change |
| user | `~/.wrongstack/loom/` | your own pipelines, profiles and prompts |
| project | `<project>/.wrongstack/loom/` | shared through git; untrusted (see below) |

Design and roadmap: [designs/loom-design.md](designs/loom-design.md).

## Ask the agent to use Loom

You don't need to know a pipeline name or write YAML. In an interactive CLI,
WebUI or Desktop conversation, try:

> Find a Loom workflow for reviewing the login changes. Compare the options,
> explain what each one does and what it might change, then wait for me to choose.

For one focused review, look at `bundled:review-one`. For an implementation
followed by checks and a review, consider `bundled:implement-review`. Give it
your project's actual test command: its default `git status --short` lists
changed files but does **not** test them.

### When the agent suggests a workflow

With Tool Coach enabled, the agent can get one short suggestion for a matching
request. You don't need to mention Loom. For example:

| What you ask | Suggested workflow | Why |
|---|---|---|
| “Fix the failing parser tests.” | `bundled:make-it-pass` | Runs the failing command again after each fix. |
| “Investigate intermittent parser test failures.” | `bundled:flaky-test-hunt` | Repeats the test to see whether it fails consistently. |
| “Refactor the parser without changing behavior.” | `bundled:safe-refactor` | Checks the baseline before making changes and tests again afterward. |

These are suggestions, not automatic starts. The rules look for specific English
phrases, not every possible task. Say **“without Loom”** to suppress the hint.
Automatic hints name only bundled workflows. An explicit search also finds your
own and project workflows, and explains why a suggested match ranks first.

**Choosing a check:** When a workflow takes `checks`, `check` or `command`,
`loom_inspect` can show commands and the root manifest they came from. For
example, in a Bun project with a `test` script, the agent might propose
`bun run test` for `inputs.checks`. Check the script and scope first: a root
script may test the entire repository. If you need one workspace, give the
agent the narrower command to run from the project root. If no reliable command
is found, the agent should ask rather than guess. Inspection never runs these
commands or changes defaults. Your launch confirmation shows the actual inputs.

### Learning from runs

Ask: “Compare the workflows you ran in this conversation. Which checks passed
on the first try, which needed fixes, and what did we spend?”

`loom_outcomes` summarizes the agent's recent runs in this conversation,
grouped by workflow and revision. Use `ref: "bundled:repeat-check"` to narrow
it down. The conversation keeps up to 50 launch records. The report shows up
to 15 groups and counts unfinished runs, unavailable evidence and launch
failures separately. It doesn't read other conversations or count child runs
again. A retry stays part of the original run.

- **Succeeded** means the workflow reached its success branch. A **clean run**
  also recorded at least one direct check, every check attempt passed with exit
  code 0, and no step was skipped. **Recovered** means a check failed earlier
  but the last attempt at each direct check passed, with no skips, and the
  workflow succeeded. Neither label proves the task was completed.
- The report counts approval requests, not human decisions. Elapsed time
  includes pauses. Cost per clean run divides the group's total recorded spend
  (including unsuccessful runs) by the number of clean runs. It is unavailable
  if any cost is missing or there were no clean runs.

**Remember one check.** Ask: “Remember the check from that clean run for
future reviews in this project.” With SAGE enabled, `loom_remember_check`
takes the run ID and asks you to confirm a project memory. It needs one
unambiguous root package check from a bundled workflow. The observation records
its command, workflow revision and a fingerprint of `package.json`, not logs,
script bodies or conversation IDs. A later `loom_inspect` can highlight the
check if the memory is active, the same revision and manifest still match,
and the project still offers that command. It never sets an input. You can
review the observation in SAGE under the `loom-check` tag.

**Draft a reusable workflow.** Ask: “Turn our repeated checks into a draft
called `parser-checks`. Show me the steps without saving or running it.”
`loom_propose` takes the original `ref` and a new `id`. Each proposed command
must have passed in two separate clean runs of the current revision with the
same root manifest. No SAGE memory is required. Both features recognize only
root `test`, `typecheck`, `lint` and `build` scripts offered by the project
planner. Older runs without a manifest fingerprint can appear in the report
but cannot supply checks.

Review the JSON draft and the actual scripts before saving it in the Loom
editor. Scripts can change files or use the network. The draft asks for
approval before the first command and stops on a failed check. Generating it
doesn't save, trust, schedule or run anything.

### Connecting a run to a task

Try: “Read the parser card on our Kanban board. If a workflow fits, explain
why and show me the checks before starting it.”

Tool Coach can suggest one workflow per turn. If your request didn't already
get a suggestion, two kinds of results can supply the missing context:

- **Kanban, Goal and SDD:** When the agent reads a single card with `kanban`
  (`get_task`), Loom considers pending or ready work. Cards mirrored from a
  Goal phase or a spec-driven development (SDD) task keep their source label.
  A board listing alone doesn't select a card.
- **Fleet:** When `await_tasks` returns a successful worker's structured report,
  Loom considers the suggested next steps, not the work already done. Partial
  reports, clipped rows and free-form summaries don't trigger suggestions.

The suggestion includes a **work reference** (`workRef`), such as
`goal:board7:card3` or `fleet:task5`. The agent can pass it to `loom_run` to
link the run to that card or worker task. Use the reference from the recent
result in this turn, not a guessed ID. If the result has left the conversation
context, read the card again or start a separate, unlinked run.

The confirmation shows the link. Ask “Which checks passed for that task?” to
have the agent match `loom_status` and `loom_result` to the same reference.
The link records **why** you started the run. It doesn't reserve the task,
transfer its permissions or budget, or satisfy its acceptance criteria. Check
that no other worker is already doing it. The original owner still verifies and
closes the work. The Kanban Companion cannot launch runs.

### From request to result

1. **Find a workflow.** `loom_search` ranks names, tags and descriptions.
   A match is a suggestion, not permission to run it. `bundled:`, `user:` and
   `project:` tell you exactly which copy the agent is considering.
2. **Review the plan.** `loom_inspect` shows the steps, required inputs,
   defaults, expected output fields, declared budget and known effects.
   Check the actual command, not just the title. A step that doesn't declare
   writes can still run a shell command. Project items require your trust;
   references chosen during a run are checked when Loom uses them.
3. **Decide.** `loom_run` asks before launching. The normal tool permission
   prompt may appear first. Choose **Yes, proceed once** only after reviewing
   the project, workflow and values. Declining, dismissing, delegating the
   choice or having no interactive prompt does not authorize a start.
4. **Follow progress.** `loom_status` without an ID lists recent requests;
   with a run ID it reports progress. A launch receipt means **starting**,
   not finished. The workflow continues independently of the conversation.
   Use **Loom → Results** for the full history or ask “How is that run going?”
5. **Use the evidence.** `loom_result` returns the declared output on success,
   recent check attempts, errors and recorded cost. Ask “Which checks actually
   passed, what remains unverified, and what should we do about it?”

If a run is **waiting**, a person must answer in Loom or the terminal. The agent
can request `pause`, `resume`, `cancel` or `retry` with `loom_control`, each
with your confirmation. Pausing interrupts work; resuming can repeat the
interrupted step. Cancelling doesn't undo changes. The tools cannot approve a
step, skip it or grant trust. A Loom worker cannot start another agent run
through these tools.

### Waiting and spending limits

Try: “Run the review with a $2 budget and a ten-minute time limit. Wait up to
20 seconds for the result, then tell me what still needs my attention.”

- **How long the agent waits:** `loom_status` with a `runId` and `waitMs: 20000`
  returns as soon as the workflow stops, needs approval or finishes. It includes
  the available evidence. The maximum wait is 30 seconds; omit `waitMs` for an
  immediate snapshot. `waitExpired: true` means only that the agent stopped
  waiting. Interrupting the wait doesn't cancel the workflow.
- **How long the workflow can run:** `maxWallMs: 600000` on `loom_run` sets a
  ten-minute elapsed-time limit from the start, including time spent paused or
  awaiting approval. `maxCostUsd: 2` limits recorded model costs. Both are
  optional and can only tighten the pipeline's own limits. Resuming or retrying
  does not reset them. In the terminal, use `--run-wall-ms 600000` and
  `--run-cost-usd 2` with `wstack loom run`.
- **What the limits enforce:** Loom checks before starting another step. A step
  already in progress can finish over budget. These are not hard billing caps.
  A child workflow inherits the remaining limits. A `map` step divides the
  remaining cost budget equally among its items, even if they run in parallel.
  The parent records child costs when the step finishes.

### Worked example: check a command

Ask: “Use Loom's repeat-check to record the installed Node version. Show me
the command before you run it and tell me the exit code afterward.” This is a
small example to learn the flow, not a reason to use a pipeline for every command.

| Agent tool | What to provide |
|---|---|
| `loom_search` | `query: "repeat-check"` |
| `loom_inspect` | `ref: "bundled:repeat-check"` |
| `loom_run` | The same `ref`, the returned `revision`, `requestId: "node-version-1"` and `inputs: {"command":"node --version"}` |
| `loom_status`, then `loom_result` | The `runId` returned by `loom_run` |

**Read both results.** `repeat-check` records a command's outcome even if it
fails. `status: success` means Loom completed the workflow. `output.ok: false`
with `exitCode: 7` means the command failed. A skipped check isn't a pass.
The report shows the last 20 direct check attempts, not every child run. Long
outputs are marked as previews; inspect the project result for details.

**If something changes:** `revision` identifies the pipeline text reviewed by
the agent. If the definition changes before launch, inspect it again. A
`requestId` names one intended start; reuse it with identical inputs after a
lost reply, not to request another run. This protection lasts while the request
is in the conversation's 50-entry Loom history. The `runId` identifies the
actual execution. These tools only manage agent requests in the current
conversation; older runs remain accessible through project history until pruned.
Never put secrets in workflow inputs: run records persist on disk.

## Quick start

To run a workflow yourself from PowerShell, first list the library, then run
an example in a project that defines `lint` and `test` scripts:

```powershell
wstack loom list
wstack loom run bundled:implement-review task="Add input validation to the signup form" checks="bun run lint && bun run test" maxFix=3
```

`Ctrl+C` pauses a run. `wstack loom resume <run-id>` continues it from the
journal: finished steps are not repeated, and a step that was interrupted is
re-run, continuing the same agent session.

| Command | What it does |
|---|---|
| `list [pipelines\|profiles\|prompts]` | Library items in every tier |
| `show <ref> [--kind profile\|prompt]` | Print an item |
| `validate <ref\|file.loom.yaml>` | Errors and warnings for a pipeline |
| `run <ref\|file> [name=value ...] [--inputs-file f.json] [--json]` | Run in the foreground |
| `resume <run-id>` / `cancel <run-id>` | Continue, or stop for good. When another process is driving the run, `cancel` asks that process to stop it |
| `pause <run-id>` | Ask the process driving a run to pause it: the step in flight is interrupted (its process stops) and `resume` re-runs it — an agent continues its session |
| `retry <run-id> [--node id]` | Re-run a failed or cancelled run from its failed node (or the node given); finished steps before it are kept |
| `skip <run-id> [--node id] [--value json]` | Continue a failed or cancelled run past its failed node (or the node given), as if it returned the value; the value must match the node's `output` schema |
| `pending`, `approve <run-id> <choice> [--by name] [--approval-seq seq]` | Runs waiting at an `approval` node, and the answer that continues one; `--approval-seq` answers only that request and refuses when the run waits on a newer one |
| `runs`, `logs <run-id>` | Run history and one run's journal |
| `prune [--days n] [--keep n] [--yes]` | Show (or, with `--yes`, delete) settled runs older than `--days` (30) while keeping the newest `--keep` (20); running and leased runs are never touched |
| `duplicate <ref> <new-id> [--tier project]` | Copy into your library, or the project's |
| `history <id>`, `restore <id> <hash>` | Saved revisions of your own items |
| `save <id> --file f [--kind k] [--tier project] [--base hash\|new]` | Write an item from a file; `--base` refuses when it changed since you read it |
| `delete <id> [--kind k] [--tier project] [--expect hash] [--yes]` | Remove an item; its revisions stay, so `restore` brings it back |
| `export <ref> [--out f.loom.json]` | A pipeline with every profile, prompt and child pipeline of yours it uses, as one file |
| `import <f.loom.json> [--tier project] [--expect hash] [--yes]` | Shows what it writes and what it can do, then adds it |
| `trust <ref> [--yes]`, `untrust <id>`, `trusted` | Approve a project pipeline (see Safety) |
| `arm <ref> [--trigger n]`, `disarm <ref>`, `armed` | Turn a pipeline's triggers on or off |
| `serve [--port n]`, `serve --stop` | Run the armed triggers until `Ctrl+C`, or stop the serve of this project |
| `where` | Library and state paths |

`run`, `resume`, `retry`, `skip`, `approve` and `serve` take
`--allow <capability,...>` for script nodes (see Safety). Exit codes: 0 success,
1 failure, 2 usage, 3 waiting for an approval, 130 paused.

A ref is `id`, or `tier:id` (`bundled:implement-review`). A bare id looks in
project → user → bundled. Items that a bundled or user pipeline references
never resolve to a project file, so a project cannot shadow them.

## The lifecycle of a run

1. **Author.** Put a pipeline in `~/.wrongstack/loom/pipelines/<id>.loom.yaml`
   (yours) or `<project>/.wrongstack/loom/pipelines/` (shared through git;
   untrusted until approved). Profiles and prompts it references live in the
   same tier's `profiles/` and `prompts/`. `duplicate`, `save`, `import` and
   the editor write these files for you. In the WebUI or desktop editor, the
   graph reads top to bottom. Return routes run beside the step cards in
   separate lanes where they overlap; bounded loops use a dashed line. Pick a
   **Step** to zoom to it and edit its settings, or choose **Overview** to refit
   the graph. Drag from a bottom handle to a top handle to add a route. Use
   **Auto arrange** to reset manual moves without changing the YAML.
2. **Validate.** `wstack loom validate <ref|file>` prints errors and warnings
   (exit 1 on errors). The editor validates as you type and marks the nodes an
   issue concerns.
3. **Trust project items.** `wstack loom trust project:<id>` shows what the
   pipeline can do — the agents and their tools, the shell commands a `check`
   runs and which environment variables it reads, the hosts an `http` node
   reaches, the tools a script may call — and approves that exact content:
   every project item it uses is pinned by hash. Any edit needs a new
   approval, and a run that loads an unapproved item fails with `untrusted`.
   References chosen at run time by a template (a profile or child pipeline
   picked from data) are listed separately; approve those items on their own.
4. **Start.** `wstack loom run <ref|file> name=value ...` creates the run
   directory (`wstack loom where` prints its root) and drives it. Inputs are
   coerced to the declared types; `--inputs-file` takes JSON; `--run-id` lets
   a host name the run before the child creates it.
5. **Execute and route.** One node at a time, along the first edge whose
   `when` is true. Every step's journal line, child output and prompts land in
   the run directory; `agent` steps are headless `wstack` children whose cost
   counts against the run's `budget` (the remainder is passed to each child as
   `--max-budget-usd`). After a step, guards route on `<id>.ok`, `<id>.output`,
   `<id>.error`; a failed node ends the run unless `onError: continue`
   (checks continue by default). A loop edge stops at its `max`, or earlier
   when two rounds end identically (`stalled`).
6. **Interrupt and correct.** `Ctrl+C` (or `pause`) stops the driver; the step
   in flight is interrupted. `resume` continues from the journal without
   repeating finished steps — an interrupted agent continues its session, and
   a step that had actually finished is collected instead of re-run.
   `retry <run-id>` reopens a failed or cancelled run at its failed node with
   earlier results kept; `skip` continues past it with a value you give.
   Both refuse child runs — retry or skip the parent instead.
7. **Approve.** An `approval` node parks the run (`waiting`; exit code 3). It
   appears in `wstack loom pending` and the UI's Approvals tab;
   `wstack loom approve <run-id> <choice>` records the answer and continues
   the run. A `timeoutMs` approval decides itself (`onTimeout`, else the node
   fails) the next time the run is driven — `serve` re-drives parked runs
   every 30 s, otherwise `resume`.
8. **Watch.** `wstack loom runs` and `logs <run-id>` print history and one
   run's journal. The WebUI and desktop Runs tab show the live graph and
   stream the running agent's step feed into the drawer. Pick a **Step** to
   see its status, attempts, output and full route conditions. Replay uses
   the journal up to the selected point. Taken counts refer to destinations,
   not individual guards when several routes share a destination. VibeUI
   lists a run's steps without the live feed.
9. **Automate.** Declare `triggers:` in the pipeline, `wstack loom arm <ref>`,
   and keep `wstack loom serve` running (one per project). Armed means the
   trigger may fire; serve does the firing.

## The bundled library

These ship with WrongStack. Run them as they are with their inputs, or
`duplicate` one into your library to change it. `wstack loom show <id>` prints
one, with every input it takes.

| Pipeline | What it does | Inputs you give |
|---|---|---|
| `implement-review` | An implementer makes a change, the checks run, a reviewer gives a verdict, and failures go back with the feedback | `task`, `checks` |
| `make-it-pass` | Runs a command; while it fails, an agent fixes what the output points at. No model runs when it already passes | `command` |
| `bug-hunt-round` | Finds one bug it can tie to a contract, writes a proof that must fail, fixes until the proof passes and the checks stay green; the proof stays as the regression test | `scope`, `proofCommand` |
| `safe-refactor` | Stops if the checks already fail, then refactors through `implement-review` with a task that forbids behaviour changes | `goal`, `checks` |
| `test-gap` | Finds behaviour no test pins, then a test writer adds the tests | `scope`, `checks` |
| `plan-and-build` | A planner splits a goal into steps; after you approve the plan, each step runs through `implement-review` in order. A failed step does not stop the later ones; the run then fails | `goal`, `checks` |
| `dependency-upgrade` | Bumps one dependency, adapts the code to its breaking changes, and loops until the install, checks and review pass | `package`, `checks` |
| `review-gate` | Several reviewers, each with a focus (correctness, security, tests by default), then one pass or block verdict; the run fails on block | `base` |
| `security-review` | Reports exploitable problems with severity; a high or critical one waits for a person to accept the risk or block | `scope` |
| `pr-description` | Writes a pull request title and description from the commits and diff | `base` |
| `issue-to-pr` | Needs a working tree without uncommitted changes, because it commits everything in it. Plans from an issue and builds it, commits it on a new `loom/<run-id>` branch with fixed git commands, and after you approve what was committed, pushes it and opens a pull request with `gh` | `issue`, `checks` |
| `release-notes` | Drafts release notes from a commit range and, after your approval, adds them to the changelog | `version`, `range` |
| `docs-refresh` | Updates the documentation for what changed since a base, runs a docs check, and asks whether to keep the result | `base`, `check` |
| `triage-inbox` | Reads a public GitHub repository's newest open issues, classifies them and adds a Kanban card per issue | `repo`, `board` |
| `kanban-worker` | Works a Kanban column as a queue (arm it, then `serve`): every ready task goes through `implement-review` | trigger inputs |
| `daily-digest` | A weekday 09:00 digest of the commits since yesterday, in the run log (arm it, then `serve`) | `since` |
| `flaky-test-hunt` | Runs a test command several times and says whether it is stable, flaky or broken | `command`, `runs` |

`review-one`, `kanban-card` and `repeat-check` are building blocks that other
pipelines run once per item; they also run on their own.

Bundled profiles: `implementer`, `reviewer`, `test-writer`, `doc-writer`,
`planner`, `bug-hunter`, `security-reviewer` and `classifier` (for `llm`
steps). None of them pins a model: each
step runs on your default model unless you duplicate the profile and set
`provider` and `model`.

A few rules hold for every bundled pipeline:

- Text written by others (an issue, a Kanban task, a web response) reaches
  agents only, never a shell command.
- Anything that leaves your machine (`git push`, `gh pr create`) waits for an
  approval and runs as a fixed command.
- `checks` is a command you choose. On Windows it runs in PowerShell 7 when
  `pwsh` is installed, otherwise in Windows PowerShell, where a chain such as
  `bun run lint && bun run test` does not work (`WRONGSTACK_SHELL=cmd` picks
  cmd.exe instead). On Linux and macOS it runs in bash.

## Pipeline format

```yaml
loom: 1
id: implement-review
inputs:
  task: { type: string, required: true }
  maxFix: { type: integer, default: 3 }
vars:
  feedback: []
nodes:
  implement:
    type: agent
    profile: "bundled:implementer"
    prompt: prompts/implement        # or inline text with {{ }} templates
    with: { task: "{{ inputs.task }}", feedback: "{{ vars.feedback }}" }
  checks:
    type: check
    run: "bun run test"
  review:
    type: agent
    profile: "bundled:reviewer"
    prompt: prompts/review
    output:                          # JSON Schema the agent's answer must match
      type: object
      required: [verdict, issues]
      properties:
        verdict: { enum: [pass, fix] }
        issues: { type: array, items: { type: string } }
  collect:
    type: set
    vars: { feedback: "{{ review.output.issues }}" }
edges:
  - implement -> checks -> review
  - { from: review, to: end.success, when: "checks.ok && review.output.verdict == 'pass'" }
  - { from: review, to: collect, when: else }
  - from: collect
    to: implement
    loop: { max: "{{ inputs.maxFix }}", onExhausted: end.failure }
```

### Rules

- **Edges:** the first edge whose `when` is true is taken, and `else` catches
  the rest. A node with no outgoing edge ends the run successfully. The
  terminals are `end.success` and `end.failure`.
- **Loops:** every cycle needs a `loop:` edge with `max`. When two rounds in a
  row end identically (same outputs, same working-tree diff), the loop stops
  with `stalled`, or follows `onStall`.
- **Budget:** `budget: { maxCostUsd, maxWallMs }` caps the whole run. The
  remaining cost is passed to each agent as `--max-budget-usd`.

### Node types

| Type | Does |
|---|---|
| `agent` | A headless `wstack` run with a profile's model, tools and system prompt |
| `llm` | One answer without project tools (classify, summarise, extract); `provider`, `model`, `system` |
| `check` | A shell command; `ok` is exit code 0. It gets your environment without provider keys, tokens or the vault passphrase; `env: [NAMES]` makes it hermetic (base variables plus exactly those names, shown on `trust`) |
| `set` | Assigns `vars` |
| `switch` | Routing only |
| `approval` | Parks the run until someone answers (`wstack loom approve`); `options`, `timeoutMs` + `onTimeout` |
| `pipeline` | Runs another pipeline as a child run; `ref`, `with` |
| `map` | Runs a child pipeline once per item of `items`, `concurrency` at a time |
| `wait` | Sleeps `ms`, or polls until `untilFile` exists (optional `timeoutMs`, then the node fails) |
| `notify` | Writes `text` to the run log (`channel: run`) |
| `http` | One request to a host in `allowHosts`; public addresses unless `allowPrivate: true`, redirects are not followed, the body is capped at 1 MiB, and credentials in the URL are refused; output has `status`, `headers`, `body`, `json` |
| `kanban` | `note`, `link`, `create` or `move` on a task; by default the task a queue trigger claimed |
| `script` | A ToolFlow program that calls tools (`tools.read(...)`) and returns a value |

A script's `code` is fixed text and never a template. Values reach it only
through `with:`, which is rendered and handed over as the JSON value `input`:

```yaml
  count:
    type: script
    code: |
      const hits = await tools.grep({ pattern: input.symbol });
      return { files: hits.split('\n').length };
    with: { symbol: "{{ inputs.symbol }}" }
    tools: [grep]            # optional: narrows what the program may call
```

Its output is `{ value, log, calls }`, so a guard can route on
`count.output.value.files > 10`.

Every node exposes `<id>.ok`, `<id>.output`, `<id>.error`, `<id>.usage` and
`<id>.attempt`. An `agent` or `llm` step with an `output` schema gives the
parsed JSON as `<id>.output`; without one, its reply is `<id>.output.text`. A failed agent fails the run unless it has `onError: continue`.
A failed check never fails the run on its own; you route on `checks.ok`.

### Expressions

`{{ }}` templates and `when` guards use a small, side-effect-free language:

- path access: `review.output.issues[0]`
- comparisons: `==` `!=` `<` `>`
- logic: `&&` `||` `!`
- ternary: `a ? b : c`
- arithmetic
- functions: `len`, `contains`, `matches`, `append`, `merge`, `tail`,
  `head`, `join`, `default`, `json`, `keys`, `first`, `last`, `slice`, `lower`,
  `upper`, `trim`, `str`, `num` and `now`

A template that is exactly one `{{ expr }}` keeps the value's type.

## Profiles

```yaml
# ~/.wrongstack/loom/profiles/reviewer.profile.yaml
id: reviewer
provider: openai            # optional pins; unset = your default model
model: gpt-5.4
system: prompts/reviewer-system
tools: [read, glob, grep, diff]
skills: [code-quality-auditor]
budget: { maxIterations: 40, maxCostUsd: 1 }
```

**How a profile is applied:**

- `system` is **appended** to WrongStack's own system prompt; it does not
  replace it.
- Skills are inlined into the same text.
- `tools` becomes `--only-tools`. A name the host does not have is ignored, not rejected; check the step's `init` line in the run directory.
- Agents cannot spawn subagents unless the profile sets
  `allowSubagents: true`.

## In the WebUI, desktop and VibeUI

Open **Tools → Loom** in the WebUI, the **Loom** page of a project in the
desktop app, or type `/loom`. The view has five tabs:

- **Runs**: run history. Opening a run shows its graph live: node states,
  the edges taken, how many times a node ran (`gate ×2`), and a drawer with each
  node's output, errors, tokens and cost. Buttons resume, pause, retry or
  cancel it; a run waiting at an `approval` node shows the question with a
  button per choice and, when it has one, its deadline.
  The timeline under the header replays the journal line by line. A failed
  node offers *Continue past this node*: give its result as JSON and the
  run goes on from it (`wstack loom skip`). An agent node also shows the
  session it ran in and its token use, and a `pipeline` or `map` node links
  to the child runs it started. While an agent runs, its step feed (assistant
  text, tool calls and results) streams into the drawer; replaying the timeline
  hides live steps. The run list can be filtered by run or pipeline text and
  by status.
- **Pipelines**: pick one to see its graph and fill in its inputs, then
  start it. Tool grants for script nodes go in the *Tool grants* field, the
  same as `--allow`. *Edit* opens it in the editor; *New* starts an empty
  one. A project pipeline that is not approved shows what it can do and an
  *Approve and trust* button (the same review as `wstack loom trust`).
- **Library**: pipelines, profiles and prompts of every tier, with search
  and tier filter. Profiles open in a form (provider and model from your
  saved providers, tools and skills from this install), prompts as text.
  *History* lists saved revisions with a diff and *Restore*; *Duplicate*
  copies any item, bundled ones included, into your library; *Export* and
  *Import* move a pipeline with everything it uses as one `.loom.json`.
- **Triggers**: every declared trigger, whether it is armed, when an armed
  cron trigger fires next, *Arm*/*Disarm*, and *Start serve*/*Stop serve*.
- **Approvals**: every run waiting for an answer.

### In VibeUI

VibeUI has a **Pipelines** dialog (sidebar → Pipelines, or the command
palette): pending approvals with their choices, recent runs, and the library
as cards. Pick a pipeline to fill in its inputs and start it; the run opens
as a list of its steps with their state, attempt and time, and a step's
output opens on a click. *Resume*, *Pause*, *Retry from the failed step* and
*Cancel* show when they apply. Building and editing pipelines, trusting a
project pipeline, triggers and skipping a step stay in the WebUI and the
desktop app.

### The editor

The editor builds a pipeline without writing YAML: the palette adds a node
of any type (wired after the selected node), dragging from a node's right
handle to another node adds a route, and Delete removes the selection. The
inspector edits the selected node's settings, its routes (guard, order,
loop bound), or with nothing selected the pipeline's title, inputs and
start node. Structured output has a field-by-field schema builder. The
*YAML* tab shows the same text and accepts edits; comments and layout you
wrote survive edits made in the graph. Validation runs as you type and
marks the nodes it concerns. *Save* writes to your library or the
project's and refuses if the file changed since you opened it. Node
positions are not saved; the graph lays itself out.

The view drives runs through the same `wstack loom` commands, run as child
processes, so trust checks, leases and grants are the CLI's, and every
write is pinned to the version you saw. In the terminal UI, `/loom` lists runs and
pipelines, and `/loom run`, `/loom approve`, `/loom retry` drive them in the
background.

### From a conversation

In WebUI and Desktop, open **Loom → Run** to choose a saved pipeline, review its
inputs, and start it. **Results** opens automatically after a successful launch
and shows live progress, final output, and past runs. Use **Pipelines** to edit
saved pipelines, and **Approvals** to see what's waiting for a decision.

To attach a run to a conversation instead, type one of these commands and submit
it. VibeUI also has a **Run Loom pipeline** button beside the composer:

```text
/loom run
/loom run bundled:implement-review
/loom run bundled:implement-review {"task":"Add validation to the signup form"}
```

The first command opens the picker. Supplying a pipeline ID selects it if it is
unique and trusted; a qualified ref such as `bundled:implement-review` avoids
ambiguity. Fill in the declared input fields or pass a JSON object to prefill the
review. The review stays in this conversation: **Confirm and run** starts the
pipeline; submitting the command itself only opens the review. The command
isn't sent to the model and does not include chat attachments or file references.

In WebUI and Desktop, the review opens in a dialog without moving the composer.
If your last message matches a bundled workflow, `/loom run` can show why it
fits. **Review suggestion** loads its input fields; it doesn't send your
message to the workflow or start a run. An explicit pipeline choice takes priority.

Once the conversation has Loom runs, **Loom activity** opens its own results and
pending approvals. Reopening the conversation reloads its history. For the
project-wide run history, full graph, and journal, use **Loom → Results**.

For agent runs, the activity card shows the linked task when available,
recorded spending and the cost limit if set. The limit isn't a price estimate.
Check attempts appear separately from workflow status: a successful workflow
can still report a failed command. Only the last 20 direct attempts are shown.

Choose **Continue with result** on a finished agent run to add a question to
your draft. It refers to the run by ID without copying its output. Edit it or
remove it before sending. This action never restarts the workflow.

Chat-driven runs are manual runs: they do not require arming or `wstack loom
serve`. The normal trust and execution permissions still apply. The chat action
never grants additional script capabilities, and ordinary messages do not start
runs or answer approvals. Telegram's general message and approval tools are not
Loom controls.

A conversation's runs update it live: as one of them moves, the host pushes its
chat state to the connections displaying that conversation (coalesced per burst;
an approval or an ending is sent at once). Each card shows the run's status,
cost and elapsed time, its bounded result or error, and a pending approval with
its choices and, when the node sets a timeout, when it decides itself. A new
approval is also announced to assistive technology. A chat request names the
conversation it belongs to, and the host refuses one that names a different
conversation than the connection is on. Runs carry the trigger detail
`chat:<session-id>`, the same stamp the terminal's `/loom run` uses, so
`/loom chat` and the conversation panel read the same runs (older browser runs
stamped `webui-chat` stay readable through the conversation's chat record).

## Triggers

A pipeline's `triggers:` block never starts anything by itself. You arm a
trigger with `wstack loom arm <ref>`; the approval is pinned to the pipeline's
content, so an edited pipeline stays paused until you arm it again. Armed
triggers fire only while `wstack loom serve` runs (one per project).

```yaml
triggers:
  - kanban: { board: <board-id>, column: todo, concurrency: 1 }
  - cron: { expression: "0 9 * * 1-5", timezone: Europe/Istanbul }
  - webhook: { secretEnv: LOOM_HOOK_SECRET, github: true, events: [push] }
  - watch: { paths: ["src/**/*.ts"], debounceMs: 2000 }
```

| Trigger | Behaviour |
|---|---|
| `kanban` | Treats a column (or board, or `query`) as a work queue: claims the next ready task, runs the pipeline with the task as `inputs.task`, keeps the lease alive, then completes the task with a `loom://run/<id>` link, or fails it |
| `cron` | Five-field cron. Fires missed while serve was down collapse into one run; a fire is skipped while the previous run is still active, unless the trigger sets `overlap: allow` |
| `webhook` | `POST http://127.0.0.1:<port>/hooks/<tier>/<id>/<trigger>`, signed with HMAC-SHA256 (`x-loom-signature: sha256=...` or GitHub's `x-hub-signature-256`) and a delivery id that is accepted once |
| `watch` | Matching files changed; never fires on changes made while a Loom run is active |

Task text and webhook payloads reach the pipeline labelled as untrusted data.
Never put them into a `check` command, where their authors could run code
(`validate` warns); hand them to an agent, or to a script node's `with:`.
`serve` resumes runs its triggers started when it stopped, and decides
approval timeouts of parked runs.

## Safety

- Agent steps run with **your** autonomy mode; Loom never raises it. A tool
  call your mode would ask about is denied, because steps are
  non-interactive.
- The project tier is untrusted. A project pipeline, and every project
  profile and prompt it uses, runs only after `wstack loom trust <ref>`, which
  shows what it can do (agents, shell commands, hosts, tools) first. The
  approval is pinned to the content; any edit needs a new one.
- `check` commands never receive provider API keys, tokens or the vault
  passphrase from WrongStack's environment. A variable a check really needs
  must be named in its `env:` list, which `trust` shows.
- Script nodes call tools through the same gateway as `wstack tools run`:
  read-only by default. The `--allow` flag on a driving command grants more;
  a pipeline file cannot.
- Each run's journal, child outputs and prompts are stored in
  `~/.wrongstack/projects/<project>/loom/runs/<run-id>/`.
- Two steps that write never run at the same time in one project. A step
  writes when it is an `agent` node or sets `writes: true`; write steps take a
  project-wide lock.

## Known limits and behaviors

Verified against the source (`packages/loom`, `packages/cli`,
`packages/webui-server`, `packages/project-surfaces`); each item names where it
lives. The first list is current behavior; the second is what is not built.

**Current behavior an operator should know:**

1. **Pause interrupts the step in flight.** A pause request is a control file
   the driver polls every 500 ms; it aborts the run's signal, the running
   child process is stopped, and the run parks as interrupted — it is not a
   graceful "finish this step first"
   (`engine/runner-core.ts` `drive`, `shell/shell-runner.ts`,
   `agent/child-runner.ts`). On resume the interrupted step re-runs; an agent
   continues its session, and a step whose child had already finished is
   collected instead of re-run.
2. **Views keep bounded history.** A run snapshot carries the newest 2,000
   journal events (`truncated: true` past that; the full journal is
   `wstack loom logs`), at most 200 live step lines, and journal strings are
   cut at 4,000 characters (`webui-protocol/src/loom.ts`).
   A check's log keeps its last 400 lines (256 KiB on disk)
   (`engine/nodes/basic.ts`, `shell/shell-runner.ts`).
3. **`http` nodes are SSRF-fenced.** The host must be in `allowHosts`;
   loopback, private and link-local addresses additionally need
   `allowPrivate: true`; redirects are not followed; the body is capped at
   1 MiB; credentials in the URL are refused (`shell/http-client.ts`,
   `engine/nodes/io.ts`).
4. **Approval timeouts need a driver.** A parked run's `timeoutMs` only
   decides when something drives the run again: `serve` re-drives parked runs
   every 30 s, otherwise `resume` (`engine/runner-core.ts` `expireApproval`,
   `triggers/scheduler.ts` `recheckWaiting`).
5. **Kanban leases.** A queue claim defaults to a 10-minute lease, is
   heartbeated at half the TTL, and losing it cancels the run. A claim is
   persisted, so a run finished by another process (an approval answered in a
   terminal, say) is still settled on the next tick (`triggers/kanban-queue.ts`).
6. **WebUI actions are gated twice.** Every Loom verb starts a `wstack loom`
   child — trust, leases and grants stay with the CLI — and the WebUI's own
   trust boundary must first allow the `process.spawn` capability
   (`process.terminate` for cancel/pause)
   (`webui-server/src/server/loom-routes.ts`). After authorization the host
   stages start inputs in `<state>/loom/drivers/inputs/<run-id>.json` and
   attempts to remove that hand-off file on launch failure or driver exit.
   This does not erase the run journal. Project and chat approval buttons
   send the displayed request's `approvalSeq`; the CLI checks it under the
   run lease. A stale answer cannot approve a later request. Clients without
   sequence support must update before answering through the UI.
7. **Driver logs.** A verb the WebUI starts writes its output to
   `<state>/loom/drivers/<run-id>.<verb>.log`; a detached `serve` writes
   `drivers/serve.log`. A child that exits with the run still open broadcasts
   a `loom.error` with the log's last lines
   (`webui-server/src/server/loom-host.ts`).
8. **Script nodes default to 60 s** (`timeoutMs` raises it; `maxCalls` caps
   tool calls). A tool call a pipeline cannot confirm fails with an
   actionable message, not silence (`engine/nodes/script.ts`,
   `cli/src/subcommands/handlers/loom-script.ts`).

**Not built yet (do not mistake these for bugs):**

- `notify` nodes accept a `channel`, but every current host delivers only
  `run`; other channels are refused (`cli/src/subcommands/handlers/loom-host.ts`).
- `wstack loom runs` prints the newest 30 runs and takes no limit flag; the
  WebUI shows the newest 100 (`cli/src/subcommands/handlers/loom.ts`,
  `webui-server/src/server/loom-host.ts`).
- A per-run model override ("run with different models") and a hosted gallery
  beyond file bundles are open questions, not built
  (`docs/designs/loom-design.md` §13).
- The editor does not save node positions; graphs lay themselves out.
