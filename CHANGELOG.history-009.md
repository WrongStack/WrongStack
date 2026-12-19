# Changelog history — Volume 009: 0.282.0 to 0.276.2

[Current changelog](CHANGELOG.md) · [History index](docs/changelog-history.md)

## [0.282.0] — 2026-07-06

> The **fleet awareness, HQ control plane, Desktop, skills, and 36-plugin**
> release. Adds Brain-gated fleet supervision, peer visibility between agents,
> a cross-machine HQ command center with persisted telemetry and token-scoped
> control, skill-registry search/authoring improvements, first-class Desktop
> documentation, and the official plugin catalog expansion from 21 to 36.
> All workspace packages and the website are aligned to `0.282.0`.

### Added — Fleet supervision + peer awareness

- **Early-finisher awaits** — `await_tasks` gains `mode: "all" | "any"` (+
  `timeoutMs` for any-mode): the leader can handle each finisher as it lands
  instead of blocking on the slowest sibling. Backed by
  `Director.awaitTasksAny` / coordinator `awaitTasksAny`. The fire-and-forget
  report-back is no longer silenced for an entire awaited batch — only
  results actually returned in-band skip the mailbox notification, so slow
  siblings of an any-await reach the leader as `result` mails.
- **FleetSupervisor** (`/supervisor`) — a brain-gated shadow watcher over the
  Director fleet: detects pinned-task starvation, overloaded workers, deep
  backlogs, stuck agents, and failure streaks; clears every proposal through
  the tiered Brain (`/brain risk` ceiling) and then rebalances pending tasks
  onto idle workers ("workload reduced" steer to the loser), spawns helpers,
  steers stuck/failing workers, or notifies the leader. New rebalancing
  primitives `listPendingTasks` / `retargetPendingTask` (pending tasks only —
  running work is never pulled). Audit trail via new
  `fleet.supervisor.{signal,decision,action}` events and `/supervisor log`.
- **Peer awareness** — agents on the same project now see each other mid-run:
  a periodic `[FLEET PULSE]` digest folded into every agent's context, a
  read-only `fleet_status` tool (available to subagents), and `type:'status'`
  broadcast mails on subagent spawn/completion/budget pressure (rate-capped).
  Task start/stop now enriches the mailbox registry heartbeat with
  `currentTask`, so cross-process peers see live task info.
- **Config** — new top-level `fleet` key (`pulse`, `statusBroadcasts`,
  `supervisor`), deny-listed for repo-committed in-project config.

### Added — HQ Command Center control plane

- **Project-independent HQ server** (`wstack --hq` / `wstack hq`) now acts as
  the deliberate cross-machine command center for WrongStack. REPL, TUI,
  CLI-hosted WebUI, and standalone WebUI clients publish versioned telemetry
  over `/ws/client`; browsers subscribe to `hq.snapshot`, `hq.event`, and
  `hq.alert` frames over `/ws/browser`.
- **Telemetry bridges** forward session snapshots/transcripts, agent status,
  fleet snapshots, Brain decisions/interventions, worktree lifecycle events,
  tool start/complete events, and token/cost usage into HQ without coupling the
  dashboard to in-process objects.
- **Token-scoped control plane** adds browser → server → client command queues
  for `steer`, `abort`, `spawn`, `broadcast`, and gated `run-command`. Browser
  tokens need `control.enqueue`; clients must advertise `control.receive`; and
  `run-command` remains behind the client-side operator opt-in
  (`--hq-allow-exec`) and routes as a leader steer so the agent permission
  policy still applies.
- **Persistence + alerts** — HQ now survives restart with `events.jsonl`,
  `snapshot.json`, and `timeseries.jsonl`, exposes event/trend/alert APIs, and
  evaluates fleet-cost, stale-machine, high-concurrency, and failure-spike
  alert rules.

### Changed — Cross-surface coordination and session safety

- **Canonical project identity** — every surface now derives the project slug
  from the same `projectSlug()` helper and touches the shared
  `~/.wrongstack/projects.json` manifest, keeping REPL/TUI/WebUI/Desktop/HQ
  views on one coordination plane.
- **GlobalMailbox identity model** — agents register as session-unique
  `<base>@<session-tag>` identities while bare aliases (for example `leader`)
  fan out to all live matching agents. Mail send/ack share one lock so a
  concurrent append cannot erase read receipts.
