# `/goal` — Autonomous Phase-Based Workflow

## What it does

Use **`/goal start`** for a deliverable with a finish line. Use **`/goal set`**
for the one ongoing project mission that eternal or parallel autonomy follows.
Setting a mission does not start a phase run, and clearing it does not delete
saved runs.

## Usage

```text
/goal start Build a CSV import wizard with validation
/goals
/goal status <id>
```

Copy the full ID from [`/goals`](goals.md) in place of `<id>`. Inspect the
owner, branch, blockers and final check separately from the task count.

| CLI / TUI command | Effect |
|---|---|
| `/goal` | Show the current phase run, or the project mission when no run is attached. |
| `/goal start <goal>` | Plan and start an executable run. |
| `/goal pause`, `/goal resume` | Control the attached run. With no attached run, these control the mission instead. |
| `/goal stop` | Cancel active execution and retain progress. |
| `/goal save` | Save the current graph. |
| `/goal list` | List saved runs and timestamps. |
| `/goal review [id]` | Show the commits, files and final check of a finished run. |
| `/goal merge [id]` | Squash a finished run into its base branch, after your consent. |
| `/goal pr [id]` | Publish a finished run as a GitHub pull request, after your consent. |
| `/goal load [--resume] [id or title]` | Display a saved run, or resume it when requested. |
| `/goal set <mission>` or `/goal <mission text>` | Set the persistent mission. |
| `/goal refine` | Refine the mission without resetting the journal. |
| `/goal mission pause`, `/goal mission resume` | Target the mission explicitly, even with an attached run. |
| `/goal journal [N]` | Read mission activity. |
| `/goal clear` | Clear the persistent mission. |

## Architecture

1. `GoalPlanner` breaks an objective into dependency-ordered phases and tasks.
   `PhaseGraphBuilder` creates the executable graph.
2. `GoalExecution` applies common lifecycle and budget checks. `PhaseOrchestrator`
   schedules ready work; the host supplies workers and applies normal tool permissions.
   Independent phases can overlap when isolation permits. Budgeted runs are sequential.
3. When enabled, verification runs in the relevant checkout. A failed phase check
   can trigger bounded repair and another check. Phase worktrees integrate into
   the Goal branch, not directly into the project's main branch.
4. The final check evaluates the combined result and also runs the project's
   tests. A skipped check is not a pass, even with all tasks complete. Review the
   retained branch with `/goal review`, then use `/goal merge`.

## What is checked

| Project | Each phase | Final check adds |
|---|---|---|
| `package.json` | `typecheck` and `lint` scripts | `test` script |
| `Cargo.toml` | `cargo check` | `cargo test` |
| `go.mod` | `go vet ./...` | `go test ./...` |
| `pyproject.toml` | `ruff check` | `pytest` |
| `Package.swift` | `swift build` | `swift test` |
| `pubspec.yaml` | `dart analyze` | `dart test`, or `flutter test` |
| `mix.exs` | `mix compile` | `mix test` |

- **Failing tests fail the Goal**, also when they failed before it started. The
  error names the command and the lines that say what went wrong. The work stays
  on the Goal branch.
- **Separate checkout:** the final check of an isolated run uses a temporary copy
  of the combined result. Files that your tests write do not reach the Goal branch.
- **Repair:** when the final check fails, an agent gets up to two turns to fix it
  in that checkout. A repair is merged into the Goal branch only after the
  same check passes, and failing tests must then pass, not disappear. A repair
  counts against the Goal's budget. The agent is
  told to change nothing when the failure is older than the Goal; its answer is
  shown. Otherwise the Goal fails and its branch stays as it was. The attempt is
  kept on a branch that the error names.
- **No tests:** a project without tests, or with npm's "no test specified"
  placeholder, keeps the result of its other checks. `/goals` and the WebUI say
  that no tests ran.
- **Tests that give no result** do not block the run, and the check reads
  `not_run` with the reason. This happens when they need more than 10 minutes,
  the tool or the dependencies are missing, or `tools.exec.deny` refuses the tool.
- **Workspaces:** in an npm, yarn or bun workspace the Goal checkout gets a temporary
  `node_modules` made of links while a check runs: your workspace packages lead to
  the Goal checkout, everything else to what your project has installed. Nothing is
  downloaded. If a check fails and a dependency is not installed or a package is not
  built in the checkout, the tests read `not_run` and the note names it; point
  `WRONGSTACK_GOAL_TEST_CMD` at a script that installs or builds first. In a pnpm
  workspace the tests read `not_run` unless pnpm installs in the checkout.
- Stopping the Goal also stops a check that is running.

