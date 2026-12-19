# `wstack chronicle` — Recorded events and metrics

Query the current project's cross-session event/provenance ledger. Event
queries and derived metrics are different views; neither proves the outcome
of activity that was never recorded.

```bash
wstack chronicle status
wstack chronicle query eventType=tool.executed limit=20 order=desc
wstack chronicle query path=src/app.ts line=42
wstack chronicle query providerId=openai outcome=failure
wstack chronicle facet modelId
wstack chronicle metrics providers
wstack chronicle metrics files path=src/app.ts
```

## Inspect one session offline

Run `wstack chronicle evidence 2026-12-18/sess_01JX2S9V7T5M6N7P8Q9R0STXVW` from the project root, substituting the exact session ID. Use the date shard when present; no paths, prefixes, extra options or cross-project search. Legacy flat IDs must start with an ASCII letter or digit and use only ASCII letters, digits, underscores and hyphens. Unlike general session storage, the diagnostic excludes dotted sidecar names, spaces, device names, other directory layouts and IDs longer than 255 characters. Global flags are rejected before startup. The command returns JSON on stdout (exit 0, including incomplete reports), usage for invalid input (2), or a generic failure (1).

Each source has `availability` (`available`, `unavailable`, `unsupported`), `version` (observed format or null), `linkage` (`linked`, `unlinked`) and a fixed `reason`. Linked means an exact session reference, not proof of authorship. Never interpret unavailable as zero. No prompt, file path, raw exception or account data is returned.

| Source | Evidence and lifetime |
|---|---|
| `session`, `provider` | Session writer's retained JSONL or gzip events: matching start/resume ID and presence of an LLM response. |
| `journal` | Chronicle event rows with the exact ID in a retained journal snapshot (schema 3). |
| `tasks`, `files`, `daily` | Chronicle projections (schema 6) can lag ingestion. Task and file rows can match an ID. Daily aggregates cannot. |
| `repository` | Local Git marker only, not a remote identity. |
| `automation` | Unavailable (`no-project-scoped-state`): the machine-wide jobs file is never inspected. |
| `publication`, `ci` | Unavailable without an authoritative run link. No artifact or remote lookup is attempted. |

The reader bypasses daemon startup and does not backfill, migrate or refresh state. It examines bounded copies (32 MiB for text and decompressed transcripts, 128 MiB per database). SQLite queries require Bun and a stable snapshot without WAL, SHM or journal sidecars. Retry after normal writer shutdown; do not remove sidecars. See the [source inventory](../engineering-delivery/M0-DISCOVERY.md) and [CLI fixture tests](../../packages/cli/tests/chronicle-evidence.test.ts).

## Commands

| Action | Output |
|---|---|
| `query [field=value ...]` | Recorded event query; default action |
| `status` | Owner/mode, pipeline, storage, journal and watcher health |
| `facet <field> [filters]` | Distinct/grouped event fields |
| `metrics [providers\|tasks\|files\|summary] [filters]` | Derived aggregates; default summary |
| `prune [--days N] [--dry-run]` | Retention purge or preview; default 30 days |
| `compact` | Offline SQLite compaction; the daemon must be stopped first |

Filters include time range (`from`, `to`), project/session/agent/task,
provider/model, trace/request/attempt/tool-call/resource identity, path, line,
text, cursor and limit. `eventType` and `outcome` accept comma-separated values.
`tag.<name>` matches tags; `attr.<name>` parses its value as JSON when possible.
Unknown filter keys are ignored, so use the documented keys deliberately.
Facet fields are restricted by the handler's allowlist.

Preview retention before applying it:

```bash
wstack chronicle prune --days 7 --dry-run
```

Retention requires a positive integer. Purge reports per-entry errors and
returns exit 1 when any occur. A daemon or query failure also produces an error;
compaction directly owns its offline maintenance boundary. Metrics may ingest
new journal data into the derived database before returning.

Source: [`chronicle.ts`](../../packages/cli/src/subcommands/handlers/chronicle.ts).
See [Chronicle ownership](../chronicle-architecture.md) and
[session event recording](../session-logging-events.md).