- **Session registry safety** — live sessions from every surface are published
  through `SessionRegistry`, and session deletion now refuses to remove a run
  still referenced by `active.json` or held by another live process. Optional
  session names persist through CLI/WebUI rename flows and listings prefer the
  user label when present.

### Added — Skill system (registry search, authoring toolkit, private repos)

- **`/skill-search`** — new command that searches the skills.sh skill registry
  (the open agent-skills marketplace backed by mastra-ai/skills-api, 34k+
  skills across 2.8k+ repos). Results show name, author, install count, a
  0–100 security score (low scores flagged with ⚠), and the `/skill-install`
  ref. See `docs/slash/skill-search.md`.
- **Registry adapter layer** (`packages/core/src/skills/registry/`) — a pluggable
  `SkillRegistryAdapter` interface with two built-in adapters: `github-direct`
  (the original `user/repo` install path) and `skills.sh` (search + resolve).
  The installer resolves `<adapterId>:<registryId>` refs (e.g.
  `skills.sh:octo/repo@v1`) to a GitHub install target and records the
  originating registry in the manifest (`registryFrom`).
- **`/skill-gen` authoring toolkit** — `/skill-gen` is now a multi-tool:
  - `/skill-gen skeleton <name> --desc "..." --trigger a,b` — generate a valid
    SKILL.md scaffold (`packages/core/src/skills/skill-generator.ts`).
  - `/skill-gen from-prompt "<text>"` — turn a prompt into a skill draft.
  - `/skill-gen validate <name>` — kebab-case format + collision check.
  - `/skill-gen view <name>` (renamed from the misleading `edit`) and
    `/skill-gen edit <name>` (now actually opens `$EDITOR`/`$VISUAL`).
  The bare `/skill-gen` AI-guided wizard flow is preserved.
- **Private GitHub repo installs** — `GITHUB_TOKEN` / `GH_TOKEN` (or
  `WRONGSTACK_GITHUB_TOKEN`) is now read by the skill installer and sent as a
  bearer token, enabling private-repo installs and the much higher
  authenticated GitHub API rate limit. The 403/404 messages now point at the
  env var when no token is set.
- **`config.skills.registryUrl`** — point `/skill-search` at a self-hosted
  skills-api instance. Stripped from repo-committed in-project config (the
  parsed response flows into the prompt → SSRF/prompt-injection guard).

### Changed — Skill system (Cursor fix, centralized limits, AGENTS.md sync)

- **Cursor foreign-skill path fixed** — Cursor now uses the standard
  `~/.cursor/skills/` subdir (aligned with skills.sh / antfu-skills-cli /
  vercel-labs), not the WrongStack-only `~/.cursor/skills-cursor/`. The
  previous path meant real Cursor skills were never discovered.
- **Centralized skill limits** (`packages/core/src/skills/limits.ts`) — the
  per-skill body cap, resource cap, eager-mode budget, tarball/file size
  limits, compact-body budgets, and name length are now in one place
  (`SKILL_LIMITS`) consumed by the loader, system-prompt builder, `skill`
  tool, installer, and github-fetcher. Previously duplicated magic numbers
  (e.g. the 16k body cap was defined independently in two modules).
- **`resolveForeignToolIdsWithWarnings`** — surfaces unknown tool ids in
  `config.skills.foreignSources` (likely typos) instead of silently dropping
  them.
- **AGENTS.md bundle skill list synced** — now lists all 23 bundled skills
  (was 16); notably `output-standards`, which almost every other skill
  depends on for `<nextsteps>` formatting.

### Added — Desktop Surface

- **WrongStack Desktop is now covered as a first-class surface** — the root
  README documents the Electron shell alongside the plain REPL, Ink/React TUI,
  and standalone/embedded WebUI. Coverage includes `wstack desktop`,
  `wrongstack --desktop`,
  `wrongstack-desktop`, `wstack-desktop`, recent/registered project launch,
  multi-session project runtimes, WebUI embedding, native menu routing,
  terminal launcher commands, YOLO / next prediction / auto-compact toggles,
  token-required local runtimes, window/sidebar persistence, browser open,
  folder reveal, reload, and runtime log visibility.

### Added — 15 new plugins (21 → 36)

- **`loop-breaker`** — detects runaway tool-call loops (identical repeats and
  A-B-A-B oscillation), warns with additional context, then blocks when the loop
  persists.
