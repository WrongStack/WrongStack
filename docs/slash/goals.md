# `/goals` — Project goal catalog

`/goals` reads every executable goal in the current project's phase store.
It does not create, start, stop or retry a run.

```text
/goals
/goals <goal-id>
```

An id prefix is accepted only when it selects exactly one goal. Ambiguous
prefixes ask for a full id; unmatched ids report not found. An empty catalog
suggests `/goal start <goal>`.

Each row includes title/id, run status, completed/total tasks and phases,
session/owner, reachability, verification, branch when available and blockers.
No-task progress is `—`; task progress is distinct from final verification.

A finished run that waits on its branch names the command to merge it, and a
merged one its commit. See [`/goal merge`](goal.md).

Use `/goal status <id>` for related inspection and the owning terminal for
mutations. WebUI **My Goals** projects the same catalog; observing another
terminal's live run does not transfer control or ownership.

For example, if two runs share a title, copy the full ID from `/goals` and
inspect `/goals <goal-id>` before using `/goal load <goal-id> --resume` in the
CLI. A row with all tasks done can still have an outstanding final check.

The catalog reuses unchanged saved graphs but checks ownership again. A row
is a snapshot, not a reservation. If a revision conflict occurs, reload and
inspect the latest run before retrying. Do not edit the saved JSON to take over.

Source: [`goals.ts`](../../packages/cli/src/slash-commands/goals.ts).
See [goal controls](goal.md) and
[project goal ownership](../architecture/project-goals.md).