| Environment variable | Effect |
|---|---|
| `WRONGSTACK_GOAL_TEST_CMD` | One command that replaces only the tests of the final check, for example `pnpm test:quick` in a large repository. The phase checks stay. See [allowed commands](../configuration-environment.md). |
| `WRONGSTACK_GOAL_TEST_TIMEOUT_MS` | Time limit for the tests or your own command. Default `600000`. |
| `WRONGSTACK_GOAL_VERIFY_CMD` | One command that replaces all checks above, for phases and at the end. It fails a phase when it exceeds the time limit. Works in the terminal and the WebUI. See [allowed commands](../configuration-environment.md). |
| `WRONGSTACK_GOAL_VERIFY=0` | Turns the checks off for new runs. |

## State ownership

Both stores live under `~/.wrongstack/projects/<slug>/`. `goal.json` holds the
mission, deliverables and journal. `autophase/*.json` holds executable runs;
the directory retains the original AutoPhase name for compatibility.

New isolated Git runs each own a checkout, branch and execution lease. Different
terminals can run different isolated Goals. A second host can observe a live
Goal but cannot take control. Legacy and shared-checkout runs use project-wide
exclusivity. WebUI **My Goals** and the Desktop project view use the server's
Goal catalog. In Desktop, specify an ID if several runs match a control command.

## Subcommands

### `start <goal>`

Describe a concrete result and how to check it. For example, `/goal start Add
CSV import and test invalid headers` creates a run, not a mission. A Kanban
launch can instead supply planned work through the authorized board action.

### `pause`

Active tasks can finish, but no new task starts. A live pause counts toward
the run's elapsed-time budget.

### `resume`

Resume an attached paused run. For a stopped run use **Resume** on its board
or `/goal load <id> --resume`. Task attempts, elapsed time, worker tokens and
estimated cost carry over. See [budget stops and recovery](../goal-pause-resume-stage-reporting.md).

### `stop`

Stop cancels active work. It does not undo commits or clear the mission.

### `save`

Save the attached graph. If the revision changed, reload and inspect the newer
record rather than overwriting it.

### `list`

List saved runs. Use `/goals <id>` for the owning session and verification evidence.

### `review [id]` and `merge [id]`

A finished Goal keeps its work on its own branch. `/goal review` shows what it
changed and what would stop a merge. Without an ID, both commands take the latest
finished Goal that is not merged.

`/goal merge` shows the same and asks you to confirm with a key. Only your keyboard
can answer: a command that the agent suggests cannot merge, and without an
interactive terminal nothing is merged. `/worktree merge` and the Worktrees panel
refuse a Goal branch.

In the WebUI and Desktop, open the finished Goal and select **Review changes**. The
**Merge** button there is your consent. A typed `/goal merge` only opens the Goal page.
The agent's own browser and fetch cannot open these pages. A browser or HTTP tool that
you add through MCP is not covered by that.

The Goal and its base branch are combined in a separate checkout, and the final
check runs on that result. Your project folder changes only after the check passes,
as one commit. It stays as it was when the check fails, the changes conflict or a
branch moved in the meantime. When no test result is possible, you are told why
and asked again whether to merge unchecked.

The base branch must be checked out in the project folder, without uncommitted
changes. A merged Goal cannot be resumed; start a new one. To undo it, revert its
commit. The Goal checkout stays until `/worktree clean`.

### `pr [id]`

`/goal pr` publishes the branch of a finished Goal. It needs the GitHub CLI (`gh`),
signed in with `gh auth login`. You first see the remote, the commit, the title and the
whole text; nothing is sent until you confirm with a key. Then exactly that commit is
pushed, without force, and the pull request is opened.

It is refused when the Goal builds on commits of the base branch that the remote does not
have, because the pull request would publish them too. It is also refused when the remote
branch has commits of someone else.

After review comments, add the work to the Goal and resume it. Then `/goal pr` pushes the new
commits to the same pull request. The pull request does not stop a local `/goal merge`.

Only `gh` gets `GH_TOKEN` or `GITHUB_TOKEN` from your environment, and only when it is
installed outside the project folder.

### `load [--resume] [title]`

The CLI tries an exact ID before a partial title match. Without a query it uses
the first catalog entry. Use the full ID to avoid ambiguity. `--resume` can go
before or after the ID. Without it, loading only displays the saved plan.

Resume rechecks the saved revision, checkout and branch after claiming the run.
Review unmerged work if its original worktree cannot be recovered. Requeue failed
tasks before resuming. If only final verification was interrupted, completed
work need not run again.

## Related

- [Project Goal architecture and ownership](../architecture/project-goals.md)
- [Worktree integration and cleanup](worktree.md)
- [WebUI views](../webui.md)
