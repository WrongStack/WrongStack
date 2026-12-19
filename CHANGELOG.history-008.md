# Changelog history — Volume 008: 0.276.0 to 0.273.0

[Current changelog](CHANGELOG.md) · [History index](docs/changelog-history.md)

## [0.276.0] — 2026-06-28

### Added

- **`ParseError` — new WrongStackError subclass.** Fills the gap between
  `FetchError` (HTTP non-OK) and `ConfigError(CONFIG_PARSE_FAILED)` (config
  files): thrown when a request succeeded (200 OK, valid JSON) but the
  response body is missing required fields or has an unexpected shape.
  Carries a `source` property identifying which upstream API failed (e.g.
  `'anthropic-oauth-token-response'`). Includes `isParseError` type guard.

- **`createGracefulShutdown` — reusable SIGINT/SIGTERM handler.**
  `packages/cli/src/shutdown-cleanup.ts`. Idempotent guard, awaits async
  cleanup, sets `exitCode`, gives Node a 500 ms grace to drain, then force-
  exits. Matches the established pattern in `webui-server/lifecycle.ts` +
  `cli-entry-point.ts`. Used by `cli-main.ts` and `acp.ts` (stdin variant).

- **`OAuthRefreshCoordinator` — shared single-flight refresh machinery.**
  `packages/providers/src/oauth-refresh-coordinator.ts`. Extracts the
  duplicated single-flight + `onRefresh` contract from the three OAuth
  providers (`openai-codex`, `anthropic-oauth`, `github-copilot`). Each
  provider now holds a `refreshCoordinator` field and passes host-specific
  callbacks (`projectTokens`, `applyTokens`, `formatPayload`) to express
  its token shape — composition over inheritance because the three
  providers extend different base classes.

- **`expectFetchError` — test helper.**
  `packages/cli/tests/helpers/fetch-error.ts`. Collapses the try/catch +
  `isFetchError` + status + context boilerplate (~13 lines per site) into
  a single helper call. Supports `status` vs `expectedStatus` split for
  cases where the production code remaps the HTTP status before throwing.

- **`classifyToolError` now recognizes all WrongStackError subclasses.**
  A catch-all `instanceof WrongStackError` arm routes by severity +
  recoverability: `fatal`/`error` → `FATAL`, `warning` → `TRANSIENT`.
  Previously only `FetchError` and `ToolValidationError` were matched;
  all other subclasses fell through to the default unclassified arm.

- **Error-severity integration test.**
  `packages/core/tests/types/error-severity.test.ts` — 41 tests verifying
  the default severity of all 10 `WrongStackError` subclasses, including
  code-conditional branches (`AGENT_ABORTED` → warning, etc.).

- **`classifyToolError` routing test.**
  `packages/core/tests/execution/classify-tool-error.test.ts` — 12 tests
  covering every subclass.

### Changed

- **Structured-error migration: ~60 `throw new Error(...)` sites → typed
  subclasses.** Cross-package sweep across `core`, `tools`, `providers`,
  `runtime`, and `cli`. Every reachable `throw new Error(...)` that
  propagates to the user or the agent loop now uses `FetchError`,
  `FsError`, `SessionError`, `ConfigError`, `AgentError`,
  `ToolValidationError`, or `ParseError` with structured `code`,
  `context`, and `cause` fields. Intentionally not migrated: control-flow
  throws in `slash-commands/helpers.ts` (ecosystem detection) and
  locally-caught validation (`hq.ts`, `settings.ts`).

- **`classifyToolError` exported for testability.** Was module-local;
  now `export function` so the routing can be tested directly.

### Fixed

- **OAuth token-refresh races.** All three OAuth providers
  (`openai-codex`, `anthropic-oauth`, `github-copilot`) had unsynchronized
  refresh paths: concurrent requests near expiry could each mint a token
  pair and race the `onRefresh` persistence callback. Fixed via
  `OAuthRefreshCoordinator` single-flight — concurrent callers share one
  upstream call, one state mutation, one `onRefresh` fire.

- **SIGINT/SIGTERM shutdown race in `cli-main.ts`.** The signal handlers
  called `void cleanup()` then `process.exit(0)` immediately, cutting off
  `registry.markClosing()` (an awaited atomic disk write). The cross-
  process session registry kept thinking the host was alive after Ctrl+C.
  Fixed via `createGracefulShutdown`.

- **`dispatch-webui.ts` redundant SIGINT handlers.** The dispatch installed
  its own SIGINT/SIGTERM handlers that resolved the exit-code promise
  without telling the WebUI server to stop — the server kept running
  orphaned. Fixed by removing the dispatch's redundant handlers; SIGINT
  now flows through `runWebUI`'s internal teardown chain.

- **`acp.ts` (stdin variant) shutdown race.** `server.stop(); process.exit(0)`
  back-to-back cut off the server's async teardown. Fixed via
  `createGracefulShutdown`.

- **`process-guardian.ts` swallowed fatal errors.** The
  `uncaughtException` and `unhandledRejection` handlers logged and
  continued, converting fatal invariant violations into silent undefined
  execution. Now logs and exits non-zero so the host (systemd, launchd,
  supervisor) can react.

