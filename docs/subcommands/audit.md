# `wstack audit` - Tool Audit Log

Inspects a session's tamper-evident tool audit log. Entries are chained with
SHA-256 hashes; `wstack audit` loads the log and verifies whether the chain is
intact.

## Usage

| Command | Effect |
|---|---|
| `wstack audit <sessionId>` | Show entries and verify the hash chain |
| `wstack audit --list` | List sessions that have audit logs |
| `wstack audit -l` | Alias for `--list` |

Audit sidecars live next to project session files under
`~/.wrongstack/projects/<hash>/sessions` and use the `.audit.jsonl` suffix.

## What verification does and does not prove

- An edited, inserted, deleted or reordered entry in the middle of the log breaks the chain and
  is reported with the entry index.
- A damaged or cut-off final line is reported as an incomplete tail. It can be an interrupted
  write or a deliberate cut; the verifier cannot tell which.
- A log that cannot be read is reported as a failure, never as intact.
- **Not detected by the chain:** removing whole entries from the end of the log (the shorter
  chain is still a valid chain), or rewriting the whole file consistently. Both need a head hash
  kept somewhere the log's writer cannot reach, which is not implemented.
- **Coverage against Chronicle:** `wstack audit <sessionId>` also asks Chronicle, which records the
  same tool calls in its own hash-chained journal, for the session's calls since the first entry,
  and lists those the log lacks: after the last entry (a cut tail, or recording turned off) or
  between entries (recording off for a while, or removed entries). This is informational and does
  not change the exit code: a gap is not proof of tampering, Chronicle is on the same disk under
  the same user, and calls older than its retention or made with it unavailable are not checked.

## Turning recording on

Tool calls are recorded only when `session.toolAudit` is `true` in your config (default off):

```jsonc
{ "session": { "toolAudit": true } }
```

Two hosts record, on the bus every one of their conversations emits on: the CLI at boot (the TUI
and headless prompt runs) and the standalone WebUI server, which is the desktop app engine and
`wstack up`. Each appends one entry per tool call that carries a session id, into the sessions
directory of that session's project (WebUI tabs can sit in different projects), and the WebUI
server writes what is still queued on a graceful stop. Not verified: extra conversations of `wstack --webui`, and
`wstack acp`. An entry holds the
tool name, call id, input and the output preview from the `tool.executed` event, after secret
scrubbing; the full output stays in the session transcript. Nothing is recorded when no secret
scrubber is bound, and a failed write is logged without affecting the tool call. Writes are
queued, so a process killed right after a tool call can lose that last entry.

The CLI checks `session.toolAudit` on each `tool.executed` event. Turning it on mid-session
records subsequent calls without backfilling earlier ones. Turning it off stops recording new
calls but leaves the existing sidecar intact. A valid hash chain does not prove that the log
covers every call in the session.

Only your own config sets it: a repo-committed `.wrongstack/config.json` cannot turn it on or off
(see the in-project policy in [configuration](../configuration.md)).

## Code Reference

- `packages/cli/src/subcommands/handlers/audit.ts`
- `packages/core/src/storage/tool-audit-log.ts`
- `packages/core/src/utils/wstack-paths.ts`