- **`path-guard`** — blocks writes, edits, and destructive shell commands that
  touch protected paths such as `.env`, `.git`, lockfiles, and migrations.
- **`context-pins`** — adds `pin_add`, `pin_remove`, and `pin_list`; pinned
  facts persist under the project directory and survive compaction.
- **`checkpoint`** — captures pre-edit file snapshots and exposes
  `checkpoint_create`, `checkpoint_list`, and `checkpoint_restore` for manual
  rollback.
- **`error-lens`** — distills failed command output into compact error context
  and keeps `error_lens_history` for recent failures.
- **`dep-guard`** — supervises dependency installs with deny-list,
  typosquat/lookalike, and unpinned-version warnings.
- **`config-validator`** — validates JSON, JSONC, YAML, and TOML files after
  write/edit operations and reports syntax issues in the same turn.
- **`notify-hub`** — sends configured session/tool/budget notifications and
  ad-hoc `notify_send` messages to a webhook.
- **`changelog-writer`** — collects session work and writes
  Keep-a-Changelog entries through `changelog_add`, `changelog_preview`, and
  `changelog_write`.
- **`injection-shield`** — scans tool output for prompt-injection patterns and
  warns the model that the content is data, not instructions.
- **Deep provider-wrapper plugins** — `llm-cache`, `model-router`,
  `prompt-firewall`, `auto-escalate`, and `token-throttle` now demonstrate the
  full `AgentExtension` surface (`wrapProviderRunner` / `onError`). They load
  inert by default and require `config.extensions['<name>'].enabled = true`
  before changing provider-call semantics.

### Changed — Documentation

- **Root README now documents all four user-facing surfaces plus HQ** — plain
  REPL, Ink/React TUI, standalone/embedded WebUI, the Electron Desktop shell,
  and the cross-machine HQ command center.
- **README package and command maps updated** — `@wrongstack/desktop`,
  `@wrongstack/acp`, `@wrongstack/bench`, and `@wrongstack/webui-hq` are listed
  in the package table; `wrongstack webui`, `wrongstack desktop`, and
  `wrongstack hq` are listed as subcommands; `--webui`, `--desktop`, `--hq`,
  `--host`, `--port`, `--strict-port`, `--data-dir`, `--hq-allow-exec`,
  `--no-interactive`, `--open`, `--mouse`, `--eternal`, and `--skip-index` are
  included in the flag table; `/hq` and `/supervisor` are now covered in the
  slash-command table.
- **README HQ coverage added** — documents the cross-machine HQ surface,
  auto-discovery, token scopes, telemetry streams, persisted event/snapshot/
  timeseries storage, alerting, and guarded command routing.
- **README `/auth` coverage refreshed** — documents the TUI interactive auth
  panel, `/auth login` OAuth shortcut, and the REPL's non-blocking credential
  dashboard fallback.
- **README plugin section updated to the 36-plugin catalog** — replaces the
  stale 10-plugin table with the current catalog-backed list, documents the
  opt-in deep provider-wrapper plugins, and calls out retired plugin names
  (`web-search`, `json-path`) with their built-in tool replacements.
- **README observability count corrected** from 53 typed events to 97 typed
  events, matching the current kernel `EventMap`.
- **README bundled-skill count corrected** from 22 to 23 and now includes the
  `plugin-author` bundled skill.

## [0.278.0] — 2026-07-01

> The **21-plugin milestone** release. Eight new plugins ship alongside
> structural improvements: a shared `PluginAPI.mailbox` field, a
> `catalog.ts` single source of truth, an opt-in `autoFix` mode for
> `spec-linker`, a two-layer release gate, and a `release.yml` CI
> workflow. The H1 audit pattern now covers all 21 plugins end-to-end.

### Added — 8 new plugins (10 → 21)

- **`import-organizer`** (`PostToolUse` on `write|edit`) — runs
  `biome check --write --unsafe` after every save, re-sorting imports
  alphabetically, grouping by source, and removing unused entries.
  Falls back to `eslint --fix` if biome is missing.
- **`todo-listener`** (`PostToolUse` on `todo`) — broadcasts the new
  todo-list snapshot to the project mailbox on every todo tool call.
  Other agents in the same project (terminals, WebUIs, shadow agents)
  see what this one is working on in real time. Adds a new
  `api.mailbox` PluginAPI field.
- **`session-recap`** (`Stop` hook) — posts a one-page session summary
  to the mailbox when the agent loop ends. Aggregates tokens
  (per model), tool-call counts, commit count, and the last N events
  from the session transcript.