- **`fetch.ts` cause-chain loss.** `describeFetchError` returned a fresh
  bare `Error`, severing the undici/DNS/TLS cause chain. Now returns
  `FsError(FS_READ_FAILED)` with `cause: err` preserving the full chain.

- **`read.ts` cause-chain loss.** Stat failures were wrapped via
  `throw new Error(..., toErrorMessage(err))`, losing the cause object
  and stack. Now throws `FsError(FS_READ_FAILED)` with `cause: err`.

- **`agent.ts` plugin-teardown cause loss.** Teardown failures were
  collapsed into `throw new Error(...)` joining all messages as strings.
  Now throws `AgentError(AGENT_RUN_FAILED)` with `cause: errors[0]`
  preserving the first underlying error's structured fields.

### Security

- **`glob.ts` symlink-escape fix (CWE-59).** The base path was checked
  with `safeResolve` (syntactic only) instead of `safeResolveReal`
  (realpath + containment). Symlinks encountered during the walk were
  followed via `fs.stat` without checking whether the target was inside
  the workspace. Both now validate via `assertRealInsideRoot`. In-
  workspace symlinks still work; out-of-workspace symlinks are silently
  skipped.

- **`install.ts` + `update.ts` — `--ignore-scripts` default.** Package
  installs and CLI self-updates now pass `--ignore-scripts` by default for
  all four package managers (npm, pnpm, yarn, bun). Opt-in via
  `lifecycleScripts: true` (install tool) or `--allow-scripts` (update
  subcommand). A compromised `postinstall` can no longer execute arbitrary
  code at install time without explicit opt-in.

- **`vision.ts` SSRF guard on image URLs.** Vision adapters forwarded
  `image.source.url` straight into tool payload fields without validating
  scheme/host. A URL pointing at localhost, RFC1918, or the IMDS endpoint
  (`169.254.169.254`) would bypass the `fetch.ts` SSRF guard. Now runs
  `assertNotPrivateHost` on every URL before forwarding. New
  `VisionUrlBlockedError` carries the rejected URL.

## [0.275.0] — 2026-06-28

