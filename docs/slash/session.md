# /save · /export · /fork · /sessions · /tree · /panel · /image · /exit — Session & Surface Commands

## /save

Forces the session writer's in-memory buffer to disk. WrongStack auto-saves continuously (events are buffered for at most ~500 ms) and finalizes on exit — this is useful mid-session for an explicit durability point without quitting.

```typescript
await ctx.session.flush();
```

**Note:** `/save` deliberately does **not** write a `session_end` event. The session is still running — a mid-stream end marker would corrupt outcome/`endedAt` derivation and make crash recovery treat a later crash as a clean exit. `session_end` is written exactly once, by the exit path (or by a resume that finalizes the writer being left).

## /export

Flushes the active session and exports it to a self-contained offline HTML report (default: `session-<shortId>.html`), Markdown, JSON, or plain text file with owner-only permissions (`0o600` + `restrictFilePermissions`):

```text
/export
/export report.html
/export notes.md --no-tools
/export --format json --out dump.json --no-diagnostics
```

The output format is inferred from the file extension (`.html`/`.htm`, `.md`, `.json`, `.txt`) when `--format` is omitted.

## /fork (alias: `/clone`)

Flushes the active session and creates a non-destructive child branch via `SessionStore.fork()`, optionally naming the new branch or anchoring at an earlier checkpoint prompt:

```text
/fork
/fork experiment-auth
/fork --at 2 --before retry-step-2
```

Prints the new branch id, its short SHA-256 checkpoint hash, and the `wstack resume <id>` command.

## /sessions (aliases: `/resume`, `/load`)

Lists the 10 most recent sessions from `DefaultSessionStore`. Shows id (with the user-supplied name in parentheses if set), startedAt, tokenTotal, and the auto-derived title. To resume a specific session:

```bash
wstack resume <session-id>
```

