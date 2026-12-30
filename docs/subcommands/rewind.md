# `wstack rewind` - Rewind a session's file changes

Reverts the file changes a session made, checkpoint by checkpoint. Every user
prompt in a session is a checkpoint; rewinding restores the workspace files to
how they were at that point, and can optionally truncate the session history
to match.

## Usage

| Command | Effect |
|---|---|
| `wstack rewind --list [sessionId]` | List the session's checkpoints (`[index] timestamp prompt-preview (file count)`) |
| `wstack rewind --all [sessionId]` | Rewind to the session start |
| `wstack rewind --last N [sessionId]` | Rewind the last *N* prompts |
| `wstack rewind --to <index> [sessionId]` | Rewind to a specific checkpoint index |
| `... --resume` | After reverting files, also truncate the session's event history at the checkpoint — so resuming the session continues from that point |
| `wstack rewind <sessionId> --preview-history-to N` | Show the checkpoint and history-only consequences without writing anything |
| `wstack rewind <sessionId> --history-to N` | Truncate the original session at checkpoint N without reverting workspace files |

Sessions are project-scoped. File rewind and listing default to the latest session.
For history-only recovery, specify the session explicitly and use the index from `--list`.
Preview first. Neither history action accepts a file rewind selector or `--resume`.

**History truncation is destructive.** Later events and their recovery information
can be lost. Files left on disk may no longer match the conversation; ask the
agent to inspect the workspace before continuing. Preview does not reserve the
session. The writer checks branch boundaries when applying the change.

## What it reverts

Only files the session itself changed (tracked per checkpoint). The command
prints each reverted file, reports "No files to revert" when nothing changed
after the target checkpoint, and lists any per-file errors (exit 1 if any).

`--resume` matters when you want to continue the conversation from the
rewound state: without it the files roll back but the session transcript
still contains the later turns.

## Examples

```
wstack rewind --list
wstack rewind --last 2
wstack rewind --to 5 --resume
wstack rewind --all 01JD2K…
```

## Code Reference

- `packages/cli/src/subcommands/handlers/rewind.ts`
- `packages/core/src/storage/session-rewinder.ts`