> The **ACP v1 spec coverage, performance hardening, and surface polish**
> release. Completes **ACP v1 100 % spec coverage** with the official
> `@agentclientprotocol/sdk` bridge (server: 14 methods; client: 12 methods;
> both transports; full `agentCapabilities`); closes the top-3 hot-path
> bottlenecks in core storage and ACP (async logger tail with `flush()`,
> sort-then-slice in `DefaultMailbox.query()`, once-on-reload sort in
> `DefaultSessionStore`); and lands a wave of surface work — a reliable
> `/sdd` stop/rollback/destroy lifecycle with worktree orphan cleanup, a
> dedicated WebUI **Worktrees** panel, Telegram secret redaction + inline
> approvals, a split `/tool` desc/result mode, a TUI mid-run send-mode picker,
> and cross-restart persistence of WebUI preferences. Closes all P1 (4/4) and
> P2 (9/9) items from `before-release.md` plus 11 P3 items (2 won't-fix), and
> locks the token-saving tier measurements in via regression tests. All
> workspace packages and the marketing site are aligned to `0.275.0` in
> lockstep. Additive only — no breaking changes.

### Added

- **`packages/acp` — ACP v1 100 % spec coverage + SDK bridge.** The full ACP
  v1 spec is now implemented on both server (`@wrongstack/acp`) and client
  sides, with the official `@agentclientprotocol/sdk` v1.0.0 integrated as a
  dependency. New `@wrongstack/acp/sdk` entry re-exports SDK classes
  (`AcpServer`, `AgentApp`, `ClientApp`, `ActiveSession`, …) alongside
  WrongStack's own ACP implementation. WebSocket transport via
  `createWebSocketStream`; Node HTTP / WebSocket handlers via
  `createNodeHttpHandler` / `createNodeWebSocketUpgradeHandler`. All
  remaining ACP methods shipped: `session/fork`, `providers/list|set|disable`,
  `mcp/message` (proper-error stubs), `document/*`, `nes/*`,
  `elicitation/*` (no-op notifications), plus the full `agentCapabilities`
  shape with `mcpCapabilities` / `sessionCapabilities` / `auth`. Server
  gained `session/resume`, `session/close`, `session/delete`, `logout`, HTTP
  transport mode, `ACPSessionStore` persistence, and plan/usage updates
  through `RunTurn`. Client gained `authenticate/logout`, `session/close|load|
  resume|list|delete`, MCP HTTP/SSE transport configs, image/audio
  `ContentBlock` support in `prompt()`, and a fixed `promptCapabilities`
  spec violation. CORS origin guard on the HTTP transport. Verified against
  every page on `agentclientprotocol.com` — 143 spec checks, 0 failures; 160
  unit tests across 14 files plus end-to-end integration tests, all green.

- **`packages/cli/tests/token-saving-measurement.test.ts` — tier sizes pinned.**
  Empirical measurement of prompt size across all 5 token-saving tiers
  (`off` / `aggressive` / `medium` / `light` / `minimal`) using the real
  `setupTools()` path. Asserts tool counts and that compacting tiers are
  smaller than `off`. The accompanying docs were updated to reflect measured
  values with a warning blockquote on the `aggressive` tier delta
  (`~60` measured tokens, previously claimed `~4–5K`).

- **`packages/cli/tests/token-saving-memory-injection-size.test.ts` — memory
  block size pinned.** Asserts that the memory block injected into the
  system prompt is the same size at every tier (memory is feature-gated on
  `config.features.memory`, tier-independent). Catches an accidental
  regression that would compact memory at `aggressive` to match
  `minimal`-style.

- **`/tool` — independent description + result render modes.** `/tool <name>
  simple` used to set both the LLM-side description and the on-screen result
  preview at once — shortening a description you were fine with while also
  wiping file output you wanted to keep. Split into two independent axes:
  `/tool <name> desc simple|extend` (LLM prompt prose, unchanged) and
  `/tool <name> result simple|extend` (on-screen render, new). The legacy
  `/tool <name> simple` keeps working as a back-compat alias that sets both.
  Backed by independent config fields (`tools.descriptionMode[name]` /
  `tools.resultRenderMode[name]`), independent of the token-saving tiers, and
  wired with parity across CLI (`TerminalRenderer`), TUI (`HistoryEntry`), and
  WebUI (`ToolResult` `renderMode` prop). Toggling the result render mode never
  changes what the model sees. New
  `packages/core/src/utils/tool-result-render-mode.ts` (13 unit tests); CLI
  `renderer`/`slash-tool` test suites extended.

- **`packages/telegram` — secret redaction, inline-keyboard approvals, startup
  self-test.** Outbound notifications now run tool output and delegate-completed
  summaries through a new `src/redact.ts` (mirrors `redactCommand` from
  `@wrongstack/tools` without taking the dependency), closing the risk of tokens
  printed by a long bash run landing in a phone notification (15-case regex
  matrix). New `telegram_approve` tool posts a yes/no inline keyboard and races
  the two buttons via `callback_query` (`awaitCallback` + `answerCallbackQuery`
  ack), with a 600s timeout safety net. `setup()` now runs a `getMe` health
  check before polling, so a `401`/`403` surfaces immediately instead of
  spinning on every poll cycle; `bot.health()` also clears its 5s timeout in a
  `finally` so it no longer leaks an `AbortSignal.timeout`.

- **`packages/webui` — dedicated Worktrees management panel.** A first-class
  worktree manager in the left nav unifies live (event-driven) worktrees with
  disk-scanned orphans in one list, with per-row open-in-terminal/folder, view
  changes (compact diff summary), squash-merge to base, and remove/discard, plus
  bulk **Clean orphans** + rescan. New core ops (`WorktreeManager.removeOne` /
  `mergeBranch` / `diffSummary` / `listManaged`) are handle-free and path-guarded;
  destructive actions are double-guarded (refused while a run owns the worktree,
  and behind the cross-process board liveness guard for bulk clean). The panel
  only operates on this project's own `wstack/ap/*` branches (regex also blocks
  argv flag-smuggling), and every directory is validated inside the managed
  worktrees root before any `git` call.

- **`/sdd` — robust stop / rollback / destroy lifecycle + worktree orphan
  cleanup.** Abandoning an SDD run is now reliable and reversible on every
  surface. `destroySddProject` gains `revertMerged` (revert → cleanup → delete
  order); a shared `applySddLifecycle` gives CLI/TUI/WebUI one uniform result so
  wording matches everywhere. The WebUI board applies cleanup/rollback/destroy
  directly from disk once a run ends (fixing the post-run no-op where
  `control.jsonl` had no drainer), adds one-click **Destroy** + `SddDestroyDialog`,
  and the TUI/CLI board overlay `c`/`z`/`x` keys fall back to a disk-backed host
  callback post-run (`/sdd destroy --revert`). Previously-dead
  `cleanupStaleWorktrees` is now wired (liveness-guarded) on WebUI+CLI boot and
  before each run start, and also catches dangling `wstack/ap/*` branches.

- **TUI — mid-run send-mode picker.** Submitting a plain message while the agent
  is busy now pops a 3-way picker — **Queue** (run after the current turn),
  **By the way** (fold in at the next step via `setBtwNote`, no interrupt), or
  **Steer** (abort now, drop the queue, redirect with a STEERING preamble) —
  instead of silently queueing. Queue is the default highlight; `Esc` queues so
  the typed text is never lost. Quick keys `q`/`b`/`s`, arrows to move, `Enter`
  to pick. On by default; toggle with `/queue picker on|off` (persisted to
  `autonomy.midRunSendPicker`). Slash commands typed while busy still dispatch
  immediately. New `packages/tui/src/components/send-mode-picker.tsx`; the
  `/steer` body was factored into a shared `runSteerSequence` reused by both the
  command and the picker.

### Changed

