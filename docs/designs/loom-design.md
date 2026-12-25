# Loom — agent pipelines as a managed library

Status: **Implemented (2026-12-06).** Name and scope approved by the owner;
stages S1–S5 are built. The user guide is [../loom.md](../loom.md).

Loom lets a user build reusable pipelines in which each step is an agent run, a
deterministic script, a check, a decision or a human approval. Work flows
through the graph, loops back with feedback when a check or review fails, and
finishes. The next task then starts, or the run simply ends for a one-shot job.

Loom is a **library and a product**, not a coding-only feature:

- We ship example templates, such as an implement → check → review → fix loop,
  a bug-hunt round, issue → PR, docs refresh and release notes.
- Users build their own, completely different pipelines in a personal or
  project library, with a visual editor and a live run view.
- Templates are parameterised. One pipeline can be reused with different
  models, prompts and tools.

**Out of scope:** `goal` and `SDD` stay separate products. Loom does not replace
or absorb them, and neither depends on Loom.

---

## 1. Vocabulary

| Term | Meaning |
|---|---|
| **Pipeline** | A versioned graph definition: nodes, edges, inputs, variables, triggers. |
| **Node** | One step. It has a type, a config, typed inputs and a typed output. |
| **Edge** | A directed link with an optional guard expression. A *back edge* closes a loop. |
| **Profile** | A reusable agent definition: provider, model, system prompt, tools, skills, capabilities and budget. Pipelines reference profiles by id. |
| **Run** | One execution of a pipeline for one *subject*: a task, a payload or manual input. |
| **Queue run** | A long-lived consumer that takes subjects one by one, such as a Kanban column, and starts a run for each. |
| **Library** | Where pipelines, profiles, scripts and prompts live. There are three tiers: bundled, user and project. |
| **Trigger** | What starts runs: manual, Kanban queue, cron, webhook, file watch or another pipeline. |

---

## 2. Library model

### 2.1 Tiers

| Tier | Location | Trust | Editable |
|---|---|---|---|
| Bundled | `packages/loom/src/library/bundled.ts` (shipped as source text, so the standalone binary carries it) | trusted | no; *Duplicate to my library* |
| User | `<wstackGlobalRoot>/loom/` | trusted (the user wrote it) | yes |
| Project | `<project>/.wrongstack/loom/` (committed, shareable with a team) | **untrusted** (see §9) | yes |

Ids are scoped by tier: `bundled:implement-review`, `user:nightly-deps` and
`project:release-notes`. When ids collide, resolution goes **project → user →
bundled**, but a project item can never *shadow* a profile that a user or
bundled pipeline references. References always include the tier once saved.

### 2.2 Item kinds

```
loom/
  pipelines/<id>.loom.yaml     graph definitions
  profiles/<id>.profile.yaml   agent profiles (provider/model/prompt/tools/skills)
  scripts/<id>.ts              script-node sources (TS stripped to JS, run in QuickJS)
  prompts/<id>.md              prompt bodies with {{ }} templating
```

Every item is a plain text file. Git diffs are readable, and users can edit them
by hand or in the editor.

### 2.3 Library management (all surfaces)

- Browse, search and filter by tier, tag and trigger kind.
- Duplicate. This is how a bundled template becomes a user's own pipeline.
- Import and export a **bundle**: a single `.loom.json` that holds the pipeline
  and every profile, script and prompt it references, plus a content hash.
  Importing always lands in the user tier, unless the user picks project, and
  shows the full diff and requested capabilities before saving.
- **Revision history.** Each save appends a revision to
  `<wstackGlobalRoot>/projects/<hash>/loom/revisions/<id>.jsonl`, or to the
  global store for user items. Users can diff and restore revisions, and every
  run records the exact revision hash it executed.
- **Validate**: schema, references, expressions, reachability, loop bounds and
  tool names that exist on this host. The editor, `wstack loom validate` and
  save all call it.

---

## 3. Pipeline definition

Pipelines are YAML. The editor round-trips them with the `yaml` package's
Document API so comments and ordering survive. JSON is accepted too.