**Note:** The command was renamed from `/resume` to `/sessions` to match its behavior (it lists sessions, it doesn't actually resume them). The old aliases `/resume` and `/load` still work for backward compatibility.

**TUI note:** Inside the TUI, `/sessions` — together with its `/resume` and `/load` aliases — is overridden by the TUI's official ResumePicker plugin: instead of printing the text list, it opens the interactive session picker (fed by the same `DefaultSessionStore`, up to the 500 most-recent entries). The text subcommands below (`rename`, `delete`, `kill`, `archive`, `recover`, `status`) are REPL/headless-only while the TUI is mounted; the live-sessions view stays on the F10 panel. The override is ownership-safe — exiting the TUI restores the text command.

### /sessions rename \<id\> [name...]

Sets a user-supplied name on a session. The name is persisted in the session's `.summary.json` sidecar and the `_index.jsonl` cache, so it survives restarts and is visible everywhere sessions are listed (the CLI, the TUI, and the WebUI sidebar). When present, the name takes precedence over the auto-derived `title`; the `title` is still derived from the first user message and kept in sync as the conversation evolves.

```bash
/sessions rename 2026-07-04/sess_01JX...   DB refactor
```

Omit the name (or pass only whitespace) to clear it — the auto-derived title takes over again:

```bash
/sessions rename 2026-07-04/sess_01JX...
```

The name is independent from the `title`: you can name a session "DB refactor" while its title still reads "fix migration seed data". Renaming a session that has no `.jsonl` on disk throws `Session not found: <id>`. Rename is **not** subject to the in-use guard (it only changes a label, never causes data loss), so you can rename even the active session.

### /sessions delete \<id\> [--force|-y]

Deletes any saved session — not just empty ones. Removes the `.jsonl` transcript, the `.summary.json`/`.plan.json`/`.tasks.json`/`.todos.json` sidecars, and the per-session directory (`fleet.json`, `shared/`, `subagents/`), then writes an index tombstone so the session disappears from listings. This is irreversible.

```bash
/sessions delete 2026-07-04/sess_01JX...
/sessions delete 2026-07-04/sess_01JX... --force   # skip confirmation
```

**In-use guard.** A session that is currently being used by any live process in this project cannot be deleted. Ownership follows two rules:

1. **`SessionRegistry`** records each live TUI/WebUI/CLI session independently.
2. An explicit resume atomically claims the selected session id and is rejected when another live PID already owns it.

There is no project-wide `active.json` lock. Multiple surfaces in one project start separate fresh sessions by default. A session is loaded only through an explicit resume action. Without `--force`/`-y`, a delete confirmation prompt is shown (skipped automatically in non-TTY/scripted contexts).

The device-wide registry lives at `~/.wrongstack/session-registry.json`. Each entry includes the session id, owner PID and start generation, client type, project/working-directory identity, heartbeat status, and live agents, so TUI, WebUI, and HQ consumers share the same ownership view. A missing heartbeat does not release a session while its PID is still alive: the entry becomes `lost` and remains protected until that process exits. Dead-PID entries are pruned automatically.

## /tree

Manages non-destructive, intra-session conversation branches backed by content-addressable workspace checkpoints (`checkpointCas`). Inside the TUI, running `/tree` with no subcommand opens the interactive `<SessionTreeOverlay>` modal (`↑/↓` navigate, `Enter` switch + restore workspace, `k` switch keeping working copy, `f` fold summary into parent, `x` archive, `Esc` close).

```bash
/tree                                                    # TUI modal or ASCII DAG list
/tree list                                               # Render the full ASCII branch DAG
/tree branch <name> [--at <N>] [--no-switch] [--from <b>] [--label "<text>"]
/tree switch <target> [--keep-files]                     # Switch branch & restore CAS files
/tree fold [source] [--into <target>] [--focus "<text>"] [--archive]
/tree rename <target> <new-name>
/tree archive <target>                                   # Release exclusive CAS refs for GC
```

`fold` synthesizes an empirical summary of an exploratory branch, runs `beforeCompact` extension hooks, scrubs any detected secrets via `DefaultSecretScrubber`, switches to the target branch, and injects a single bounded handoff message into the active context. Sessions with multiple non-archived branches display a `⎇ N branches (<active>)` badge in `/resume`.

## /panel

Inspects and interacts with host-neutral declarative UI panels contributed by plugins via `api.ui.registerPanel(...)`. Inside the TUI, `/panel` or `/panel open [id]` launches `<PluginPanelOverlay>` (`←/→` or `Tab` switch panels, single-key action shortcuts, `r` refresh, `Esc` close); in REPL/headless surfaces it renders deterministic plain-text output.

```bash
/panel                               # Open TUI overlay (if panels exist) or list panels
/panel list                          # List registered plugin panels and status chips
/panel show <id>                     # Render a specific panel to text
/panel action <id> <actionId>        # Invoke a scoped panel action
```

## /image

Inspects a project-contained local PNG, JPEG, GIF, or WebP artifact. Inside the TUI, `/image <path>` opens `<ImagePreviewModal>` using native Kitty APC or iTerm2 `OSC 1337` graphics when supported by the terminal (with automatic 24-bit Unicode half-block `▀` fallback and Kitty slot cleanup on close). Passing `--info` prints header dimensions and byte size without opening the modal.

```bash
/image artifacts/diagram.png
/image artifacts/diagram.png --info
```

## /exit (aliases: `/quit`, `/q`)

Exits the REPL. Before exiting, calls `opts.onBeforeExit()` — if that returns `{ abort: true, message }`, warns but still exits. Otherwise calls `opts.onExit()` and returns `{ exit: true }`.

## Session logging configuration

Persistent session logging behaviour is controlled via the top-level `session` key in your config:

```jsonc
{
  "session": {
    "auditLevel": "standard",           // minimal | standard | full
    "sampling": {
      "toolProgress": {
        "sampleRate": 8
      }
    }
  }
}
```

See [Configuration Reference](../configuration.md#session--session-logging--audit-trail) for details.

## Code reference

- `packages/cli/src/slash-commands/session.ts`
- `packages/core/src/storage/session-store.ts` — `rename`, `delete` (with the in-use guard), `SessionStoreOptions.isSessionInUse`
- `packages/cli/src/repl.ts` — handles the `exit: true` return value