- **`packages/core/src/infrastructure/logger.ts` — async serialized tail.** The
  blocking `statSync` / `rmSync` / `renameSync` / `appendFileSync` calls were
  replaced with a serialized async `Promise<void>` chain. `mkdir` is chained
  onto the same tail so the first append can't race a still-pending `mkdir`.
  New public API: `flush(): Promise<void>` — await a deterministic "everything
  on disk" guarantee. Children share the parent's tail via `_tail` getter /
  setter; `parent.flush()` now waits for every chained child append. Tests,
  shutdown handlers, and SIGINT sequences should `await logger.flush()` before
  reading the log file or exiting. Behavior unchanged from the user's
  perspective.

- **`packages/core/src/coordination/mailbox.ts` — `query()` reverse-iterate.**
  `DefaultMailbox.query()` no longer sorts the full filtered set on every
  poll. Newest-first iteration + early cutoff replaces the per-call
  O(M log M) sort. Priority-ordered queries still sort but only the filtered
  subset. Result order preserved (newest-first); internal data path changed
  from sort-then-slice to reverse-iterate-then-slice.

- **`packages/core/src/storage/session-store.ts` — `list()` pure slice.**
  `DefaultSessionStore.readIndex()` sorts the summaries once when (re)loading;
  `list()` is now a pure slice over the already-sorted index. `append`,
  `tombstone`, `compact`, and `rebuild` invalidate the index cache.

- **`packages/acp/src/agent/session-store.ts` — memoized `init()`, sidecar
  index.** `init()` is now memoized so repeated calls don't rebuild the
  index. `list()` reads a sidecar `index.json` instead of scanning every
  JSONL; full-scan rebuild is a fallback when the sidecar is missing.
  `save()` dropped pretty-print in favor of compact JSON.

- **`packages/acp/src/registry/ensemble-registry.ts` — bounded concurrency
  on catalog probes.** New `MAX_PARALLEL_PROBES = 4` constant plus a
  `probeWithBound` helper that preserves output order across parallel
  probes. Replaces unbounded `Promise.all` over the catalog.

- **`packages/acp/src/integration/ensemble-runner.ts` — `maxConcurrency`
  option + `mapBound`.** New `maxConcurrency` option (default 4). New
  `mapBound` helper replaces `Promise.allSettled(map(...))` with `Promise.all`
  semantics (since `runOne` already swallows every error).

- **`docs/archive/designs/token-saving-tiers-design.md` + `docs/configuration.md` — tier
  doc reconciled.** Tier comparison matrix updated to reflect measured
  `aggressive` behavior. The misleading "Doc claim" column was dropped from
  the savings table; replaced with explicit measured values only. An
  axis-by-axis guide clarifies that tiers optimize along **two** axes
  (tool count × guidance detail), not one.

- **`packages/providers/src/anthropic.ts` — preserves user-visible provider
  id.** Configured aliases (e.g. `minimax-token-plan` with `family:
  'anthropic'`) no longer collapse to `id === 'anthropic'` at runtime;
  the user's chosen `id` now flows through `AnthropicProvider` like the
  OpenAI / Google / Codex / Anthropic-OAuth branches already did. The
  status bar, pickers, fallback chain, and provider pickers all show the
  user-configured id instead of the wire-format id.

### Performance

- **`packages/core/src/storage/session-store.ts` — `readIndex()` sort
  amortised to once-per-reload.** Repeated `list()` calls no longer pay
  the per-call sort cost; the index is sorted on load and `list()` is a
  slice. Cache invalidation runs on `append`, `tombstone`, `compact`,
  and `rebuild`.

- **`packages/core/src/coordination/mailbox.ts` — `query()` O(M log M) →
  O(K) where K is the page size.** Sort-the-full-set per poll replaced
  with reverse-iterate-and-cutoff. Priority-ordered queries still sort
  but only the filtered subset.

- **`packages/acp/src/agent/session-store.ts` — `list()` N+1 reads → 1
  sidecar read.** Sidecar `index.json` written on `init()` (and rebuilt
  from the full scan as fallback) means `list()` does a single file read
  instead of one per session JSONL.

- **`packages/acp/src/registry/ensemble-registry.ts` — bounded catalog
  probes.** `MAX_PARALLEL_PROBES = 4` caps the open-probe count when
  probing multiple catalog entries simultaneously; output order
  preserved.

### Fixed

- **`packages/providers/src/anthropic.ts` — provider id collapsing on
  aliases.** `AnthropicProvider` hardcoded `id: 'anthropic'` as a class
  field; `makeProvider()` in `packages/providers/src/index.ts` did not
  forward `p.id` to the Anthropic branch. Together these caused every
  user-configured Anthropic-family alias to surface as `'anthropic'` in
  the UI and the fallback chain. `AnthropicProvider` now accepts
  `id?: string` via `AnthropicProviderOptions` and defaults to the
  wire-format id when unset (backwards compatible); `makeProvider()`
  forwards `p.id` to match the OpenAI branch. Regression tests pin both
  behaviors in `packages/providers/tests/decoupled.test.ts`.