```yaml
loom: 1
id: implement-review
title: Implement, check, review, fix
description: Every task goes through the same quality loop.
tags: [coding]

inputs:                       # parameters; the editor renders a form from these
  task:      { type: object, required: true }        # the subject
  implementer: { type: profile, default: bundled:implementer }
  reviewer:    { type: profile, default: bundled:reviewer }
  checks:    { type: string, default: "bun run lint && bun run test" }
  maxFix:    { type: integer, default: 3 }

vars:                         # run-scoped variables (initial values)
  notes: []

budget: { maxCostUsd: 5, maxWallMs: 3600000 }   # optional; unset = no cap

triggers:
  - kanban: { board: main, column: ready, onSuccess: complete, onFailure: fail }  # column filter lands in S2 (§6)

nodes:
  implement:
    type: agent
    profile: "{{ inputs.implementer }}"
    prompt: prompts/implement.md
    with:
      task: "{{ inputs.task }}"
      feedback: "{{ vars.notes }}"

  checks:
    type: check
    run: "{{ inputs.checks }}"

  review:
    type: agent
    profile: "{{ inputs.reviewer }}"
    prompt: prompts/review.md
    output:                    # JSON Schema the node must satisfy (§5.1)
      type: object
      required: [verdict, issues]
      properties:
        verdict: { enum: [pass, fix] }
        issues:  { type: array, items: { type: string } }

  collect:
    type: set
    vars:
      notes: "{{ append(vars.notes, review.output.issues, checks.output.tail) }}"

  ask:
    type: approval
    message: "{{ inputs.task.title }} still fails after {{ inputs.maxFix }} rounds."
    options: [retry, accept, abandon]

edges:
  - implement -> checks
  - checks -> review
  - from: review
    to: end.success
    when: "checks.ok && review.output.verdict == 'pass'"
  - from: review
    to: collect
    when: "else"
  - from: collect
    to: implement
    loop: { max: "{{ inputs.maxFix }}", onExhausted: ask, onStall: ask }
  - { from: ask, to: implement, when: "ask.output.choice == 'retry'", loop: { max: 1 } }
  - { from: ask, to: end.success, when: "ask.output.choice == 'accept'" }
  - { from: ask, to: end.failure, when: "else" }
```

### 3.1 Graph rules (validated)

- The graph has a single entry: either the first node, or `entry:` when set.
  Terminals are `end.success` and `end.failure`, and either may carry an
  `output:` mapping.
- Every edge that creates a cycle **must** be a `loop:` edge with an explicit
  `max`. Unbounded cycles are a validation error. Loom invents no default
  bound; the author always states one.
- Outgoing guards are evaluated in declaration order. `else` matches when
  nothing else does. A node with no matching edge fails the run with a precise
  error that names the node and the values involved.
- Parallel branches come from `map` nodes or from `parallel: true` fan-out
  edges, which join at a node with `join: all|any`.

---

## 4. Node types

| Type | Purpose | Key config |
|---|---|---|
| `agent` | Full agent loop with tools | `profile`, `prompt`, `with`, `output` schema, budget overrides |
| `llm` | A single model call with no tools: classify, route, summarise or extract | `provider`, `model`, `system`, `prompt`, `output` schema |
| `script` | Deterministic code in QuickJS that can call tools through the host's gateway | `code` (inline, never a template), `with` (rendered → `input`), `tools` (narrows only), `timeoutMs`, `maxCalls` |
| `check` | Shell command; `ok` = exit 0 | `run`, `cwd`, `timeoutMs`, `env` (names only) |
| `switch` | Pure routing node; its edges carry the guards | — |
| `set` | Assign or transform variables (`vars`, `queue`) | `vars`, `queue` |
| `approval` | Wait for a human choice in the WebUI, desktop, TUI or Telegram | `message`, `options`, `timeoutMs`, `onTimeout` |
| `map` | Run a sub-graph per item | `items`, `as`, `concurrency` (default 1), `body` (a sub-graph or a pipeline ref) |
| `pipeline` | Call another pipeline as a step | `ref`, `with` |
| `kanban` | Board operations: create or split a task, add a note or link, move | `op`, args |
| `http` | Outbound request to an allow-listed host | `url`, `method`, `headers`, `body`, `allowHosts` |
| `notify` | Message the user through the mailbox, WebUI toast or Telegram | `channel`, `text` |
| `wait` | Delay, or wait for an event or file | `ms` or `until` |

Every node exposes `<id>.ok`, `<id>.output`, `<id>.error`, `<id>.usage`
(tokens, cost, ms) and `<id>.attempt`, the loop iteration on which it ran.

### 4.1 Agent node and profiles

A profile maps onto the existing `SubagentConfig`
(`packages/contracts/src/types/multi-agent.ts`), which already carries
everything a profile needs:

