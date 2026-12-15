# Goal pause, resume and progress

First identify what you want to continue. [`/goals`](slash/goals.md) lists
executable runs. `/goal journal` shows the separate project mission used by
eternal and parallel autonomy. Its iteration stages are not task counts.

## Continue an executable run

| Situation | What to do |
|---|---|
| You want the current task to finish | Use `/goal pause` in the owning terminal. No new task starts. Use `/goal resume` while that run is still attached. |
| You need to interrupt work | Use `/goal stop`. It cancels active work and preserves the graph. Late verification results cannot finish the stopped run. |
| You reopened the project | Inspect `/goal status <id>`, then use `/goal load <id> --resume` in the CLI or **Resume** on the saved board. Use the full ID from `/goals`. |
| Another terminal owns the run | Inspect it here, but use the owning terminal for controls. Switching boards does not transfer control. |
| The saved revision or workspace changed | Reload the latest run. Check its branch and checkout before retrying. Do not substitute the project checkout for a missing worktree. |
| All tasks finished but verification stopped | Review any unmerged phases first. If only the final check remains, resume can run it without replaying completed tasks. A skipped check is not a pass. |

## Continue after a budget stop

Limits apply to one run across resumes, including a change of host. Budgeted
runs execute one task at a time. Before each attempt the runner checks:

- `maxTasks`: attempts started, including retries.
- `maxMinutes`: orchestration time, including a live pause but excluding time stopped.
- `maxTokens`: reported task response usage, including input, output and cache reads and writes.
- `maxCostUsd`: estimated task response cost. Without pricing the host cannot start a cost-limited task. An unpriced response prevents the next attempt under a cost limit.

Token and cost totals exclude planning and assessment. A running task can cross
a limit; these checks do not interrupt it or guarantee a final invoice amount.
If the next attempt would be refused, the run stops with its progress saved.

For example, after 50 attempts, replacing a 50-task limit with 80 allows at
most 30 more attempts. Supply the complete set of limits you want to retain
when resuming a stopped run in a client with budget controls. Replacing limits
does not reset usage.

## Continue work or undo changes?

Resume continues the graph. Retry requeues eligible work and invalidates obsolete
completion evidence. Neither restores files. For an isolated Git run, review the
retained Goal branch before integrating it into the project. **Revert** checks
the recorded baseline and targets only recorded Goal integration commits, even
after restart. If attribution is missing or history has changed, inspect the
branch manually rather than assuming every later commit belongs to the Goal.

See [Goal controls](slash/goal.md), [ownership and recovery](architecture/project-goals.md)
and the [historical mission-only design](archive/designs/goal-pause-resume-2026-05-24.md).