- **`spec-linker`** (`PostToolUse` on `write|edit`) — scans markdown
  files for unlinked plugin references and surfaces them via
  `additionalContext`. With `autoFix: true`, also registers a
  `PreToolUse` hook on `write` that wraps each unlinked reference
  in a markdown link via `modifiedInput.content` (case-preserving).
- **`branch-guard`** — detects uncommitted changes on protected
  branches and suggests a safe `git stash → checkout -b → stash pop`
  workflow in the block reason.
- **`lint-gate`** enhancements — `fixRules` config to limit which
  rules auto-fix applies to, plus `edit` support (snippet-level fix
  with explicit caveat about file-level rules).
- **`diff-summary`** — `includeContext` config controls the number of
  surrounding context lines via `git -U<N>`.
- **`format-on-save`** — PostToolUse hook that runs `biome format
  --write` on the file after every write or edit.

### Added — Infrastructure

- **`PluginAPI.mailbox`** — new optional field on the plugin API
  (mirrors the `api.modelsRegistry` pattern). Plugins that publish
  to other agents (`todo-listener`, `session-recap`) call
  `api.mailbox.send`. Minimal hosts (tests, the LSP server) skip the
  field and the affected plugins silently no-op.
- **`packages/plugins/src/catalog.ts`** — single source of truth
  for the 21 plugins' names and source paths. Each plugin is
  imported once at module load, its `name` field is read, and the
  result is exposed as `PLUGIN_CATALOG` (ReadonlyMap) and
  `PLUGIN_NAMES` (readonly string[]). Sanity checks at module load
  enforce kebab-case names and reject duplicates. `spec-linker`
  reads from this catalog instead of carrying its own
  hardcoded map.
- **`packages/plugins/tests/catalog.test.ts`** — 7 regression tests
  pinning the catalog: every plugin exported from `index.ts` must
  have an entry; entries must be kebab-case; retired plugin names
  (`web-search`, `json-path`) must never reappear.

### Added — Release pipeline

- **`prepublishOnly` + `test:guard`** — npm/pnpm-standard release
  guard that runs `vitest run` against the three highest-leverage
  test files (`catalog.test.ts`, `plugin-teardown.test.ts`,
  `smoke.test.ts`) in ≈2s. Fires automatically before `pnpm publish`,
  even when `pnpm release` is bypassed.
- **`.github/workflows/release.yml`** — CI workflow that runs both
  release layers (Layer 1 `pnpm release:check`, Layer 2
  `pnpm prepublishOnly`) on `v*` tag push and on `workflow_dispatch`
  with a `dry_run` toggle. Adds an explicit `NPM_TOKEN` secret
  contract.
- **`docs/release-process.md`** — documents the two-layer guard
  model, the command matrix, and the "how to add a new guard"
  workflow.
- **`docs/feature-matrix.md`** — new bird's-eye-view reference
  covering all 21 plugins across 6 categories (developer workflow,
  quality, safety, observability, cross-agent, utilities), with a
  hook-trigger table and a stacking recommendation.

### Changed

- **The H1 audit pattern is now complete** — all 21 plugins expose
  `teardown()` (idempotent re-init, resource release) and
  `health()` (counter report). `plugin-teardown.test.ts` is
  now part of the release guard.
- **`secret-scanner`** is a two-stage hook — PreToolUse blocks or
  redacts credentials in `bash`/`write`/`edit` input; PostToolUse
  warns on credentials leaking in tool output. Custom regex
  patterns are configurable via `customPatterns`.
- **`token-budget`** exposes a `model` config with wildcard support
  (`"gpt-4*"` matches every GPT-4 variant). The `Stop` hook blocks
  the agent loop if the budget is already exhausted; a
  PostToolUse hook injects one-shot `additionalContext` when the
  warn or stop threshold is crossed.
- **`commit-validator`** supports `bodyRequired` and `minBodyLength`
  for projects that require a non-trivial commit body.

### Fixed

- **`cli-main.ts` ordering** — `brainMailbox` is now created
  immediately before `setupPlugins` (slash registry, then mailbox,
  then plugins) so the new `api.mailbox` field is populated for
  every plugin loaded at boot. Previously the constructor was
  ~400 lines below `setupPlugins`, leaving the field undefined
  for all built-in plugins.