| Profile field | `SubagentConfig` field |
|---|---|
| `provider`, `model` (optional pins; unset = resolved from the user's catalog by `tier`) | `provider`, `model` |
| `fallbackModels` | not in `SubagentConfig`; passed as the host's spawn fallback list |
| `system` (inline or `prompts/…`) | `prompt` |
| `tools`, `disabledTools` | `tools`, `disabledTools` |
| `capabilities` | `allowedCapabilities` |
| `skills` | `skillNames` / `requestedSkills` |
| `budget.{maxIterations,maxToolCalls,maxTokens,maxCostUsd,idleTimeoutMs,timeoutMs}` | same names |

```yaml
# profiles/reviewer.profile.yaml
id: reviewer
tier: strong            # resolved from the user's model catalog
# provider: openai      # optional pins (a user's own profile may set them;
# model: gpt-5.4        #  bundled profiles never do)
system: prompts/reviewer-system.md
tools: [read, grep, glob, git_diff, codebase_search]
capabilities: [fs.read]
skills: [code-quality-auditor]
budget: { maxIterations: 40 }
```

**Execution path (revised 2026-12-05 after a probe): a headless `wstack`
child process per agent node.** `wstack loom run` is a subcommand with no
`MultiAgentHost`, and `wstack loom serve` and the UI hosts need the same path,
so in-process spawning was dropped. Each agent node runs:

```
wstack --prompt <rendered task> --provider P --model M
       --append-system-prompt-file <profile system + inlined skills>
       --only-tools <profile.tools> [--allowed-tools <trusted tiers only>]
       --json-schema <node output schema> --max-budget-usd N
       --output-format stream-json --no-tui --no-interactive --no-models-refresh
```

The probe on 1.7.39 showed:

- The JSON result carries `status`, `sessionId`, `finalText`,
  `structuredOutput`, `schemaErrors` and `usage` (tokens, iterations, cost,
  elapsedMs).
- Cold start overhead is about 10 s per node.
- Writes follow the user's own autonomy mode, because the child loads the
  user's config. Loom therefore never raises autonomy.

**Limits of this path, stated plainly:**

- **System prompt:** `--system-prompt` only picks a variant (lite, pro or
  default). A profile's `system` is **appended** to WrongStack's base prompt;
  it does not replace it.
- **Skills:** there is no flag that loads a named skill. Loom reads the skill
  through the existing skill loader (gated, frontmatter stripped) and appends
  its body to the system prompt file.
- **Permissions:** a tool call the user's mode does not auto-approve is denied
  in a non-interactive child; it does not park. Human decisions inside a run
  go through `approval` nodes.
- **Sessions:** every node run creates a normal session, and its `sessionId`
  is journalled and linked from the run view. Hiding these sessions from the
  session list is S3 work.

The command and argv are built in one place (`packages/loom/src/agent/argv.ts`),
following `createHeadlessLaunchPlan`
(`packages/runtime/src/automation/launch-plan.ts`). The executable is resolved
the same way the host resolves its own `wstack` (dev script, standalone binary,
or the desktop engine copy).

---

## 5. Data flow

### 5.1 Structured output

An agent or `llm` node with an `output` schema passes it as `--json-schema`.
The headless CLI already validates the reply and makes one repair turn. Loom
reads `structuredOutput`. If `schemaErrors` is set, the node fails with
`error.kind = "output-schema"` and the validator messages. No contracts change
is needed.

Loom also re-checks the value with its own JSON Schema validator
(`packages/loom/src/schema/json-schema.ts`). This validator covers `type`,
`required`, `properties`, `additionalProperties`, `enum`, `const`, `items`,
`min/maxItems`, `min/maxLength`, `minimum/maximum` and `pattern`. It also
validates `inputs` and `set` results, so the engine never routes on a shape
it has not checked.

Nodes without an `output` schema expose `output.text`, which is the final text.

### 5.2 Variables and scopes

| Scope | Lifetime | Written by | Read as |
|---|---|---|---|
| `inputs` | run | trigger and caller | `inputs.x` |
| node outputs | run | the node itself | `review.output.verdict` |
| `vars` | run | `set` nodes, node `assign:` | `vars.notes` |
| `queue` | the whole queue run (across tasks) | `set` nodes with `queue:` | `queue.conventions` |
| `env` | names only, resolved at execution | — | `env.GITHUB_TOKEN` |
| `secrets` | references to the existing credential store | — | `secrets.npm` |

Secrets are never interpolated into prompts, logs or the journal. A secret can
reach only `check.env`, `http.headers` and `script` inputs, all marked
sensitive, and the journal records `«secret:npm»`.

### 5.3 Handoff, not transcripts

Agents never inherit another agent's transcript. An agent's input is the
rendered prompt plus `with:` values. `prompts/*.md` can include handoff helpers:
`{{ diff() }}` for the current working-tree diff, `{{ tail(checks.output, 200) }}`
and `{{ summary(implement) }}`. This keeps context and cost proportional.

### 5.4 Expressions

Guards and `{{ }}` templates share one small, side-effect-free expression
language implemented inside `packages/loom`:

- Literals, path access (`a.b[0]`), comparisons, `&&` `||` `!`, ternary.
- Functions: `len`, `contains`, `matches` (step-budgeted regex), `append`,
  `merge`, `tail`, `json`, `default`, `now`.

There is no `eval` and no dynamic `import`, which the standalone binary
forbids anyway. Anything heavier belongs in a `script` node.

---

## 6. Triggers and queue runs

| Trigger | Built on | Notes |
|---|---|---|
| `manual` | CLI, slash, WebUI and desktop *Run* | One-shot; the input form is generated from `inputs`. |
| `kanban` | `KanbanDispatchPort` (`reserveKanbanDispatch` → `startKanbanDispatch` → `completeKanbanDispatch` / `failKanbanDispatch`, with heartbeat) plus the completion gate (`attachVerificationReport`, `finalizeTaskCompletion`) | Queue run: claim the next ready task in the column, run, settle, repeat. |
| `cron` | `CronSchedule`, `validateCronSchedule` and `nextCronTime` from `packages/runtime/src/automation/schedule.ts` | Reuses the parser and semantics; no second cron implementation. |
| `webhook` | A WebUI server route behind the existing exposure guard and auth layers; reuses `verifyGitHubSignature` / `ingestGitHubEvent` from `packages/runtime/src/automation/github.ts` | GitHub sources reuse Automation's signature check, event names and filters. Generic sources use the same HMAC-SHA256 helper with a per-trigger secret from the credential store. Payload → `inputs`. **As built (S2):** a loopback receiver in `wstack loom serve --port` with its own HMAC check and `secretEnv`; see §9. |
| `watch` | **New work:** no file-glob watcher primitive exists (`process_watch` watches a command's output) | Debounced; built in `packages/loom/src/triggers/watch.ts`. |
| `pipeline` | The `pipeline` node or `onComplete: { start: <ref> }` | Chaining. |

**Kanban specifics**

- `reserveKanbanDispatch` (`packages/kanban/src/manager/dispatch.ts`) is a
  lease-fenced claim through `claimReadyTask`, so a reserved task is no longer
  ready for any other consumer. Loom and the director therefore never claim
  the same task. Loom heartbeats the lease for as long as the run lives.
- **Attribution:** `ReserveDispatchInput` has no free-form assignee. It
  attributes work by `sessionId`. As built (S2): the queue claims, heartbeats
  and settles under `loom-serve:<owner>`, the session that holds the lease;
  `kanban` nodes inside the run write under `loom:<runId>`.
- **Selection:** S2 added an optional `columnId` to `ReserveDispatchInput` and
  `ClaimKanbanTaskInput` (filtered in `claimReadyTaskOnBoard`, with tests).
  A trigger selects by `board`, `column` and `query`.
- Settlement uses `completeKanbanDispatch` / `failKanbanDispatch`, never a raw
  `moveTask`. The board's own lifecycle decides which column means done, so
  Loom hard-codes no column id.
- Evidence: a `loom://run/<id>` link and a summary with the cost. A managed
  board keeps it on the running → review transition; on any other board
  `completeKanbanDispatch` drops the evidence, so the host adds it with
  `addLinkToTask` (measured in the S2 acceptance). The richer verification
  report (check outputs, verdict, diff stat) is left to S3.
- Claims are persisted in `<projectState>/loom/triggers.json`, so a run
  finished by `wstack loom approve` in another process is still settled; a
  lost lease cancels the run.

**Relation to Automation.** `AutomationService` runs single-prompt jobs in a
Docker workspace. Loom runs graphs in the host. They stay separate. An
automation job can start a Loom pipeline by running `wstack loom run <ref>` in
its container. The two share the cron helpers and the GitHub signature and
event code. They share no store and no runner.

---

## 7. Execution engine

### 7.1 Where it runs

Agent nodes are child processes (§4.1), so the engine needs no
`MultiAgentHost` and runs in any process: `wstack loom run`,
`wstack loom serve`, or the WebUI server process, which also serves desktop.
Several engine processes per project are normal, so every cross-run
coordination point is a **file lock**, never an in-process structure:

- **Scheduler lease:** `<projectState>/loom/.scheduler.lock`, using the same
  pattern as goal's `.active-run.lock`. One holder owns the queue, cron,
  webhook and watch triggers.
- **Write lock:** `<projectState>/loom/.write.lock`, which serialises write
  nodes (§7.3).
- **Run lock:** `<projectState>/loom/runs/<runId>/.lock`. One engine drives a
  run at a time, and resume takes the lock over only after the holder's lease
  expires.

**Measured S1 (2026-12-05, Windows):** children are spawned non-detached
(the repo's Windows rule, which avoids visible console windows), and libuv/Bun
puts those children in a kill-on-close job. Hard-killing the engine therefore
kills its running child too. The recovery that worked in acceptance is the
re-run path described below: attempt 2 continued the same agent session,
because `--resume` reuses the session id taken from the child's `init` line.
On POSIX, children are detached and survive the engine, so the wait-or-kill
path applies.

**Orphan children:** when a node starts, the child's pid and `sessionId` are
journalled. On resume, if the pid is still alive, Loom waits for it or kills
it, depending on `resume.orphan` (`wait` by default). Loom never starts a
second writer while the first may still be editing the tree. A child that died
mid-node is re-run as a new attempt with `--resume <sessionId>` when the
session exists.

Each child gets `--max-spawns 0` unless the profile allows subagents, so one
node cannot fan out into a fleet on its own.

Long-lived triggers (queue, cron, webhook, watch) are owned by **one host per
project**, chosen by a lease file
(`<wstackGlobalRoot>/projects/<hash>/loom/.scheduler.lock`, the same pattern as
goal's `.active-run.lock`). Another host that opens the project shows the
schedule read-only and takes over if the lease expires. `wstack loom serve`
runs a headless host for machines without a UI.

### 7.2 Durable run journal

```
<wstackGlobalRoot>/projects/<hash>/loom/runs/<runId>/
  run.json            pipeline revision hash, inputs, status, totals
  events.jsonl        node.started / node.finished / edge.taken / var.set / approval.* …
  nodes/<nodeId>.<attempt>.json   full input/output for the inspector
```

This follows the `SddBoardStore` / `PhaseStore` patterns: atomic writes, file
locks and append-only events.

**Resume semantics:**

- On restart, an unfinished run rebuilds its state from `events.jsonl`.
- Finished nodes are never re-executed.
- A node that was in flight when the host died is re-run as a new attempt, and
  its prompt gets a `resumed: true` note. Agent work in the shared tree may be
  partial, and the agent sees that.
- `check`, `llm` and `script` nodes are re-run.
- `http` and `kanban` nodes record an idempotency key so a replay does not
  double-post.

### 7.3 Concurrency and the shared tree

The tree is shared and there are no worktrees, so:

- Each node gets an effective `writes` flag, derived from its profile's
  capabilities (`fs.write`, `shell.*`) or set explicitly.
- A **per-project write mutex** serialises write nodes across all runs.
  Read-only nodes run in parallel.
- `map.concurrency` defaults to 1, and the editor warns above 2, because
  fan-out burns provider quota.
- A queue run processes one subject at a time unless the trigger says
  `concurrency: n`. Even then, write nodes still serialise.

### 7.4 Loop safety

- `loop.max` is mandatory (§3.1).
- **Stall detection:** each loop edge fingerprints a hash of the guard inputs
  plus the working-tree diff. Two consecutive identical fingerprints take the
  `onStall` route, which defaults to failing the run with `kind: "stalled"`.
- Budgets (run, node, profile) are optional and enforced by the existing
  subagent budget machinery, plus a run-level cost sum. When the author sets
  no caps, `Config.limits` applies, and unset means no limit. Loom never
  invents a number.

### 7.5 Autonomy and approvals

Loom never raises autonomy. Agent nodes run under the user's current policy.
Each profile's `capabilities` list can narrow the auto-approved set but never
widen it beyond what the user's mode allows. Agent children are
non-interactive, so a tool call the user's mode would prompt for is **denied**
and never auto-approved. The denial is visible in the node's tool log.
`--allowed-tools` is passed only for profiles from the bundled or user tier.
Human decisions inside a pipeline are modelled as `approval` nodes, which do
park the run in `waiting-approval` and appear in the approval inbox.

---

## 8. Surfaces

### 8.1 WebUI and desktop (one implementation)

These live in the WebUI and are shared by desktop, as with the other surfaces.
The graph canvas uses `@xyflow/react`, which is already a dependency of
`packages/webui` and `apps/desktop-v2`.

1. **Library browser.** Three tier tabs, search, tags, *Duplicate*,
   import/export, revision history with diff and restore.
2. **Visual editor.**
   - A node palette. Each node type has an inspector form: profile picker
     (provider → model from the catalog, tools multiselect from the real tool
     registry, skills multiselect), prompt editor with `{{ }}` autocompletion
     of in-scope variables, and a JSON Schema builder for `output`.
   - Drag to connect, with guard editing on the edge. Loop edges render as
     back-arcs that show `max`.
   - A **YAML tab** with two-way sync, comment-preserving.
   - Inline validation markers, auto-layout, and an *inputs* form preview.
3. **Live run view.**
   - The same graph, with node states (pending, running, ok, failed, waiting).
   - Edge-taken highlights, and loop iteration badges such as `2/3`.
   - A per-node drawer: rendered input, output or JSON, the agent's tool calls
     streamed live, diff, check log, tokens and cost.
   - Run controls: pause, cancel, retry node, skip with value.
   - A timeline scrubber that replays from the journal.
4. **Runs and queues.** Active runs, history, filters, and queue consumers per
   trigger (start, stop, next scheduled time from `previewSchedule`).
5. **Approval inbox.** Pending `approval` nodes and parked permission prompts.

**Protocol:** a new `loom.*` frame family in
`packages/webui-protocol/src/loom.ts`, following the `agent_watch.*`
precedent:

- `loom.library.list|get|save|delete|import|export|history`
- `loom.validate`
- `loom.run.start|cancel|pause|resume|retry|approve`
- `loom.run.snapshot` and streaming `loom.run.event`
- `loom.trigger.list|start|stop`

**As built (S3).** The WebUI server only reads: it lists the library and
runs, reads journals without taking a lease, and tails open runs. Every
change (start, resume, pause, cancel, retry, approve) is a `wstack loom`
child process, so trust, leases and `--allow` grants stay in one place. The
server finds the CLI next to itself and refuses one whose `--version`
differs. Pause and cancel of a run another process drives go through a
`control.json` file in the run directory that the driver polls. The shared
view lives in `packages/project-surfaces/src/loom/`. Frames are
`loom.state.get`, `loom.pipeline.get`, `loom.run.get` and
`loom.run.start|resume|pause|cancel|retry|approve`; the server answers with
`loom.state`, `loom.pipeline`, `loom.run.snapshot`, `loom.run.event`,
`loom.run.action` and `loom.error`. Deferred to S4: the editor and library
frames, the timeline scrubber, skip with value, trigger start/stop with next
fire times, trusting a project pipeline from the UI, and the VibeUI
surface.

**As built (S4).** `@wrongstack/loom/edit` (browser-safe, `yaml` only) edits
the YAML Document: an unedited document prints back byte for byte, and an
edited one keeps every original line whose content did not change, so
opening a pipeline never changes the hash that trust and arm are pinned
to. Node positions are never written. The same module carries the
inspector field specs. New frames (webui-protocol `loom-library.ts`):
reads in the server (`loom.item.get|history`, `loom.validate`,
`loom.catalog.get`, `loom.bundle.export|preview`, `loom.trust.review`,
`loom.triggers.get`) and writes as `wstack loom` children pinned to what
was shown (`save --base`, `delete|import|trust --expect`, plus
`duplicate`, `restore`, `arm`, `disarm`, `serve`, `serve --stop`,
`skip`). Tools and skills in the pickers come from the installed CLI
(`wstack tools catalog`, `wstack skills --json`), models from the saved
providers. Requests carry a token the answer echoes. `serve --stop`
writes `serve-control.json`, which the serve polls. Not done: the
editor's `{{ }}` help is an insert menu, not inline autocompletion, and
the VibeUI surface (moved to S5).

### 8.2 CLI and TUI

- `wstack loom list|show|validate|run|runs|logs|serve|import|export|triggers`
- `/loom` slash command with list, run, status and approve. It is registered in
  the WebUI router as well, so it never falls through to the model.
- The TUI shows a compact run tree with node states. Editing stays in the
  WebUI and YAML.

---

## 9. Security and trust

- **Project library is untrusted** (same boundary as in-project config). The
  first run of a project pipeline, and the first run after its content hash
  changes, needs explicit user approval. The approval screen shows the
  requested tools, capabilities, `check` commands, `http` hosts and secret
  references. Approval is pinned to the hash.
- A project pipeline cannot reference a user-tier secret unless the user maps
  it during approval.
- Imported bundles are shown in full before saving, and are stored with their
  origin.
- `http` nodes need an explicit `allowHosts`. Loopback and private addresses
  are refused unless the user explicitly allows them.
- `check` commands run through the existing shell tool path (kill guard, Windows
  spawn conventions, exec allowlist). They do not get a new spawner.
- Webhook endpoints are off unless a trigger is armed. As built (S2) they are
  served by `wstack loom serve --port`, bound to 127.0.0.1 only (exposing them
  is the user's tunnel), with mandatory HMAC-SHA256 over the raw body, a 1 MiB
  cap, and replay blocked by delivery id (recorded only once a run started, so
  a failed start stays retryable). The secret comes from the environment
  variable the trigger names (`secretEnv`); moving it to the credential store
  and the route behind the WebUI exposure guard belongs to S3.
- Triggers never fire from the file alone: `wstack loom arm` records the
  pipeline hash in the user's state, and an edited pipeline is paused until
  armed again.
- Script nodes reach tools only through the CLI tool gateway (read-only
  default). Grants come from the user's `--allow` on `run`/`resume`/`approve`/
  `serve`; the validator rejects grant-like keys and templated `code` in a
  pipeline.
- The journal redacts secrets (§5.2).

---

## 10. Package layout

```
packages/loom/                    new; depends on contracts, core (ports, utils), persistence
  src/schema/        pipeline.ts profile.ts validate.ts (Ajv) errors.ts
  src/expr/          lexer.ts parser.ts eval.ts functions.ts
  src/library/       tiers.ts resolve.ts store.ts revisions.ts bundle.ts trust.ts
  src/engine/        runner.ts graph.ts scheduler-lease.ts write-mutex.ts stall.ts budget.ts
  src/engine/nodes/  agent.ts llm.ts script.ts check.ts set.ts approval.ts map.ts
                     pipeline.ts kanban.ts http.ts notify.ts wait.ts
  src/journal/       run-store.ts events.ts replay.ts redact.ts
  src/triggers/      manual.ts kanban-queue.ts cron.ts webhook.ts watch.ts
  src/ports.ts       LoomAgentRunner, LoomScriptRunner, LoomShell, LoomKanban
  src/library/bundled.ts  bundled pipelines, profiles and prompts as text
packages/loom/src/agent/      argv.ts child-runner.ts stream-json.ts (headless wstack child, §4.1)
packages/runtime/src/loom/    binds the remaining ports (toolflow, kanban) for S2
packages/kanban/src/manager/dispatch.ts    + optional columnId on ReserveDispatchInput
packages/toolflow/src/run-script.ts        extracted standalone runner (see below)
packages/webui-protocol/src/loom.ts
packages/webui-server/src/server/loom-*.ts
packages/webui/src/features/loom/          library, editor, run view, inbox
packages/cli/src/subcommands/handlers/loom.ts, slash-commands/loom.ts
```

- **Layering:** `packages/loom` reaches the agent host, toolflow, shell and
  kanban only through `ports.ts`. Runtime binds them, so `check:core-layers`
  stays green and `loom` does not depend on `coordination`.
- **Script runner (as built, S2):** no toolflow extraction was needed. The
  CLI adapter (`cli/src/subcommands/handlers/loom-script.ts`) takes
  `tool_script` from the built-in registry and runs it on a fresh serve
  context per node run, with `catalogTools` = the gateway's exposed tools and
  `nestedToolCall` routed through `ToolGateway.call` (one-shot mode: the index
  is caught up per run, session-bound tools stay withheld). The node's code is
  wrapped so `input` is a JSON literal and the return value comes back as one
  marked JSON line, not presentation text. Same QuickJS limits, no second
  sandbox.
- **Where ports are bound (as built):** the CLI binds every port
  (`loom-host.ts`, `loom-kanban.ts`, `loom-script.ts`, `loom-serve.ts`), and
  imports Loom, Kanban, runtime cron and the gateway lazily. Moving the
  binding into `runtime/src/loom/` for the WebUI server is part of S3.
- Every file stays under the 700-line cap. Each node type gets its own file.
- **Dependencies:** `yaml` and `cron-parser` are already in the workspace, and
  `ajv` is already in `webui-protocol`. Before adding any of them to
  `packages/loom`, check the registry and match the workspace's version (see
  AGENTS.md §3).

---

## 11. Bundled library (initial set)

| Pipeline | Shape |
|---|---|
| `implement-review` | agent → check → review agent → loop with feedback → approval on exhaustion |
| `bug-hunt-round` | discover → reproduce (check must FAIL) → fix → same proof must PASS → regression test → repo checks |
| `issue-to-pr` | webhook/manual → plan (llm) → implement-review (sub-pipeline) → PR via `gh` check node |
| `review-gate` | diff → N reviewer profiles via `map` (concurrency 1) → `llm` merge → verdict |
| `docs-refresh` | changed files → docs agent → link check → approval |
| `release-notes` | git log since tag → llm draft → approval → write file |
| `triage-inbox` | cron → list new issues (http) → llm classify → kanban create tasks |

**As built (S5).** The seven above plus `make-it-pass`, `safe-refactor`,
`test-gap`, `plan-and-build`, `dependency-upgrade`, `security-review`,
`pr-description`, `kanban-worker`, `daily-digest` and `flaky-test-hunt`, and
three building blocks other pipelines map over (`review-one`, `kanban-card`,
`repeat-check`). They live in `packages/loom/src/library/bundled/*.ts`,
aggregated by `bundled.ts`. `issue-to-pr` stops before any model runs when
`git status --porcelain` lists anything, since `git add -A` would commit it. It makes a `loom/<run-id>` branch,
stages and commits with fixed `check` commands (the planner's title is the
message only when it matches a shell-safe pattern), shows `git log -1 --stat`
in the approval, then pushes and opens the pull request, so no issue text
reaches a shell. (The `git` tool asks for permission and has no `add`, so a
headless agent cannot commit with it.)
`triage-inbox` reads public repositories only (the `http` node carries no
secrets), and ships without the cron trigger: its repository and board are
the user's, so a duplicate adds `cron: { expression, inputs: { repo, board } }`. Acceptance: `tests/bundled-library.test.ts` validates every item
and its references; `tests/bundled-acceptance-*.test.ts` run every template
end to end on fake ports and check the rendered prompts and commands; a CLI
test checks every profile tool and skill against a clean install. These
prove the wiring, not the prompts: no template has run against a real model.

Profiles shipped: `implementer`, `reviewer`, `test-writer`, `doc-writer` and
`classifier`, plus `planner`, `bug-hunter` and `security-reviewer`. Each pins a tier and capability set, never a specific model; the
model resolves from the user's catalog at run time unless the user pins one.

---

## 12. Delivery stages (full product; every stage is in scope)

| Stage | Contents | Done when |
|---|---|---|
| S1 Engine core (**done**, uncommitted) | schema + validate, expressions, library tiers and store, journal and resume, `agent`/`llm`/`check`/`set`/`switch` nodes, loop and stall, manual trigger, `wstack loom` CLI | A bundled `implement-review` runs end to end from the CLI, survives a mid-run kill and resumes. |
| S2 Full node set and triggers (**done 2026-12-05**, uncommitted) | `script` (gateway adapter, §10), `approval`, `map`, `pipeline`, `kanban`, `http`, `notify`, `wait`; kanban queue, cron, webhook and watch triggers; scheduler lease; write mutex; trust approvals | A queue run drains a Kanban column with evidence attached, and a cron run fires from `wstack loom serve`. |
| S3 Run surfaces (**done 2026-12-05**, uncommitted) | `loom.*` protocol, live run view, run history, approval inbox, `/loom` in TUI/WebUI (queue/trigger panel moved to S4, see §8.1 as built) | A run can be watched, approved and retried from WebUI and desktop. |
| S4 Visual editor and library browser (**done 2026-12-05**, uncommitted) | canvas editor, inspectors, schema builder, YAML two-way sync, revisions, import/export bundles; from S3: queues/trigger panel (start, stop, next fire), timeline scrubber, skip with value, trusting a project pipeline from the UI (the VibeUI surface moved to S5) | A new pipeline can be built in the editor with no YAML and run. |
| S5 Library and docs (+ VibeUI surface) (**done 2026-12-06**, uncommitted) | full bundled set (§11), `docs/loom.md` user guide, help modules, acceptance runs per template | Each bundled template has a recorded passing acceptance run. |

Testing: unit tests per node type and expression function; an engine test with
a fake agent port covering loops, stall, resume and the write mutex; protocol
round-trip tests; UI component tests; and per-template acceptance at S5.

---

## 13. Open questions

1. **Sharing beyond files.** Bundles cover team sharing through git or a file.
   Should there also be a hosted gallery through HQ? This is not needed for
   anything above.
2. **Per-run model override UI.** A "run with different models" quick action
   can override profile models for a single run without editing. Should it
   exist? It is cheap to add in S3.
