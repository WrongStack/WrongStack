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
- **Not detected:** removing whole entries from the end of the log (the shorter chain is still a
  valid chain), or rewriting the whole file consistently. Both need a head hash kept somewhere
  the log's writer cannot reach, which is not implemented.

`ToolAuditLog.record()` has no caller in the product today, so `wstack audit` finds sidecars only
where another tool wrote them. Tool calls are not recorded to it automatically.

## Code Reference

- `packages/cli/src/subcommands/handlers/audit.ts`
- `packages/core/src/storage/tool-audit-log.ts`
- `packages/core/src/utils/wstack-paths.ts`