- **`packages/core/src/infrastructure/logger.ts` — synchronous file
  writes on the hot path.** `statSync` / `rmSync` / `renameSync` /
  `appendFileSync` blocked the event loop on every log call. Replaced
  with a serialized async tail. No public behavior change beyond the new
  `flush()` API; existing callers that relied on synchronous file
  visibility must now `await logger.flush()` (see the test updates in
  `packages/core/tests/infrastructure/logger.test.ts`).

- **`packages/tui` — edit-style tool entries render a meta line; DiffBlock
  color fallback.** `formatToolVisualOutput` had no branch for
  `edit`/`write`/`diff`/`patch`/`replace`, so those entries rendered the raw
  diff body with no summary line — you had to scroll past the hunks to see which
  file was touched. A new `visualEdit()` helper surfaces a one-line summary
  (`edit <path>` + replacement count, `write <path>` + bytes/`new file`,
  `diff`/`patch`/`replace` file counts), and `simple` render mode now keeps that
  meta line so edit entries never look blank (only the diff body is hidden).
  `DiffBlock` gains a `useColor` fallback: terminals that strip background
  escapes (`NO_COLOR=1`, plain xterm) now get bright green/red bold markers with
  default foreground text instead of an invisible line. New
  `diff-block-render.test.ts` (7 tests); `tool-format` / `tool-entry-render`
  suites extended.

- **`/sdd` — a user-stopped run is reported as `stopped`, not `paused`.** A
  stopped run was projected with board status `paused` (the resumable, still-live
  state), so every surface treated it as active forever — the WebUI Destroy
  orchestration waited for an `!active` that never came, and the
  Clean/Rollback/Destroy controls (gated on `!active`) never appeared. A distinct
  terminal `stopped` status is now returned by `resolveStatus` for a finished +
  stop-requested run and threaded through the WebUI store/theme and the TUI
  overlay, so the post-run lifecycle controls apply and the
  auto-stop→destroy handoff completes.

- **`cli` / `webui` — browser preference changes persist across restarts.**
  `wrongstack --webui` previously lost browser-side changes to reasoning
  mode/effort/preserve, cache TTL, context mode, token-saving tier,
  `max-concurrent`, title animation, and the active provider/model on restart —
  only the standalone `wstackui` server persisted them. Both surfaces now write
  the same canonical keys to `config.json`.

### Changed — versions

- **All workspace packages aligned to 0.275.0**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`,
  `@wrongstack/acp`, `@wrongstack/bench`, and the umbrella `apps/wrongstack`.
  The marketing site (`website/`) is aligned in lockstep.

### Closed — `before-release.md`

- **P1 (4/4 fixed):** write bypass → `readFiles`/`writtenFiles` split · bash
  timeout cleanup → `cleanup()` method · bash backpressure → upper-bound
  tests · headless deadlock → `listenerCount` guard.
- **P2 (9/9 fixed):** structured side-effect recording → 4-phase
  implementation (SideEffect type, bash/install/fetch wiring, `/diag`
  timeline) · error classification → `ToolValidationError` subclass ·
  pipeline swallow → structured warning logging · schema recursion → depth
  limit (64) · readFiles separation (covered by P1 #1) · kill-guard paths →
  broadened to any shell executable · kill-guard docs → "Known bypasses"
  section · YOLO destructive → 88-case test suite · secret redaction →
  36-case test suite.
- **P3 (11 fixed, 2 won't-fix):** sentinel dedup, cross-field `validate()`,
  LRU cache, `FetchError`, `PreToolUse` skip, atomic write on Windows,
  `Tool.serialize()`, progress head buffer, circuit breaker cleanup, PID
  reuse, platform filter. Won't-fix: `#15` (tool guards break direct
  callers), `#26` (reverse-diff too broad).

## [0.274.0] — 2026-06-27

> The **multi-file diff rendering, settings picker, and per-iteration
> performance** release. The TUI now renders multi-file tool outputs (`replace` /
> `diff` / `patch` / `write`) as one **DiffFileBlock per file** with an
> independently-capped preview and a configurable summary footer, plus an
> 18-chord **settings picker** (`Ctrl` / `Alt` / `Alt+Shift`) with a live fuzzy
> filter and two new `/settings` inline commands. A per-iteration performance
> pass cuts redundant serialization, blocking disk writes, and full-history token
> re-walks on the agent-loop hot path, memoizes the TUI history and tool-entry
> formatting, and decomposes the 2,095-line `session-store.ts` into focused
> modules. All workspace packages and the marketing site are aligned to `0.274.0`
> in lockstep. Additive only — no breaking changes.

### Added

