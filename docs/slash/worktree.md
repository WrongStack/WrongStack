# /worktree — Git worktree isolation for Goal

Aliases: `/wt`

## What it does

Goal can run each **phase** in its own git **worktree + branch** so that
`parallelizable` phases execute concurrently in isolated checkouts instead of
fighting over one shared working tree. When a phase completes, its branch is
**squash-merged** back into the base branch — sequentially and in dependency
order. Conflicts mark that worktree `needs-review` and the run continues.

`/worktree` lets you inspect and manage those worktrees.

Worktrees live under `<projectRoot>/.wrongstack/worktrees/<slug>/` (gitignored)
on branches named `wstack/ap/<slug>`. Clean merges auto-remove the worktree;
conflicted/failed ones are kept for inspection.

## Usage

```
/worktree [list | merge <branch> [base] | prune | clean]
```

| Subcommand        | Action |
|-------------------|--------|
| *(none)*          | Open the worktree panel in the TUI (same as F4); elsewhere, same as `list`. |
| `list`            | Show current worktrees (`git worktree list`). |
| `merge <branch> [base]` | Squash-merge into the recorded destination. For a legacy branch without a recorded destination, supply the base explicitly. |
| `prune`           | Remove stale worktree administrative entries. |
| `clean`           | Remove clean managed checkouts and branches only when integration can be verified. |

Run the merge **from the destination checkout**, already on the intended branch.
WrongStack refuses to switch branches for you, override a recorded base, or
merge a source with uncommitted changes (including untracked files). Commit
or stash tracked edits in the destination first. `--yes` skips confirmation,
not these checks. Example: `/worktree merge wstack/ap/legacy-123abc main`.

In the WebUI Worktrees panel or timeline, choose **Merge to base**, enter or
correct the destination branch, then confirm the source and destination. The
suggestion is editable, not authoritative. For older worktrees without a
recorded base, use the name of the intended, already checked-out branch.

New managed branches store their base in local Git branch configuration.
Cleanup checks ancestry, or for squash merges verifies the recorded source
revision and that the resulting commit is still reachable on the base.
New work after a squash is retained. A kept worktree is not a request to discard it.

## Merge safety

Manual and automated merges prepare a detached checkout first. Conflict resolvers
and configured integration checks run there, before the destination is changed.
WrongStack then acquires a short repository-wide lock shared across linked
checkouts, rechecks both revisions and working trees, and fast-forwards to the
verified commit. A failed check, outstanding conflict, busy lock or stale
candidate leaves the source available for review. Retry after inspecting the
current branches. WrongStack never resets the destination to undo a failed merge.
The lock coordinates WrongStack processes, not external editors or Git clients.

## Isolation toggle

Per-phase isolation is on by default when the project is a git repository.
Disable it with the environment variable:

```
WRONGSTACK_GOAL_WORKTREES=0
```

With isolation off (or outside a git repo), Goal falls back to the legacy
single-tree, one-phase-at-a-time behavior.

## Visual surfaces

- **TUI** — a compact worktree panel sits beside the Goal phase panel
  (branch · owner phase · `+ins/-del` · status). Press **Ctrl+T** for the
  full-screen worktree monitor (Ctrl+T is taken by delete-word).
- **WebUI** — the Goal screen shows a live **swim-lane** band (one lane
  per worktree with flowing diff stats) and a **Graph** toggle that renders the
  worktrees as branches forking off — and folding back into — the base trunk.

## Related

- [`/goal`](./goal.md) — the run that creates these worktrees.
