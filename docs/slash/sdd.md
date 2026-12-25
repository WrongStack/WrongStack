# /sdd - AI-Driven Spec-Driven Development

## What it does

`/sdd` runs a structured AI-driven workflow for building features: the AI asks clarifying questions, generates a spec, creates an implementation plan, breaks it into tasks, and executes them. Each phase advances through `/sdd approve`.

## Phase flow

```text
questioning -> spec_review -> implementation -> task_review -> executing -> done
```

1. **`/sdd new [title]`** - Start a session. AI prompts you with contextual questions about the feature.
2. **Answer naturally** - The AI continues the interview.
3. **`/sdd approve`** - When enough context exists, the AI generates the spec. `/sdd approve` moves to `spec_review`.
4. **Review spec** - Run `/sdd spec` to read it.
5. **`/sdd approve`** - Approve spec -> moves to `implementation`; AI generates implementation plan and tasks.
6. **`/sdd approve`** - Approve tasks -> moves to `executing`; AI executes tasks one by one.
7. **`/sdd done <N>`** - Mark a task done by number or fuzzy title match.
8. **`/sdd tasks`** - View live progress with a progress bar, sorted by status.
9. **`/sdd next`** - See the next task the AI should work on and what blocks it.
10. **`/sdd critical`** - Analyze which tasks are on the critical path.

## Task planning and selection

The terminal and wizard use the same task proposal format. Each task can name an
approved requirement with `specRequirementId` and prerequisites with `dependsOn`
(an array of task IDs). The planner receives the requirement IDs and acceptance
criteria. The graph includes a fallback task for each requirement the proposal
omits. If the terminal receives only a prose plan, approving it generates the
implementation graph from the spec. Revising the spec detaches the old graph.

Use the row numbers from **the current `/sdd tasks` listing** for `done`, `skip`,
`fail`, `review`, and `edit`. Status changes can reorder the list. Refresh it
before the next command, or use a task title where supported. `done` can finish
a reviewed task; `skip` can return failed or reviewed work to pending.

## Auto-detection patterns

During terminal execution, report completions on separate lines outside fenced
code blocks. Numbers in a single reply refer to the same task list:

- `✅ Task: <exact title>` or `✅ <exact title>`
- `Task N: complete`, `Task N: done`, or `Task N: finished`
- `Completed: <exact title>`, `Done: <exact title>`, or `Finished: <exact title>`
- `/sdd done N`

Such a report is not a check, so the task goes to **review** (👁) instead of
done. The tasks after it go on; only the plan stays open. Look at the work, then
accept it with `/sdd done <N>` or `/sdd done all`, or send it back with
`/sdd return <N> :: <what to change>`; the note goes to the next attempt. In the
WebUI and the Desktop app, open the task on the SDD board or on the Kanban board
of the run. The TUI board (`Ctrl+B`) lists the tasks that wait.

## Key subcommands

| Usage | Effect |
|---|---|
| `/sdd new [title]` | Start new session (add `--force` to skip resume check) |
| `/sdd new --from [id]` | Start from a requirement intake record; without an id, the newest submitted one |
| `/sdd resume` | Resume saved session |
| `/sdd approve` | Advance to the next phase |
| `/sdd spec` | Show current session's spec |
| `/sdd plan` | Show implementation plan |
| `/sdd tasks` | Show task list with progress bar |
| `/sdd next` | Show the next executable task and blockers |
| `/sdd done <N>` | Mark task done by number or fuzzy title match |
| `/sdd done all` | Accept every task that is in review |
| `/sdd undo` | Undo last task completion |
| `/sdd skip <N>` | Move a task back to pending |
| `/sdd return <N> :: <note>` | Send a reviewed task back with a note |
| `/sdd fail <N>` | Mark a task as failed |
| `/sdd review <N>` | Send a task to review |
| `/sdd edit <N> <text>` | Edit task title or description |
| `/sdd graph` | Visualize task dependency graph |
| `/sdd critical` | Analyze critical path and bottlenecks |
| `/sdd status` | Full session status with phase, spec preview, and task breakdown |
| `/sdd cancel` | Cancel and delete session |
| `/sdd list` | List saved specs |
| `/sdd show <id>` | Show saved spec details |
| `/sdd templates` | List available templates |
| `/sdd from <template-id>` | Create draft from template |
| `/sdd version <id>` | Show version history |
| `/sdd parallel [slots]` | Start the parallel SDD fan-out when wired by the host |
| `/sdd stop` | Stop the current parallel SDD fan-out |
| `/sdd retry-failed` (alias `retry-all`) | Requeue every failed task in the active parallel run to pending |
| `/sdd split <id> <A ; B>` | Split a task in the active run into `;`-separated sub-tasks (each `Title :: description`, description optional). Refused while the task is running |