- **`import-organizer` linter detection** — lazy probe on first
  hook invocation (not at setup time) so the plugin doesn't
  shell out to `npx biome --version` during `setup()`.
- **`secret-scanner` regex `lastIndex` reset** — the global regex
  now resets before each scan, so consecutive `findMatches` calls
  on the same input don't skip matches.
- **`branch-guard` body regex** — the `re.lastIndex` reset
  similarly prevents skipped matches on the dirty-workflow
  suggestion.

### Removed

- Two retired plugins (`web-search`, `json-path`) were already
  removed in `0.277.x`; the catalog test now enforces that
  neither name can reappear without an explicit catalog update.

### Plugin count

```
0.277.x: 10 plugins
0.278.0: 21 plugins  (+11 from 0.277.x, +8 in this release)
```

## [0.277.2] — 2026-06-30

_No notable changes — internal version bump._

## [0.277.1] — 2026-06-30

> The **catastrophic-only YOLO gate** patch. Recalibrates the 0.277.0
> destructive-confirmation gate so YOLO only stops for effectively irreversible
> machine-, disk-, filesystem-, or home-wide destruction. Recoverable dev work
> now stays frictionless again, including navigation/reads outside the project,
> `git reset --hard`, `git clean -xdf`, database deletes, `chmod -R`,
> pipe-to-shell installers, and deleting ordinary sibling/cache directories.
> Windows shell interpreters are also in the default `exec` allowlist so
> `exec cmd /c dir` and PowerShell cmdlets work without custom config.

### Changed

- **YOLO risk detection is catastrophic-only.** `isClearlyDestructiveBashCommand`
  now focuses on whole-root, whole-drive, home-directory, system-directory,
  disk/partition, raw block-device, and fork-bomb cases. The project-root
  parameter remains for API stability, but shell-command path escapes, reads,
  navigation, ordinary single-file writes, git/database resets, and most
  destructive-but-recoverable workflows no longer trigger the YOLO destructive
  prompt.

- **Windows shell interpreters are allowlisted for `exec`.** Added `cmd`,
  `cmd.exe`, `powershell`, `powershell.exe`, `pwsh`, and `pwsh.exe` to the
  default restricted-exec allowlist. Destructive `cmd /c ...` and PowerShell
  command lines still pass through the permission policy's reconstructed command
  string and the catastrophic classifier.

### Fixed

- **Windows read/listing false positives under YOLO.** Commands such as
  `cd /d "<project>" && dir ... | findstr ...`, `dir C:\Windows`,
  `Get-Content ..\config.json`, and `type C:\logs\app.log` are now treated as
  read/navigation work and do not prompt.

### Changed — versions

