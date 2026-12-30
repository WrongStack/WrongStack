# `/rewind` — Checkpoint timeline (TUI)

| Command | Effect |
|---|---|
| `/rewind` | Open the checkpoint timeline overlay. |
| `/rewind <index>` | Rewind directly to the non-negative checkpoint index. |
| `/rewind redo` | Undo the latest available history rewind before sending another prompt. Conversation-only redo leaves files untouched. A files-only restore creates no redo entry. |

In the timeline, select a checkpoint with ↑/↓ and press **Enter** or **p** for a read-only preview. Counts cover the selected and later listed checkpoints; file snapshots can include repeated paths. Preview does not stop a running turn.

- **w** — restore workspace files only. The conversation and draft stay intact.
- **c** — restore the conversation only. Files stay as they are.
- **b** — restore both. If a file fails to restore, history is not truncated; some files may already have changed.

Press **Enter** to apply the selected mode, **p** to clear the choice, or **Esc** to return to the timeline. From the timeline **Esc** closes it and **f** forks when supported. Restoring conversation history takes back the selected prompt and later turns, preserving a draft in preference to the returned prompt. With a single-mode restore, inspect the workspace before continuing because files and conversation may disagree.

`/rewind <index>` restores both directly without preview. The index must be a non-negative decimal integer with no trailing arguments. For example, `/rewind 2 preview` is rejected; use `/rewind`, select checkpoint 2, and press **p** instead. If the session has no checkpoints, bare `/rewind` reports that instead of opening the overlay.

This slash command is mounted by the TUI. The standalone shell command `wstack rewind` is a separate surface documented under [`docs/subcommands/rewind.md`](../subcommands/rewind.md).

## Code reference

- `packages/tui/src/app.tsx` — mounted slash command
- `packages/tui/src/components/checkpoint-timeline.tsx` — interactive timeline