## Parallel run robustness

A `/sdd parallel` run is guarded so it never silently gets stuck, explodes, or
goes bad:

- **Completion gate.** Two checks decide whether a task completes, the same in
  the CLI and the WebUI:
  1. *Command.* `metadata.verificationCommand` must exit 0 in the task's folder
     (180 s limit). Set one per task in the WebUI board, or mark an acceptance
     criterion as a command: `$ <cmd>`, or a `run:`/`verify:`/`cmd:` prefix. The
     model writes the criteria, so such a command runs with the permissions of
     the worker: your deny rules, the destructive-command guard, hooks and the
     sandbox apply. If it is refused, or is not a command that exists, it does
     not run and does not count as a check.
     `WRONGSTACK_SDD_VERIFY_FROM_ACCEPTANCE=0` turns these commands off.
  2. *Acceptance judge.* A separate model turn compares the criteria with the
     files the task really changed (read from git, size-limited, secrets masked)
     and with the worker's report. It is told when nothing changed and when
     something was left out. If it gives no clear answer, or cannot be reached,
     the work is merged and the task waits in review, also when a command passed:
     the model writes the command, so it does not cover the criteria.

  In an npm, yarn or bun workspace a verification command sees the packages of
  the task: for the time of the check its worktree gets links to what the
  project has installed. A command that may install packages (`npm ci`, `make`,
  `npx`) runs without them. Its pass then proves nothing and the task waits in
  review, as it does when a package is not installed or not built.

  A task in review does not hold back the ones after it, but the plan is not
  finished until you decide. A run in which only such tasks are left ends as
  `review`. Sending a task back keeps the code that is already merged; the next
  attempt corrects it. Start the run again to have it done. Rollback removes the
  merged code of the whole run. Only a person can accept: there is no agent tool.

  A task that alone covers a requirement gets that requirement's criteria.
- **Mergeable worktrees.** A completed task is only marked done after a clean
  squash-merge of its worktree. An unresolved conflict retries on a fresh base,
  then fails — never a silent "completed". An opt-in resolver is available via
  `WRONGSTACK_SDD_CONFLICT_RESOLVER=prefer-incoming|prefer-base|llm` (default off
  → the conservative retry-then-fail path); `llm` does a semantic merge on an
  isolated turn. Any resolver is safety-netted: the WorktreeManager rejects a
  rewrite that leaves markers, and a resolved merge is re-verified against the
  integrated base and reverted on regression (when a `verificationCommand` is set).
- **Failure supervisor.** When a task exhausts its retries, a `BrainArbiter`
  decides retry / reassign (rotate the worker model through the fallback chain) /
  split (LLM decomposition) / fail. The CLI keeps the conservative bounded-retry
  default; the standalone WebUI lets the LLM layer pick (its brain can't block on
  a human prompt).
- **Live board events.** `verification failed`, `merge conflict`, `split into N`,
  and supervisor decisions stream to the WebUI activity feed and the TUI overlay.

## Goal and Eternal Mode

`/sdd` pairs with `/goal` for autonomous execution:

| Command | Effect |
|---|---|
| `/goal set <text>` | Set an autonomous mission |
| `/goal pause` | Pause at end of current iteration |
| `/goal resume` | Resume a paused goal |
| `/goal journal [N]` | Show recent journal entries |
| `/goal clear` | Clear goal and stop eternal mode |
| `/autonomy eternal` | Run the goal loop indefinitely |
| `/autonomy stop` | Stop eternal mode |

**Eternal stage flow:** `decide -> execute -> reflect -> sleep | paused | stopped`

The stage is shown in real time during `/autonomy eternal` mode. Use `/goal pause` to gracefully stop after the current iteration.

## Storage

```text
<projectRoot>/.wrongstack/
  sdd-session.json
  specs/
  task-graphs/
```

## Code reference

- `packages/cli/src/slash-commands/sdd.ts`
- `packages/cli/src/slash-commands/sdd/`
- `packages/sdd/src/`
- `packages/sdd/tests/spec-store.test.ts`
- `packages/sdd/tests/task-graph-store.test.ts`