- **All workspace packages aligned to 0.277.1**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`,
  `@wrongstack/acp`, `@wrongstack/bench`, and the umbrella `apps/wrongstack`.
  The marketing site (`website/`) is aligned in lockstep.

## [0.277.0] — 2026-06-30

> The **permission hardening, Windows command-shim, and tool-output polish**
> release. YOLO now auto-approves normal trusted work while still forcing an
> explicit per-call approval for clearly destructive operations; the legacy
> destructive override flags remain accepted for compatibility but no longer
> bypass that gate. Windows `.cmd` / `.bat` execution now goes through a vetted
> `cmd.exe` shim across tools and ACP launch paths, fixing path-with-spaces
> failures without reopening shell-injection holes. Search/fetch are smoother
> as auto-permission read-only network tools, search parsing/ranking is more
> resilient, and the TUI now renders command danger levels plus consistent
> bash/exec output previews. Also includes project-root containment fixes for
> design/json file paths, dependency updates through `@types/node@26`, and
> lockstep `0.277.0` package alignment.

### Added

- **TUI exec danger chips.** Tool history now surfaces `exec` danger metadata as
  compact `DESTRUCTIVE` / `CAUTION` banners with the first matching reason, plus
  stacked secondary reasons when present.

- **Windows command-shim helpers.** New vetted `buildWin32CmdShimInvocation()`
  helpers in the tools, CLI, and ACP paths launch `.cmd` / `.bat` wrappers
  through `cmd.exe /d /c call ...` with metacharacter rejection and quoted
  arguments.

- **Broader default `exec` allowlist.** The restricted `exec` tool now covers a
  much wider set of common developer, Windows, cloud, archive, database, VCS,
  security, document-conversion, and inspection commands while retaining
  argument-level destructive-pattern checks.

- **Brain decision-log module.** The rolling `/brain status` log subscription
  moved out of `cli-main.ts` into `packages/cli/src/boot/brain-decision-log.ts`
  with dedicated tests and teardown handling.

### Changed

- **YOLO destructive confirmation is always on.** `--yolo` and `/yolo` now mean
  "auto-approve normal project work"; clearly destructive shell/exec/write
  operations still prompt. `--confirm-destructive`, `--yolo-destructive`, and
  `--force-all-yolo` are deprecated compatibility flags and do not bypass the
  destructive gate. Session soft-allows are one-shot, and the destructive gate
  runs before trust-file allow rules.

- **Search and fetch are auto-permission read-only network tools.** Both still
  carry the `net.outbound` capability and SSRF/private-network safeguards, but
  ordinary web lookup no longer needs a confirmation prompt.

- **Search result handling is more resilient.** DuckDuckGo and Bing parsers now
  handle modern markup variants, unwrap redirect URLs, decode HTML entities,
  rank by query overlap after URL de-duping, and fall back to DuckDuckGo when
  Google/Bing return no relevant static results. Cache entries preserve the
  effective result source.

- **Command output previews are standardized.** TUI formatting now handles both
  `stdout`/`stderr` and `output`/`error` result shapes, accepts `timed_out` and
  `timedOut`, and uses one compact line-count/preview shape for `bash`,
  `shell`, and `exec`.

- **Dependency and runtime metadata refreshed.** `@types/node` moved from
  `25.9.4` to `26.0.1` across all 14 workspaces, `undici-types` to `^8.5.0`,
  Biome to `^2.5.1`, and Playwright to `^1.61.1`; the root engine floor is now
  `node >=22.19.0`. TypeScript 6.0.3 remains compatible, and the root
  `typecheck` script now runs the recursive workspace typecheck without
  `--parallel`. Verified with `pnpm typecheck` across all 16 workspaces and
  `pnpm audit --audit-level=high` (no vulnerabilities).

### Fixed

- **CWE-22 path containment fixes.** `design { action: "materialize" }` now
  rejects caller-supplied output paths that would escape the project root, and
  the `json` tool resolves file reads through the project containment helper.

- **Windows `.cmd` / `.bat` spawning with paths that contain spaces.** `exec`,
  `outdated`, spawn-background helpers, CLI utilities, and ACP probe/transport
  paths now use the same shim instead of Node's `shell: true` argument path.

- **TUI diff background compatibility.** DiffBlock background washes now render
  only when the terminal reports background-color support, avoiding washed-out
  blocks on limited terminals.

- **Autonomy next-step drift while todos are open.** REPL/TUI suggestion parsing
  suppresses `<nextsteps>` while live todos are still pending or in progress,
  preventing `/next` and auto-suggest flows from pivoting away mid-task.

- **Shadow-agent and fleet shutdown races.** Shadow passes now bail after
  `workComplete()`, expected internal spawn-budget races are swallowed, and
  fleet/director manifest writes are flushed and serialized on shutdown.

- **Plugin/tool packaging edge cases.** `@wrongstack/tools/codebase-index` is
  now exported for plugin consumers, and a new built-in executor smoke test
  asserts permission/mutation invariants across registered tools.

### Changed — versions

- **All workspace packages aligned to 0.277.0**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`,
  `@wrongstack/acp`, `@wrongstack/bench`, and the umbrella `apps/wrongstack`.
  The marketing site (`website/`) is aligned in lockstep. The interim
  `0.276.3` and `0.276.4` bumps are folded into this documented release.

## [0.276.2] — 2026-06-29

> The **tool consolidation, local-gateway auto-discovery, and WebUI
> modularization** release. Consolidates the `0.276.1`–`0.276.2` line (both
> bump-only) into a single documented entry. Four headlines: a **tool-family
> consolidation** pass that merges duplicate tools, standardizes params and
> categories, and retires the now-redundant plugin stubs (`web-search`,
> `json-path`); **local-LLM gateway auto-discovery** that adds OmniRoute to the
> built-in catalog, probes keyless loopback gateways for their model list at
> boot, and surfaces those keyless providers across every picker (CLI startup,
> `/model`, auth menu, and the WebUI provider selectors); a **WebUI server
> god-module split** (`index.ts` → an 11-module `server/` layout) plus F5
> client-state resilience, subscription OAuth login, an analytics dashboard, and
> a referral surface; and a **CI workflow + structured-error migration** that
> wires a GitHub Actions gate and converts bare `throw new Error(...)` sites to
> typed `WrongStackError` subclasses across five packages. Plus a `review`
> mailbox message type, kernel/security/storage/execution hardening, and a
> memory-search O(1) fast path. All workspace packages and the marketing site
> are aligned to `0.276.2` in lockstep. Additive only — no breaking changes for
> end users.