- **`packages/tui` — multi-file diff rendering with per-file DiffFileBlock.**
  Multi-file tool outputs from `replace`, `diff`, `patch`, and `write` (new file)
  now render as one **DiffFileBlock per file** instead of a single combined block.
  Each file's preview is independently capped (12 rows with a `… +N -M hidden`
  footer), and a **summary footer** lists touched files once the count exceeds the
  threshold. Three JSON shapes trigger the split: `replace`
  `{ results: [{ path, diff }] }`, `diff`/`patch` `{ diff, files }`, and `write`
  (new file) synthesizes a `+++ <path>` header. New helpers
  `extractMultiFileDiffs`, `splitGitStyleDiff`, and `formatMultiDiffSummary` in
  `packages/tui/src/components/history/code-block.tsx`. When `diff` / `results[]` /
  `files` is omitted the renderer falls back to the single combined block. Covered
  by `packages/tui/tests/tool-format.test.ts` (8 new cases; 85 total).
  (`0d241db9`)

- **`packages/tui` — 18-chord settings picker + live fuzzy filter.** The settings
  overlay gains 18 navigation chords across three modifier sets — `Ctrl`
  (most-tweaked tools/reasoning/fleet rows), `Alt` (autonomy/UX/context), and
  `Alt+Shift` (logging rows). A live filter bar supports fuzzy subsequence matching
  with relevance ranking and incremental highlighting, and `lastSettingsField` is
  persisted across sessions so the picker re-opens on the row you last visited.
  Surfaced via `SettingsPickerJumpMod` / `SETTINGS_PICKER_JUMP_CHORDS`, documented
  in the help overlay (`?`), and reachable through the new `/settings` slash command
  with name resolution. (`3ce81bc7`)

- **`packages/tui` — `/settings` slash-command family.** `/settings` opens the
  picker; `/settings <chord>` opens it on that row; **`/settings <chord> <value>`**
  sets a value inline without opening the picker (validates all 36 fields across
  boolean / enum / preset / text types via `resolveSettingsFieldValue`).
  **`/settings-get`** with no args prints a section-grouped summary of all 36
  settings (`formatAllSettingsSummary`); with a chord it shows one value. New
  exports: `resolveSettingsFieldValue`, `SETTINGS_FIELD_LABELS`,
  `SettingsPickerPatch`, `SETTINGS_SECTIONS`. 38 new tests in
  `settings-value-set.test.ts`. (`e599b50a`, `c2239835`)

### Changed

- **`packages/core` — `session-store.ts` decomposition.** The 2,095-line
  `session-store.ts` is split into three focused, independently-testable modules:
  `session-store.ts` (1,354 L — `DefaultSessionStore`: read / list / index /
  delete / prune), `file-session-writer.ts` (756 L — `FileSessionWriter`: append /
  flush / close / checkpoint / truncate), and `session-helpers.ts` (19 L — shared
  `userInputTitle`). Architecture boundary tests still pass (716/716); all storage
  tests pass (717/717). Pure refactor — no behaviour change. (`e0cb827f`)

- **`packages/tui` — multi-file diff summary threshold is user-configurable.** The
  summary-footer appearance threshold is now tunable via the settings picker
  (Settings → Tools → "Multi-diff summary", presets `[3, 5, 8, 10, 15, 0]`, default
  5, `0` suppresses) and referenced from the help overlay. `formatMultiDiffSummary`
  takes an explicit threshold; `0` suppresses, a positive number sets the cutoff,
  and the negative sentinel (the `undefined ?? -1` in `Entry`) means "use default".
  The hard-coded `MULTI_DIFF_SUMMARY_THRESHOLD` constant remains the default
  fallback.

### Performance

- **`packages/core/src/execution/tool-executor.ts` — skip `JSON.stringify` for empty
  capabilities.** Most tools declare no dangerous capabilities; the executor now
  skips the per-call serialization for the common case. (`15d017b1`)

- **`packages/core/src/core/agent-loop.ts` — fire-and-forget in-flight marker.**
  `writeInFlightMarker` no longer `await`s a disk write on every iteration — it is
  fire-and-forget, unblocking the iteration loop. (`02670b0f`)

- **`packages/core/src/core/agent-loop.ts` — cached system + tools token overhead.**
  System-prompt and tool-definition token counts are now cached by reference
  identity (they change rarely — `/model`, mode switch, MCP connect). A new
  `systemAndToolsOverhead()` helper backs `stashRequestTokens` as a pre-flight
  side-effect and the cold-start path. (`02670b0f`)

- **`packages/core/src/core/agent-loop.ts` — incremental delta token estimation.**
  When tool results append, context pressure is recomputed by summing only the
  newly appended message tokens plus the cached overhead — O(new_msgs) instead of
  re-walking the full message history O(all_msgs). (`02670b0f`)

- **`packages/tui` — memoized History + tool-entry formatting.** `History` and
  `ScrollableHistory` are wrapped in `React.memo`, so keystrokes in the input
  buffer no longer trigger a full history subtree re-render. In `entry.tsx`,
  `formatToolOutput` / `extractDiffPreview` / `extractMultiFileDiffs` are wrapped in
  `useMemo`, avoiding re-parsing tool output on every `autoSubmitCountdown` tick.
  (`dccb5447`, `4140dcfd`)

