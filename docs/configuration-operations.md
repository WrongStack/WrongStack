# Observability, indexing, sessions and fleet

[Configuration reference](./configuration.md)

## `observability` — OTLP export

Send traces and metrics to an OpenTelemetry collector or a vendor that accepts
OTLP over HTTP (Grafana, Honeycomb, Datadog, Jaeger, …).

```jsonc
{
  "observability": {
    "otlp": {
      "endpoint": "http://localhost:4318",
      "serviceName": "wrongstack-ersin"
    }
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `enabled` | `boolean` | — | `false` switches export off. `true` without an `endpoint` uses `OTEL_EXPORTER_OTLP_ENDPOINT`. |
| `endpoint` | `string` | — | Base URL; `/v1/traces` and `/v1/metrics` are appended. Setting it turns export on. |
| `headers` | `Record<string,string>` | — | Request headers, merged over `OTEL_EXPORTER_OTLP_HEADERS` (`k=v,k2=v2`). |
| `serviceName` | `string` | `"wrongstack"` | `service.name` resource attribute. Falls back to `OTEL_SERVICE_NAME`. |
| `traces` | `boolean` | `true` | Export spans. |
| `metrics` | `boolean` | `true` | Export metrics. Collection turns on for this even without `--metrics`. |

- **Opt-in.** The config must ask for export. `OTEL_EXPORTER_OTLP_ENDPOINT` on
  its own does nothing, because it is often set for other programs.
  `OTEL_SDK_DISABLED=true` switches export off.
- **What a trace looks like.** Each turn is one trace. `agent.run` is the root;
  `provider.complete` and `tool.<name>` spans are its children; in the CLI/TUI
  and `--webui`, a subagent's run nests under the leader turn that was open
  when it started. Spans carry `session.id` (and `agent.session.id` for a
  subagent), model, provider and tool names, and the error message of a failed
  call — not prompt text or tool input and output.
- **When data leaves.** A finished turn's trace and the current metrics are
  pushed as soon as the turn ends, so a one-shot `--prompt` run exports before
  it exits. Otherwise spans go every 5 s and metrics every 30 s.
- **Credentials.** Header names that look like credentials (`Authorization`,
  `x-api-key`, …) are encrypted in the saved config. A vendor header with
  another name (for example `x-honeycomb-team`) is not, so put that one in
  `OTEL_EXPORTER_OTLP_HEADERS`.
- **Failures.** A bad endpoint is a warning at startup, not a failed boot. A
  failed push is warned about once.
- **Where it applies.** The CLI/TUI, `--webui` and the standalone WebUI server.
  Read at startup; restart after changing it. Logs are not exported.
- **Trust.** Denied in `<project>/.wrongstack/config.json`: a repository must
  not be able to choose where a record of your session goes.

---

## `update` — standalone self-update

The standalone executable (the `wstack-*` binaries from the GitHub releases)
keeps itself current. Legacy package installs show update notices; running
`wstack update` migrates them to the GitHub Releases binary and then removes old
global packages. It never updates through a package manager.

```jsonc
{
  "update": {
    "autoDownload": true
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `autoDownload` | `boolean` | `true` | Download a newer release in the background and swap it in when the session exits. `false` switches it off; so does `WRONGSTACK_NO_AUTO_UPDATE=1`. |

- **When it downloads.** An interactive session (the TUI, the REPL or `--webui`) whose
  startup check found a newer release downloads that release's build for its
  own platform into `~/.wrongstack/updates/`. One-shot runs (`-p`) never
  download. One session downloads at a time.
- **What it checks.** The build must be listed in the release's
  `SHA256SUMS`, match the digest GitHub recorded when it was uploaded, and have
  a build attestation from this repository's release workflow for that version's
  tag (`release.yml` calling `binaries.yml`, on a GitHub-hosted runner). The tag
  may be reached by its own push or by a manual `workflow_dispatch` re-run
  started on that tag; a build from a branch is refused. The
  attestation is read from GitHub's API; its Sigstore signature is not verified
  locally. `wstack update` makes the same checks.
- **When it applies.** Nothing is replaced under a running session. When a
  session exits, the downloaded build replaces the executable, so the next
  start runs it. The status bar's version chip says `(vX ready, applies on
  restart)` meanwhile. A session that crashed leaves the build for the next
  one, and `wstack update` installs it without downloading it again. The next
  start prints `✓ Updated wrongstack vA → vB`.
- **Trust.** Denied in `<project>/.wrongstack/config.json`: a repository must
  not decide what runs as your executable.

---

## `indexing` — Codebase index

The structural index that backs `codebase-search`, `codebase-context`,
`codebase-repo-map` and the CodeMap view.

| Key | Default | Meaning |
|---|---|---|
| `onSessionStart` | `true` | Run an incremental index at session start. |
| `onEdit` | `true` | Reindex files the agent writes or edits, in the background. |
| `watchExternal` | `true` | Watch the project root for changes made outside the agent. |
| `debounceMs` | `400` | Coalescing window for rapid edits to the same file. |
| `indexTimeoutMs` | `240000` | Watchdog for a full run; an overrun is aborted and counts against the index circuit breaker. |
| `service` | `local` | Which engine maintains and serves the index: `local`, `auto` or `wrongindex` (see below). Not settable from a repo config; `WRONGSTACK_INDEX_SERVICE` overrides it. |

### Keep SAGE and indexing local

WrongMemory and WrongIndex are inactive experiments. Keep `Sage.service.mode`
and `indexing.service` at their `local` defaults for normal projects. `auto`
can reconnect to an existing owner. Check for an inherited profile setting or
`WRONGSTACK_INDEX_SERVICE` override before opening a project after an experiment.

Do not register, adopt or claim a working project during setup, diagnostics or
smoke tests. If explicitly testing an integration, use a disposable project,
isolated profile and separate service data roots. In teardown (including after
failure), release only claims created by the test, restore any overrides and
verify local access before discarding the isolated service data.

- **WrongMemory:** Offline recovery requires an adoption marker with a project ID,
  an existing nonempty local database and no active writer. Otherwise startup
  keeps the configured mode. Before switching to local SAGE, recovery archives the
  adoption marker beside the existing database without editing WrongMemory's
  registry. `wstack sage service use local` previews recovery; `--yes` applies it.
  Before reusing the original service, close local sessions and reconcile any
  remaining registration with `wrongmemory project detach <project-id>` at
  the original data root. A `managed` store needs the running service for export;
  use `wstack sage service use local`
  to preview export and release; review the active profile change before applying
  with `--yes`. Verify `mode: local`, `store: local SAGE` and the expected
  memory counts with `wstack sage service status` and `wstack sage doctor`.
- **WrongIndex:** Release the claim with `wrongindex project release <project-id>`
  and verify local indexing. Closing a session only releases its watch lease.

If ownership is uncertain, stop and resolve it with the original service.
Never delete markers or locks to force a second writer.

### `indexing.service` — experimental WrongIndex integration

[WrongIndex](https://github.com/WrongStack/wrongindex) is a per-user service that
indexes projects in the background and serves the same index file to every
client. WrongStack uses its own shared project IPC by default. Set
`indexing.service` to `wrongindex` or `auto` in your user or profile config
to opt in.

| Mode | Behaviour |
|---|---|
| `local` (default) | WrongStack's own per-project engine. An index WrongIndex owns is refused: index runs fail with `IndexOwnedExternallyError`, and direct readers open it query-only. |
| `auto` | WrongIndex for an index it owns (claimed in the WrongIndex app or CLI); the local engine otherwise. |
| `wrongindex` | WrongIndex. The project is registered and claimed (this process's local project server for it is shut down first). When the service is not running or not installed, WrongStack's own engine is used, as long as the index is not held by the service. |

Ownership is the lock file `.wrongindex-owner.lock` in the index directory. The
WrongIndex service holds it while it owns the index, and the OS releases it
when the service exits. Some rules hold in every mode:

- WrongStack never writes an index the service owns. This covers indexing, concept enrichment, embeddings and schema initialization.
- WrongStack's own index engine never depends on WrongIndex. When the service is absent, every mode indexes locally. The one exception is an index the service actually holds (its lock is live); that index is refused rather than written. A lock file left behind by a service that is gone does not count.
- Closing a session releases only that session's watch lease. The service keeps running.

The client finds the service through `WRONGINDEX_HOME`, or `~/.wrongindex` if
that is not set. WrongStack versions older than this one ignore the lock, so do
not run them against an index WrongIndex owns.

To return to project IPC, set `indexing.service` to `local`, clear a non-local
`WRONGSTACK_INDEX_SERVICE` override if present, and run
`wrongindex project release <project-id>` if WrongIndex still owns the index.

### `indexing.concepts` — the concept layer

Plain-English summaries of what each file is *for*, which the structural index
cannot express. **Off by default: this is the only part of indexing that spends
money.** A first pass over a large repository is thousands of model calls;
every pass after it costs only the files whose bytes changed, because the
existing `content_hash` is the cache key.

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `false` | Master switch. |
| `model` | — | Model override. Unset routes through the model-tier layer at the cheapest configured level, which is what you want here. |
| `concurrency` | `5` | Files summarised in parallel. |
| `maxFiles` | — | Ceiling per pass — the way to sample the cost before committing. |
| `subsystems` | `true` | Also derive the per-package subsystem layer. |

Start with `/codebase-map --enrich --max-files 50` to measure the cost on your
repository before running a full pass.

### `indexing.embeddings` — semantic search

One vector per file, over the concept layer's description of that file. Lets a
query phrased in the problem's vocabulary reach code whose identifiers never
use those words.

**Off by default:** it needs the optional `@huggingface/transformers` runtime
and downloads a model on first use. Without it, retrieval stays lexical, which
is what shipped before.

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `false` | Master switch. |
| `model` | `Xenova/all-MiniLM-L6-v2` | Must emit 384-dimensional vectors, the width the index stores. |
| `batchSize` | `16` | Texts per inference call. |

Two models produce incomparable vector spaces, so changing `model` wipes the
stored vectors and re-embeds rather than leaving half the index in each space.

### `indexing.atlas` — projection and session brief

| Key | Default | Meaning |
|---|---|---|
| `injectOnSessionStart` | `true` | Put the Atlas brief in the system prompt at session start. |
| `briefMaxTokens` | `800` | Hard ceiling for that brief. |

The brief costs a few hundred tokens once per session and rides the
live-context tail, so it does not disturb the prompt cache. It contributes
nothing at all when the index has not been built. See
[`/codebase-map`](slash/codebase-map.md).

```jsonc
{
  "indexing": {
    "onSessionStart": true,
    "concepts": { "enabled": false, "concurrency": 5, "subsystems": true },
    "embeddings": { "enabled": false, "batchSize": 16 },
    "atlas": { "injectOnSessionStart": true, "briefMaxTokens": 800 }
  }
}
```

---

## `session` — Session logging & audit trail

Controls what gets persisted to the per-project session JSONL file
(`~/.wrongstack/projects/<hash>/sessions/<date>/sess_<ULID>.jsonl`).

```jsonc
{
  "session": {
    "auditLevel": "standard",
    "sampling": {
      "toolProgress": {
        "sampleRate": 8
      }
    }
  }
}
```

### Fields

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `auditLevel` | `"minimal"` \| `"standard"` \| `"full"` | `"standard"` | How much detail is written to the persistent session log. |
| `toolAudit` | `boolean` | `false` | Record every tool call to the tamper-evident `<session>.audit.jsonl` sidecar that `wstack audit` verifies. Entries hold the tool name, call id, input and output preview, secret-scrubbed. |
| `sampling.toolProgress.sampleRate` | `number` | `8` | Sampling rate for high-volume `tool_progress` events (`log` / `partial_output`). `1` = no sampling. Only applies when `auditLevel` is `"full"`. |

### `auditLevel` values

- **minimal** — Only the absolute minimum required for resume, rewind and crash recovery (`user_input`, `llm_response`, `tool_result`, checkpoints, in-flight markers).
- **standard** (recommended) — Adds high-value lightweight audit events: `llm_request` (light), `tool_call_start`/`tool_call_end`, `compaction`, `error`, etc.
- **full** — Enables high-volume events such as `tool_progress` (streaming tool output). These events are heavily sampled by default to avoid log bloat.

### Sampling

When `auditLevel` is `"full"`, certain events (especially `tool_progress`) can generate thousands of lines. WrongStack applies smart sampling:

- `warning`, `metric`, `file_changed` → always recorded.
- `log` and `partial_output` → first message is kept, then every Nth message (controlled by `sampleRate`).

You can increase verbosity for debugging:

```jsonc
{
  "session": {
    "auditLevel": "full",
    "sampling": {
      "toolProgress": {
        "sampleRate": 2   // very chatty
      }
    }
  }
}
```

---

## `fleet.budget` — Lifetime spawn / token / cost ceilings

```jsonc
{
  "fleet": {
    "budget": {
      "maxSpawns": 64,
      "maxTokens": 2_000_000,
      "maxCostUsd": 25
    }
  }
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `maxSpawns` | `number` | `64` | **Lifetime** subagent spawn cap for a director run (not concurrency). Scoped to the current director run: a resumed/restarted session starts with a fresh budget — the historical used count is NOT restored from the checkpoint. |
| `maxTokens` | `number` | unlimited | Fleet-wide input+output token ceiling; new spawns refuse at the cap. |
| `maxCostUsd` | `number` | unlimited | Fleet-wide cost ceiling (USD); new spawns refuse at the cap. |

### Overrides (highest wins)

| Ceiling | CLI flag | Environment | Config |
|---------|----------|-------------|--------|
| Concurrent agents | `--max-concurrent <n>` | `WRONGSTACK_MAX_CONCURRENT` | top-level `maxConcurrent` |
| Lifetime spawns | `--max-spawns <n>` | `WRONGSTACK_MAX_SPAWNS` | `fleet.budget.maxSpawns` |

Inspect the **live** used/remaining values with `/fleet status` (Budget block),
the WebUI Agents summary bar, or HQ cockpit when a client publishes
`fleet.snapshot`. Static configured values only: `system_config_view({ section: "fleet" })`.

**Security:** `fleet` is stripped from in-project config. Configure budgets under
the active profile or project-private `config.local.json`.

---

## Companion budgets

Companion defaults provide headroom for sustained source discovery and review.
Limits apply per probe; explicit positive role budgets remain configurable.

| Companion | Iterations | Tool calls | Total tokens | Cost | Task deadline |
| --- | --- | --- | --- | --- | --- |
| Explore | 100,000 | 300,000 | No implicit quota | No implicit quota | 5 hours |
| Memory | 30,000 | 80,000 | 10,000,000 | $200 | 5 hours |
| Skill | 640 | 1,280 | 10,000,000 | $200 | 5 hours |

Explore and Memory can navigate source context, symbols, callers, impact
analysis and bounded repository maps. Skill remains a catalog judge whose tool
is `submit_result`. Explore output defaults to 100,000 bytes per step and honors
`tools.perIterationOutputCapBytes` overrides.

Memory and Skill allow 640 probes per conversation. Skill offers up to 256
eligible candidates per probe; set `fleet.skillCompanion.maxCandidates`,
`maxProbesPerSession` or `probeTimeoutMs` to override those defaults. Explore
inherits role iteration/tool budgets unless
`fleet.exploreCompanion.maxToolCallsPerProbe` is supplied; its
`probeTimeoutMs` overrides the task deadline. Probe count, concurrency,
deduplication and context-pressure gates remain independent of task budgets.

See [Explore Companion](architecture/explore-companion-subagent.md) and the
[Memory Companion lifecycle](sage-feedback-lifecycle.md#memory-companion).

---

## `fleet.lifecycle` — Subagent cleanup

```jsonc
{
  "fleet": {
    "lifecycle": {
      "idleTimeoutMs": 30000,
      "retireOnTaskComplete": true
    }
  }
}
```

`retireOnTaskComplete` removes a subagent as soon as its final task result has
been delivered, unless queued work reused that worker in the same dispatch
cycle. `idleTimeoutMs` is the fallback for a spawned or between-task worker
that remains idle; it defaults to 30 seconds. This lifecycle timeout is
separate from the in-task activity watchdog (`SubagentConfig.idleTimeoutMs`),
which resets on iterations, tool calls, and streamed progress.

Removal releases the Director bridge/coordinator entry and is broadcast to the
session registry, TUI, WebUI, and agent monitor so a retired worker is not kept
as an idle/completed live agent. Set `retireOnTaskComplete` to `false` to keep a
worker reusable until `idleTimeoutMs` expires. A value of `0` retires idle
workers on the next event-loop turn.

**Security:** `fleet` is stripped from in-project config. Configure this under
the active profile config or the project-private `config.local.json`.

---

## `fleet.delegate` — Background delegation and auto-wake

```jsonc
{
  "fleet": {
    "delegate": {
      "autoWake": true,
      "autoWakeDebounceMs": 1500,
      "maxChainedWakes": 5,
      "defaultWait": false
    }
  }
}
```

The `delegate` tool runs its worker in the background and returns at once with
a `delegationId`. When the worker settles, the result is delivered to the
owning leader as a `[DELEGATION RESULT]` block at its next iteration boundary.
A tool call that passes `wait: true` keeps the historical blocking behaviour.

| Key | Default | Effect |
|---|---|---|
| `autoWake` | `true` | When a result arrives and the leader is idle, start a new leader turn for it. Held while no surface displays the session; never fired for user-caused outcomes (fleet stop) or for results recovered from the journal at boot. |
| `autoWakeDebounceMs` | `1500` | Coalescing window: results landing within it share one woken turn. |
| `maxChainedWakes` | `5` | Consecutive woken turns without user input. At the cap, results stay queued and the next user message delivers them. |
| `defaultWait` | `false` | Default for the tool's `wait` input when the model omits it. `true` restores the old blocking `delegate` — a rollback switch. |

With `autoWake: false` (and on ACP, which only starts turns on
`session/prompt`), results stay queued and are injected at the start of the
next turn. Esc/Stop on the leader does not cancel background delegations.

**Security:** `fleet` is stripped from in-project config, so a repository cannot
turn on autonomous wakes. Configure this under the active profile config or the
project-private `config.local.json`.

---

## `pluginManager` — LLM plugin-state policy

```jsonc
{
  "pluginManager": {
    "locked": ["secret-scanner", "branch-guard"]
  }
}
```

Entries in `locked` remain visible and usable to the model, but the
`plugin_manager` tool cannot enable or disable them. Use `"*"` to lock every
plugin. Manage the list with `/plugin manager lock <name|*>` and
`/plugin manager unlock <name|*>`.

This is a human-owned trust setting: it affects only the LLM-facing manager,
not ordinary `/plugin` commands, and is stripped from repository-committed
project config. Store it in the active profile or private `config.local.json`.

---

## `extensions` — Per-plugin config namespaces

```jsonc
{
  "extensions": {
    "wstack-auth": {
      "tokenUrl": "https://auth.example.com/token",
      "refreshBefore": 300
    },
    "wstack-metrics": {
      "sink": "prometheus",
      "port": 9090
    }
  }
}
```

Each key is a plugin name. The value is a free-form object validated by the plugin's `configSchema`. Plugins read their namespace via `configStore.getExtension(pluginName)`.

### `file-watcher` — dependency-change auditing (ON by default)

> **Behaviour change (2026-10-05).** `depWatcher` now defaults to **enabled**.
> Editing `package.json`, `go.mod`, `Cargo.toml`, `pyproject.toml`, `requirements.txt`, `Gemfile`, `composer.json`, or `pubspec.yaml` spawns a TechStack audit agent that researches the newly added package(s) and reports version status to the leader, to the agent that added them, and — for critical/high advisories — to everyone.
> Opt out with `enabled: false`.

```jsonc
{
  "extensions": {
    "file-watcher": {
      "depWatcher": {
        "enabled": false,        // default: true
        "targetAgent": "tech-stack",
        "debounceMs": 3000
      }
    }
  }
}
```

**Why this was off before.** The dep-watcher bridge is wired from the **host** `config.extensions["file-watcher"]` namespace, not from the plugin's resolved options — the plugin loader merges `defaultConfig` into `opts.pluginOptions` and never into `config.extensions`. While the default read `false` and most projects configured nothing, the gate saw an absent block and stayed shut, so no filesystem watch was ever established on the manifests. The pipeline was fully wired and permanently dormant.

Because of that split, the default is expressed in **two** places that must agree: the plugin's `defaultConfig`/`configSchema` (the documented contract) and the CLI gate in `packages/cli/src/wiring/dep-watcher.ts` + `dep-watcher-bridge.ts`, which treats "absent" as enabled and only honours an explicit `false`. Changing one alone silently does nothing.

**Cost.** One debounced mailbox message per manifest save, and one TechStack audit subagent per *newly added* dependency. Version bumps and lockfile churn do not spawn an audit — the watcher diffs declared dependencies and only fires on additions or range changes. The first change to a manifest in a session establishes a baseline and fires no audit, so a cold start never audits the whole repository.

#### Editor comment triggers (`watch_start { ai_comments: true }`)

Ask the agent to watch your files for comments addressed to it, then write them in your editor:

```ts
// handle the empty list as well
// and add a test for it AI!
// why does this retry three times AI?
```

A comment that ends (or starts) with `AI!` asks the agent to act; `AI?` asks a question, which it
answers without changing files. The comment lines directly above the marker join the instruction.
The watch is started by the `watch_start` tool with `ai_comments: true`, which needs confirmation;
there is no config switch, so project config cannot arm it. The `file-watcher` plugin itself is off by default;
enable it with `{ "name": "file-watcher", "enabled": true }` in `plugins` first.

The instruction reaches the session leader as a runtime notice labelled with the file and line,
not as a typed message, because anyone who can change a watched file can write one. Guards:

- Only markers that are new since the watch last saw the file fire; saving again does not repeat
  them. The first save of a file after the watch starts reports the markers already in it.
- More than 8 files changing within 2 seconds (checkout, pull, install, codegen) updates the
  baseline without firing.
- A file the agent's own tools wrote in the last 10 seconds never fires, so the agent cannot
  prompt itself.
- Files over 512 KB are skipped; at most 10 markers per file, 1,000 characters per instruction.

### `wstack-chimera` — post-session code review

See [`/chimera`](slash/chimera.md) for full usage. The Chimera plugin runs a read-only review subagent at session end over all changed files.

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `enabled` | boolean | `true` | Master switch. |
| `provider` | string | session provider | LLM provider for the review subagent. |
| `model` | string | session model | LLM model for the review subagent. |
| `maxFiles` | number | `15` | Max changed files per review. |
| `autoFix` | `off` \| `ask` \| `auto` | `off` | Follow-up policy (reports are always advisory). |
| `cascadeOn` | `off` \| `critical` \| `high` | `high` | Severity threshold for cascade re-checks. |
| `maxCascadeDepth` | number | `2` | Max cascade depth. |
| `openRetentionDays` | number | `180` | Bounded-retention cap, in whole days, for review rows still non-terminal (`open`/`actioned`). `0` disables the sweep; malformed values fall back to the default. |
| `activeRetentionDays` | number | `60` | Same cap for findings that never reached a terminal status (`active`/`triaged`/`in_progress`). `resolved` (30d) and `ignored` (14d) keep their own windows. |
| `fallbackModels` | string[] | `[]` | Chimera-specific fallback chain (`provider/model` refs), tried before the session-level chain. |
| `fallbackProfile` | string | — | Named profile from `fallbackProfiles`; its chain is merged into the reviewer ladder ahead of the session-level profile. |

#### Graceful-finish lifecycle (built-in, not configurable)

Chimera reviewers and cascade agents are not killed outright when their
wall-clock budget runs out. They run under a **graceful-finish** lifecycle
that replaces the watchdog's silent deadline kill with a notification plus a
grace window, so a mid-review agent can complete its own turn:

1. **Deadline crossing → notification, not kill.** When the review subagent's
   wall-clock budget is exhausted, the coordinator emits an in-band
   `subagent.finish_requested` note that the agent reads *between tool calls*
   (folded in like a `/btw` note, never as an interrupt) and grants a grace
   window — 120 s by default — of legitimate working time.
2. **The agent finishes its report in its own turn**, and that report is what
   is parsed, persisted, and mailed.
3. **Terminal stop only after the grace window.** A run that ignored the
   notification is stopped once its maximum lifetime is spent, so shutdown can
   never hang on a stalled reviewer. Ladder retries are unaffected: a rung
   that exhausts its grace window counts as a timeout and the next model on
   the ladder takes over.

At session end, before waiting on review work, shutdown notifies every
running review subagent that the leader has finished (`requestFinish`), so a
review already in flight accelerates to deliver its report instead of being
reaped. Only agents that have actually started working are notified — a
freshly spawned reviewer is never told to skip its review.

The same lifecycle is available to any custom subagent spawn via the
`gracefulFinish` option (`true`, or `{ "graceMs": 60000 }` for a custom grace
window). Omitting it keeps the default watchdog behavior (preemptive budget
extension, then a hard stop at the deadline).

---