### Added

- **OmniRoute + local-LLM gateway auto-discovery.** A new `omniroute` provider
  (openai-compatible, loopback `http://localhost:20128/v1`, keyless) ships in
  the built-in catalog with an `autoDiscoverModels` flag. `boot.ts` now calls
  `discoverAndMergeProviders()` after config load: providers flagged
  `autoDiscoverModels: true` have their `/v1/models` endpoint probed and the
  discovered catalog merged into the `ModelsRegistry` via a new `mergeOverlay()`
  method. The overlay is remembered and re-applied across every `refresh()` so
  discovered models survive a catalog reload. New
  `packages/providers/src/auto-discover.ts` and
  `packages/cli/src/boot/auto-discover-providers.ts`.

- **Keyless local gateways surface in every picker.** A new
  `isKeylessLocalProvider(apiBase, envVars)` helper
  (`packages/cli/src/provider-helpers.ts`) recognizes loopback gateways that
  need no API key (OmniRoute, Ollama). A provider is now offered when it has a
  key **or** is a keyless loopback gateway, so OmniRoute's auto-discovered
  models appear in both the in-session `/model` switch and the startup
  selection screen — previously both surfaces gated visibility on `hasApiKey`
  and silently filtered keyless gateways out.

- **Local-server preset menus (CLI + WebUI).** A dependency-free
  `LOCAL_LLM_PRESETS` module (OmniRoute / Ollama / vLLM / LM Studio) backs three
  new surfaces: a `l)` "local server" action in the interactive
  `wstack auth` top-menu, a deduped preset block in the startup provider picker
  (with a manual model-id prompt for freshly-picked gateways that have no
  catalog models yet), and a "Local servers — click to pre-fill" quick-pick in
  both the WebUI Settings → Add Provider form and the first-run SetupScreen. The
  WebUI keeps its own standalone copy of the preset metadata
  (`packages/webui/src/components/SettingsPanel/local-presets.ts`) to avoid a
  `webui → cli` layering dependency.

- **Keyless gateways skip the "Save anyway?" prompt.** `wstack auth local` now
  auto-saves keyless (`noAuth`) gateways when the health probe fails, instead of
  the confirmation prompt. Keyed presets (vLLM / LM Studio) keep the
  confirmation.

- **Tool disable / enable commands.** New CLI commands and config support to
  disable or enable individual tools, complementing the consolidation pass.

- **`review` mailbox message type.** A passive inter-agent ask where no
  immediate reply is required — full end-to-end support across the mailbox,
  `mail_send`, and the system-prompt docs.

- **WebUI F5 resilience.** Client state, the live transcript, and the verifier
  surface now persist and replay across a browser refresh instead of resetting
  the session view.

- **WebUI subscription OAuth login.** Browser-side **ChatGPT / Claude /
  C‍opilot** subscription OAuth login with a refreshed key-entry UX, mirroring
  the CLI's `wstack auth login <provider>` flows (PRs #148, #149).

- **WebUI analytics dashboard + referral surface.** A new `/analytics` view
  polls a new analytics backend endpoint (event aggregation) for overview cards,
  events-by-category charts, active-session usage, and a live event stream; plus
  a referral share modal with QR code, social sharing buttons, a referral badge,
  and click tracking. Popular providers load from an external `providers.json`
  with a refresh button and a provider-count-change toast.

- **CI workflow.** A GitHub Actions gate (`pnpm typecheck` + `pnpm test` +
  `pnpm build`) added alongside the structured-error migration.

### Changed

- **Tool-family consolidation.** Duplicate tools were merged, parameters and
  categories standardized, and the redundant plugin stubs retired —
  `web-search` folded into the built-in `search` tool and `json-path` folded
  into the built-in `json` tool (via an `action` parameter). All stale tool
  references across instructions, skills, docs, and code were updated to match;
  director tests and the fleet tool-count assertions were updated for the
  consolidated surface.