- **`packages/core/src/storage` — session filters pushed into the cached index.**
  New `DefaultSessionStore.listFiltered(criteria)` filters from the **cached session
  index** before sorting/slicing instead of fetching ~1000 sessions and linearly
  scanning. `DefaultSessionReader.query()` / `.search()` duck-type it with a
  graceful fallback for non-`DefaultSessionStore` implementations. Shared
  `matchesSessionFilter()` helper exported from `session-store`. (`7bda2bfc`)

- **`packages/tools/src/codebase-index` — efficiency bundle.** Added
  `idx_s_file_fk` and `idx_s_lang_kind` compound indexes (fixes slow delete paths
  and lang+kind filtered searches); the Python parser now receives content via
  **stdin** instead of reopening the file (one fewer disk read per Python file);
  `parse.py` is written **once per process** (cached `_cachedScriptPath`) instead
  of per file; and stale-file detection replaced a per-file `fs.stat()` loop with
  O(1) Set-membership lookup against discovered files. (`7bda2bfc`)

### Changed — versions

- **All workspace packages aligned to 0.274.0**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`,
  `@wrongstack/acp`, and `@wrongstack/bench`. The marketing site (`website/`)
  is aligned in lockstep.

## [0.273.0] — 2026-06-25

> The **Spec-Driven Development "never stuck, never explode"** release. It turns
> `/sdd parallel` from a fire-and-forget fan-out into a fully observable,
> self-healing, dependency-driven multi-agent run: a live kanban/DAG board on every
> surface (CLI · TUI · WebUI), a continuous dependency scheduler, per-task and
> per-run model + fallback selection, a verification/merge completion gate, a Brain
> supervisor that reassigns/splits/escalates exhausted tasks, an interactive
> "start SDD from the WebUI" wizard, interactive Ctrl+C stop, and a full project
> lifecycle (`clean` / `rollback` / `destroy`). Outside SDD it adds per-tool
> description-detail control (`/tool`), catalog model-visibility controls
> (`wstack models hide/show/hidden/reset`), and an event-driven Shadow Agent
> fleet monitor (`/shadow`). All workspace packages and the marketing site are
> aligned to `0.273.0` in lockstep. Additive only — no breaking changes.

### Added

- **`packages/core/src/sdd` + CLI/TUI/WebUI — live multi-agent SDD board.** The real
  `/sdd parallel` run (`SddParallelRun` + `DefaultMultiAgentCoordinator`) is now fully
  observable. New `TaskTracker.subscribe()`/`notifyChange` primitive feeds an
  `SddBoardProjector` that throttles `sdd.run.*` / `sdd.task.*` / `sdd.wave` /
  `sdd.deadlock` events into a persisted `SddBoardSnapshot` (topological columns, short
  ids, dependency refs, live agent + worktree badges, activity feed). Surfaced as a
  WebUI **Live Board** (`SddBoardView` — animated React-Flow DAG, kanban toggle, task
  drawer, activity feed) on both servers, and a TUI overlay (**Ctrl+B**). Each task runs
  in its own git worktree with success→squash-merge / retry→discard, plus orphan reset,
  deadlock recovery, and wall-clock/round backstops.

- **`packages/core/src/sdd` — start an SDD project from the WebUI (wizard).** New
  `SddInterviewDriver` (headless wrapper around `AISpecBuilder`) drives an interactive
  Q&A spec wizard — goal → questions → spec → task graph → Start Run → live board — over
  dedicated `sdd.spec.*` / `sdd.run.start` WS messages on both WebUI servers. Real
  multi-agent execution is provided by a new `makeLightSubagentFactory` (runtime) so the
  WebUI runs a real fleet without depending on the CLI `MultiAgentHost`. Run setup was
  extracted into `core/sdd/start-sdd-run.ts` (`startSddRun`), now shared by the CLI and
  both WebUI servers.

- **`packages/core/src/sdd` — continuous dependency-driven scheduler.** `SddParallelRun.run()`
  moved from a wave-barrier (whole batch must finish before the next) to a continuous
  dispatcher: a fast task's dependents start the moment their deps are satisfied,
  independents run in parallel, and chains run in order. Real `dependsOn` is now captured
  end-to-end (spec prompt asks for `id` + `dependsOn`; a two-pass resolver wires the
  graph; `TaskGenerator` adds default tests/docs→feature edges). New
  `TaskTracker.addDependency` (cycle-guarded), `removeNode`, and `patchMetadata`.

- **`packages/core` + CLI/WebUI — per-task and per-run model, provider & fallback
  selection.** A run can set a default model/provider/fallback chain, and any task can
  override its worker model. Threaded through `startSddRun`, the projector, and the board
  snapshot; controllable via WS (`set_task_model` / `set_task_fallbacks`) and the WebUI
  `ModelPicker` + `FallbackEditor` (run-config popover, per-task drawer row, and a global
  fallback editor in WebUI settings). `createFallbackModelExtension` / `parseModelRef`
  moved `cli → core` and are wired per-worker in the runtime light factory.

- **`packages/core/src/sdd` — never-stuck/explode robustness layer (PR #112).** A
  completion gate verifies a worker "success" (optional `verifyTask`, runs in the task
  cwd) before mark-completed and before merge; conflicted worktrees gate completion on a
  clean merge (`integrateWorktree`, optional `conflictResolver`); a Brain `SddSupervisor`
  is consulted only when retries are exhausted and maps a decision to
  retry / reassign(model) / split / fail; and `splitTask` breaks a stuck task into
  dependency-rewired leaves. New events: `sdd.task.verification_failed` / `conflict` /
  `split` and `sdd.supervisor.decision`. New env opt-ins:
  `WRONGSTACK_SDD_VERIFY_FROM_ACCEPTANCE=1` (derive a `verificationCommand` from an
  acceptance criterion) and `WRONGSTACK_SDD_CONFLICT_RESOLVER=prefer-incoming|prefer-base|llm`
  (a resolver-landed merge is re-verified and reverted on regression). New slash commands
  `/sdd split <id> <A ; B>` and `/sdd retry-failed`.

- **`packages/core/src/worktree` + CLI/WebUI/TUI — full SDD run lifecycle.** New
  WorktreeManager primitives `currentBase()`, `cleanupAllManaged()`, and
  `revertCommits()` (history-preserving `git revert`, dirty-tree guard) back a full
  project lifecycle: `/sdd clean` (force-remove managed worktrees + branches),
  `/sdd rollback` (revert each squash-merge commit recorded in `mergedCommits[]` on the
  board snapshot), and `/sdd destroy` (clean worktrees + delete specs / task-graphs /
  session / boards). Post-run disk helpers live in the new `core/sdd/sdd-lifecycle.ts`.
  Surfaced on all three surfaces — WebUI Clean/Rollback buttons (when no active run) and
  TUI board-overlay keys (`c` clean / `z` rollback).

- **`packages/cli` — `/tool <name> simple|extend` per-tool description detail.** Tools
  default to `desc:extend` (full description); `desc:simple` switches a tool to a shorter
  1–2 line description to trim prompt overhead. Modes are applied at boot via
  `applyToolDescriptionModes` and shown in `/tools` output. Reference in
  `docs/slash/tool.md`.

- **`packages/cli` — catalog model-visibility controls.** New
  `wstack models hide|show|hidden|reset <id>` commands curate which catalog models appear
  in pickers and listings. A shared `visibleModelIds()` helper (when `cfg.models` is set
  it is the allowlist, otherwise the full catalog is visible) is applied across the CLI
  picker, provider-helpers, and subcommands, so hidden models never surface in interactive
  selection or `wstack models` output.

- **`packages/core` + CLI — event-driven Shadow Agent fleet monitor (`/shadow`).** The
  Shadow Agent was refactored from a periodic heartbeat to an event-driven one-shot pass:
  it monitors work depth via `agent.run.*` / `subagent.task.*`, tracks every fleet agent
  and its current task, detects loops and spike tasks, and can `hoop` a runaway agent
  (stop + notify). `/shadow start|stop|status|hoop|model|interval` manages its lifecycle,
  now tracked across host auto-start and the slash-command flow.

### Changed

- **`packages/core/src/sdd/sdd-parallel-run.ts` — subagent timeout model.** Workers no
  longer get a hard 5-minute wall-clock `timeoutMs` that hard-killed productive tasks
  (→ `budget_timeout`). The default is now an activity-resetting idle reaper
  (`idleTimeoutMs`, 600s); `taskTimeoutMs` is opt-in. Default `parallelSlots` 4→2 (for
  worktree manageability) and `maxRetries` 2→3. A bounded end-of-run failed-task sweep
  (`maxFailedRetrySweeps`) plus `retryAllFailed()` / `/sdd retry-failed` recover stragglers,
  and failed worktrees are released (no pile-up).

- **WebUI SDD surfaces — light-theme support + shared design system.** The SDD wizard and
  board surfaces were converted from a hardcoded dark palette to theme tokens (readable in
  light mode); the theme-aware `ModelPicker` / `FallbackEditor` follow suit. A single
  `packages/webui/src/lib/sdd-theme.ts` is now the source of truth for SDD status /
  priority / agent colors / feed icons consumed by all SDD surfaces.

### Fixed

- **`packages/core/src/sdd/sdd-parallel-run.ts` — dropped dependencies & silent
  unmerged tasks.** Two latent data bugs: agent task JSON carried no `dependsOn` (so the
  scheduler saw an edgeless graph and slot-filled naively), and `resolveWorktrees` ignored
  the `merge()` result — silently leaving conflicted tasks marked "completed" but never
  merged. Both are closed by the dependency capture path and the merge-gated
  `integrateWorktree`.

- **`packages/cli` + TUI — `/sdd parallel` was unstoppable mid-run.** A live parallel run
  blocked the prompt (the slash dispatch awaited the whole run) and the SIGINT handlers
  only stopped the autonomy engines, never the SDD coordinator. A `getSddRun` getter is
  now threaded `cli-main → execution → repl / run-tui → app` so the first Ctrl+C calls
  `stop()` on the active run (aborts workers, drains, returns the prompt). The WebUI Stop
  already worked via the cross-process control-file drain.

[Older entries](CHANGELOG.history-007.md)