- **WebUI server god-module split.** The monolithic `packages/webui/server/
  index.ts` was decomposed into an 11-module `server/` layout — route-table
  construction, the connection handler, the message dispatcher, the
  setup-screen, WS/HTTP/shutdown + port resolution + session-start payload
  (`server-runtime.ts`), and pre-context registries (`pre-context-services.ts`)
  are now independent modules. `index.ts` is a pure barrel and `start-webui.ts`
  is under 800 lines. Documented in `docs/architecture.md`.

- **`autonomous-coordination` toolkit feature-gated.** The experimental
  autonomous-coordination toolkit now sits behind
  `features.autonomousCoordination` (default `false`).

- **Provider credentials hot-reload.** `config.json` provider-credential changes
  are now picked up without a restart.

### Performance

- **Memory-search inverted index O(1) fast path.** `searchIndex` in
  `packages/core/src/storage/memory-backend.ts` built a `wordMap` / `tagMap`
  inverted index but never used it as an index — every query needle walked the
  entire vocabulary via `word.includes(n) || n.includes(word)`, making
  `search_memory` O(needles × vocabulary) and degrading linearly as memory
  grows. Added an exact `Map.get` fast path for whole-word and tag hits, with a
  bounded substring fallback only when there's no exact hit and the needle is
  ≥3 chars. New `packages/core/tests/perf/memory-search.bench.ts` locks the fast
  path (exact whole-word hit stays ~flat 1.06× between 1K and 10K vocabularies;
  the deliberate substring-fallback worst case is ~9.9× slower — what the old
  code did on every query).

- **`memory-store.scoreRelevant` cache reuse.** The per-entry lowercase WeakMap
  was reallocated on every scoring pass, discarding all cached `toLowerCase()`
  results; it's now lazily allocated once and reused. A single
  `invalidateScoreCaches()` helper is wired into all four mutation sites
  (remember / forget / consolidate / clear) plus the clear-all branch, which
  previously never cleared the score cache.

### Fixed

- **Three latent kernel edge-case bugs.** `Container` now memoizes singletons
  that resolve to `undefined` (via a `hasCache` flag); `EventBus.emit` snapshots
  the named-listener set before iterating; `RunController.onAbort` fires
  post-drain hooks immediately instead of dropping them. `EventBus.off` now
  prunes the empty listener Set from the internal map instead of leaving dead
  entries.

- **Secret scrubber plaintext leaks (two fixes).** `DefaultSecretScrubber` leaked
  every other secret when two secrets shared a single delimiter (the
  printenv/`.env`-dump shape) because the `high_entropy_env` / `bearer_token`
  patterns consumed their trailing delimiter, starving the next match's leading
  anchor — fixed with non-consuming lookaheads. Separately, the chunked path
  could split a secret across the 64 KB boundary on long newline-free input
  (base64 / minified logs) and leak it — fixed with a forward whitespace-snap
  bounded by a 1 KB overlap window.

- **Session index concurrency.** `DefaultSessionStore`'s `_index.jsonl` path
  (`appendToIndex` / `writeTombstone` / `compactIndex` / `rebuildIndex`) now runs
  under `withFileLock` + `atomicWrite`, closing a concurrent-append drop, a
  fixed-temp-path collision, and the Windows rename-retry gap. Compaction was
  split into a locked outer + lock-free inner to avoid self-deadlock with the
  non-reentrant lock.

- **Parallel tool output-cap race.** `ToolExecutor`'s per-iteration output cap
  (`perIterationOutputCapBytes`) was applied per-tool instead of cumulatively
  under the parallel/smart strategies, so ~N× leaked through with N parallel
  tools. `executeTool` was split into a concurrency-safe `produceToolOutput` plus
  a synchronous `settleToolOutput` that enforces the cap against the live shared
  budget atomically. Public `executeTool` is unchanged for single-tool callers.

- **ACP malformed permission response.** Closed a `TypeError` on a malformed
  `session/request_permission` response.

- **TUI mid-paste Enter corruption.** The TUI now swallows `Enter` mid-paste to
  prevent Windows paste corruption.

### Changed — versions

- **All workspace packages aligned to 0.276.2**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`,
  `@wrongstack/acp`, `@wrongstack/bench`, and the umbrella `apps/wrongstack`.
  The marketing site (`website/`) is aligned in lockstep. The `0.276.1` bump
  was bump-only.

[Older entries](CHANGELOG.history-008.md)
