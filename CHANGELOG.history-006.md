# Changelog history — Volume 006: 0.260.0 to 0.104.0

[Current changelog](CHANGELOG.md) · [History index](docs/changelog-history.md)

## [0.260.0] — 2026-06-14

> The benchmark, observability & capability-authorization release. Consolidates
> `0.257.1`–`0.260.0` into a single documented entry. Three headlines: a new
> **`@wrongstack/bench`** package + `wstack bench` subcommand that holds the
> harness fixed (system prompt, tools, agent loop) and swaps only the model —
> grading with each suite's own tests (never an LLM judge) and stamping every
> report with a harness fingerprint so leaderboard rows stay comparable. A
> **storage.* EventBus observability** pass that wires every store
> (config-loader, memory-store, session-store, todos, queue, annotations, …) to
> emit typed `storage.read` / `storage.write` / `storage.error` events with
> operation-level granularity. And a **capability-based plugin authorization**
> layer that gates tool mutation (`wrap` / `override` / `unregister`) on
> declared capabilities (P4-6/P4-7/P4-8), plus an allowlist-by-default subagent
> permission policy (fail-closed). Plus WebUI WS-handler extraction, TUI
> countdown refinements, subagent mailbox inline injection, output-standards
> enforcement, and a performance cache for `buildToolUsage`. Additive only; no
> breaking changes. All **16** workspace packages and the marketing site are
> aligned to 0.260.0 in lockstep.

### Added

- **`@wrongstack/bench` — model-independent agentic benchmark harness.** New
  package + `wstack bench` subcommand that hold the harness fixed (system prompt,
  tools, agent loop) and swap only the model, grading with each suite's own tests
  (never an LLM judge) and stamping every report with a harness fingerprint so
  leaderboard rows stay comparable.
  - **Aider polyglot** suite — runs the agent on Exercism exercises in isolated
    workdirs and grades by the exercise's hidden tests (edit-accuracy standard).
  - **SWE-bench Verified** suite — runs the agent on materialized instances,
    extracts a conformant model patch (`git diff`, with held-out tests and harness
    bookkeeping stripped), and exports official-format `predictions.jsonl` for the
    canonical `princeton-nlp/SWE-bench` harness; inline Docker grading is pluggable
    via the `SwebenchExternalGrade` hook.
  - Each `(task × model)` cell runs the real `wstack` binary as a subprocess in an
    isolated `WRONGSTACK_HOME` for true end-to-end harness measurement and crash
    isolation. Reports (`report.md` / `summary.json` / `results.jsonl`) cover
    pass@1, edit-apply %, cost, tokens, p50 iterations/wall, timeout %, and 429s.
  - Docs: [docs/subcommands/bench.md](docs/subcommands/bench.md),
    [packages/bench/README.md](packages/bench/README.md).

- **`storage.*` EventBus observability for all stores.** Every store — config-loader,
  memory-store, session-store, session-recovery store, todos-checkpoint, queue-store,
  annotations-store, prompt-store, goal-store, recovery-lock — now emits typed
  `storage.read` / `storage.write` / `storage.error` events with an `operation` field
  (`load` / `save` / `append` / `delete` / `consolidate` / `evict` / …) and the store's
  `name` / `path` identity. Failures carry the underlying error via `Error.cause`.
  (`packages/core/src/storage/`)

- **Capability-based plugin tool-mutation authorization (P4-6/P4-7/P4-8).** Plugin
  `wrap` / `override` / `unregister` calls are now gated on **declared capabilities**
  in addition to the existing officiality trust tier, so a plugin can only mutate
  tools it is actually authorized for. The capability model is documented in
  `docs/tool-author-guide.md` and `SECURITY.md`.

- **`AutoApprovePermissionPolicy` is allowlist-by-default (fail-closed).** The
  non-interactive subagent policy now approves only an explicit allowlist rather than
  denying a denylist, so newly-added mutating tools (and all `mcp__*` tools) are
  denied to prompt-injected subagents by default instead of slipping through (P4-4).

- **Capability-based destructive gating in `DefaultPermissionPolicy`.** The
  permission policy now classifies tools by capability groups — destructive
  operations (bash, write, edit, replace, patch, exec) require a higher trust bar
  even within auto-approved sessions. YOLO mode's `/yolo destructive` toggle
  controls whether destructive calls auto-approve or still require confirmation.

- **Subagent mail inline injection — all types.** All subagent message types
  (`result`, `ask`, `assign`, `note`, `steer`, `btw`) are now folded into the
  leader's conversation before every step, with per-type action prompts and an
  actionable footer. The system-prompt builder's "Receiving" docs and the Director
  leader prompt were updated accordingly: the leader must "act on subagent mail
  immediately" and subagents are told "mail to leader is always seen even mid-task."
  (`packages/core/src/coordination/mailbox-loop.ts`,
  `packages/core/src/core/system-prompt-builder.ts`,
  `packages/core/src/coordination/director-prompts.ts`)

- **WebUI Fleet Monitor & Agent Monitor sliding sidebars.** Two new sliding panel
  overlays in the WebUI show per-subagent status (Fleet Monitor) and per-agent
  diagnostics (Agent Monitor), giving browser users the same real-time fleet
  visibility the TUI has (`Ctrl+F` / `Ctrl+G`).

- **WebUI WS-handler extraction (P1-1a).** The monolithic `webui-server.ts` WebSocket
  layer was decomposed into focused handler modules:
  - Goal handler, process handler, preferences handler, and remaining general handlers
    extracted into dedicated modules with unit test coverage.
  - Each handler module is independently testable.

### Changed

- **TUI countdown visuals refined.** Three changes to the `/enhance` and `/next`
  countdown UX:
  - **Solid color transitions.** The rainbow `WaveText` was replaced with a solid
    color that transitions cyan (≥20s) → yellow (>10s) → red (≤10s).
    Bold `"⏳ 42s"` with dim suggestion text.
  - **Auto marker on first next-step.** When autonomy mode is `'auto'`, a cyan `⏩`
    marker appears next to the first next-step suggestion, visually indicating that
    step is the one auto-submitted after the countdown.
  - **Word-boundary label formatting.** `truncateLabel` replaced with
    `formatSuggestionLabel` — breaks at word boundaries instead of blindly slicing
    at 30 chars.
  - **Direct `/next` submit.** Suggestions are submitted directly to the agent loop
    instead of being placed into the input field first, fixing a double-submit race.

- **Output-standards conventions enforced fleet-wide.** The `next_steps` system
  prompt conventions were codified and enforced across all skill files and mode
  prompts:
  - **Leader only** — only the top-level session agent (leader) emits `<nextsteps>`.
    Subagents report findings only; the leader aggregates.
  - **Concrete actions only** — items must be directly executable commands or
    prompts. No declarations of intent or manual-review suggestions.
  (`packages/core/skills/output-standards/SKILL.md`,
  `packages/core/skills/output-standards/SKILL.save.md`,
  `packages/core/src/core/modes/default.ts`,
  `packages/core/src/core/modes/brief.ts`,
  `packages/core/src/core/modes/teach.ts`)

### Performance

- **`buildToolUsage()` output cached by reference.** The `DefaultSystemPromptBuilder`
  now caches the rendered tool-usage section and reuses it across system-prompt builds
  when the tool list hasn't changed, saving repeated serialization per turn.

- **WebUI stream-coalescer hardened.** The stream-coalescer's `rAF` loop was hardened
  to recover from stale frame callbacks, correcting false failures under load.

### Fixed

- **OpenAI-compatible providers: `emptyToolCallContent` default changed to
  `'empty_string'`.** The `OpenAICompatibleProvider` wire spec now defaults
  `emptyToolCallContent` to `'empty_string'` instead of `'null'`, matching the
  majority of OpenAI-compatible endpoints that send an empty string alongside
  `tool_calls` rather than `null`. (`packages/providers`)

- **WebUI WS-client connect() hardening.** The `connect()` promise now rejects on
  `onerror` / `onclose` before `onopen`, so WebUI callers no longer block
  indefinitely when the backend is unreachable.

- **Storage observability test alignment.** Storage observability tests across
  the session-store, memory-store, config-loader, and related stores were corrected
  to assert the new typed `storage.*` event contracts.

### Changed — versions

- **All workspace packages aligned to 0.260.0**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`,
  `@wrongstack/acp`, **and `@wrongstack/bench`** (new). The marketing site
  (`website/`) is aligned in lockstep.

## [0.257.0] — 2026-06-14

> The token-saving & resilience release. Consolidates the `0.255`–`0.257` line
> into a single documented entry. Four headlines: a new **token-saving mode**
> (`--token-saving-mode`) that trims the tool belt to 10 Tier-1 tools, compacts
> skill bodies, and lazy-loads MCP behind an `mcp_use` meta-tool to save
> ~4–6K prompt tokens; **automatic model rotation on rate limits** (429/529/5xx)
> with a `/fallback` command and a visible `↻ switched to …` hop line; a new
> **`/interrupt`** command (aliases `/stop`, `/int`) that stops the leader run
> **and** the whole fleet across CLI/TUI/WebUI; and **capability-based plugin
> tool-mutation authorization** with a fail-closed allowlist default. Plus a
> compaction-throughput pass, five new hot-path caches, and a batch of TUI /
> provider / secret-scrubber fixes. Additive only; no breaking changes.

### Added

- **Token-saving mode (`--token-saving-mode` / `features.tokenSavingMode`).** An
  opt-in lean mode that materially shrinks the per-request prompt:
  - **Tier-1 tool belt.** `TIER1_TOOLS` (`@wrongstack/tools`) exposes only the 10
    essential tools — `read`, `write`, `edit`, `bash`, `grep`, `glob`, `diff`,
    `patch`, `json`, `search` — omitting 90+ tools and saving ~4000–6000 tokens
    of tool-definition overhead. `OPTIONAL_TOOLS` is exported alongside for
    callers that want to opt tools back in.
  - **Compact skill bodies.** In token-saving mode the system-prompt builder
    renders only each skill's *Overview + Rules* sections, and skills may ship a
    dedicated `SKILL.save.md` variant that is preferred when the mode is active.
  - **Lazy MCP + `mcp_use` meta-tool.** MCP server tools are no longer expanded
    into the tool list at startup; the model reaches any MCP tool on demand via
    `mcp_use({ server, tool, input })`, keeping the registered tool surface
    bounded regardless of how many MCP servers are connected.
  - **TUI surfacing.** A token-saving toggle in the settings panel, plus a live
    status-bar indicator and registered-tool count that update the moment the
    mode is flipped. (`packages/core/src/boot.ts`,
    `packages/core/src/core/system-prompt-builder.ts`,
    `packages/core/src/tools/mcp-use.ts`, `packages/tools/src/builtin.ts`,
    `packages/tui/src/app.tsx`)

- **Automatic model rotation on rate limits + `/fallback`.** When the primary
  model exhausts its retries on a `429` / `529` / `5xx`, the agent now rotates to
  the next model in a fallback chain instead of failing the turn. The chain is
  always-on with a smart default, inherited by subagents, and configurable via
  the new `/fallback` slash command. A `provider.fallback` event surfaces each
  hop to the user in both the REPL and TUI —
  `↻ rate-limited (429) — switched to <provider/model>` — so the silent switch
  is visible. (`packages/cli/src/fallback-model.ts`,
  `packages/cli/src/slash-commands/fallback.ts`, `docs/slash/fallback.md`)

- **`/interrupt` command (aliases `/stop`, `/int`).** A slash command that aborts
  the in-flight leader run *and* terminates the whole fleet — useful when `Esc`
  is swallowed by a terminal multiplexer or when driving the agent from the
  WebUI. Backed by a new `SlashCommandContext.interruptController.abortLeader`
  channel (slash commands don't hold the `RunController`). Wired across TUI,
  plain REPL, and WebUI; the REPL `Ctrl+C` now also stops running subagents, not
  just the leader. (`packages/cli/src/slash-commands/interrupt.ts`,
  `docs/slash/interrupt.md`)

- **Capability-based plugin tool-mutation authorization.** Plugin `wrap` /
  `override` / `unregister` calls are now gated on declared capabilities in
  addition to the existing officiality trust tier, so a plugin can only mutate
  tools it is actually authorized for. The capability model is documented in
  `docs/tool-author-guide.md` and `SECURITY.md`.
  (`packages/core` plugin/tool-registry, P4-6/P4-7/P4-8)

### Changed

- **Compaction throughput optimization.** Compaction now reuses a pre-computed
  per-message token estimate instead of re-walking content blocks, cutting the
  per-cycle cost of the `contextWindow` pipeline. The WebUI pairs this with a new
  **sliding compaction drawer** that surfaces compaction activity without
  stealing chat space. (`feat(core,webui)` — `305a8d07`)

- **`AutoApprovePermissionPolicy` is allowlist-by-default (fail-closed).** The
  non-interactive subagent policy now approves only an explicit allowlist rather
  than denying a denylist, so newly-added mutating tools are denied to
  prompt-injected subagents by default instead of slipping through.

- **Build hygiene.** The `esbuild` override moved to the workspace root and the
  stale Biome overrides were cleaned up, so the dependency graph and lint config
  are consistent across packages.

### Performance

- **Five new hot-path caches** eliminate repeated work per agent iteration:
  - `DefaultPermissionPolicy.evaluate()` memoizes its verdict per
    (tool, signature) so repeated permission checks are O(1).
  - `ToolRegistry.list()` returns a version-counter snapshot instead of
    rebuilding the array when nothing changed.
  - `buildToolUsage()` output is cached by reference between unchanged builds.
  - The online-agents list in the system-prompt builder is cached by array
    reference so an unchanged roster doesn't re-serialize.
  - The secret scrubber's quick anchor pre-scan short-circuits the regex passes
    when no credential substring is present (the vast majority of tool outputs).
- **Four additional agent-loop / provider bottlenecks** removed in the same
  sweep (`perf(core,providers)` — `a008c66f`).

### Fixed

- **Secret scrubber dropped `bearer_token` and `high_entropy_env`.** The
  combined-regex refactor miscounted patterns (`slice(0,16)` / `PATTERNS[15]`),
  silently skipping bearer-token and high-entropy-env redaction and pointing the
  high-entropy pass at the redis-URI regex. The split is now derived by pattern
  *type* (`filter`/`find`) so a pattern can't be dropped by an off-by-one, and
  `scrubObject` recurses into **all** values — secrets under arbitrary keys
  (`url`, `authorization`, nested objects) were previously broadcast unscrubbed.
  (`packages/core/src/security/secret-scrubber.ts`)

- **OpenAI-compatible providers: allow `null` message content.** `OpenAIMessage`
  now accepts `content: null` (via `emptyToolCallContent: 'null'`), matching the
  providers that send a null content field alongside `tool_calls` instead of an
  empty string. (`packages/providers`)

- **TUI rendering.** Chat messages render full-width instead of leaving a ragged
  right margin; markdown tables and box-drawing characters now render against a
  transparent background instead of carrying the message-panel fill color; and
  the statusline `working_dir` hidden-item unions were made consistent (which
  also unblocked the `tui` DTS build and `cli` typecheck).

### Changed — versions

- **All workspace packages aligned to 0.257.0**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`, and
  `@wrongstack/acp`. The marketing site (`website/`) is aligned in lockstep.

## [0.254.0] — 2026-06-12

> Release preparation. Version consolidation and housekeeping: cleaned
> temporary/debug files from the repo root, aligned all workspace
> packages and the marketing site to the same version, and updated
> dependencies across the monorepo.

### Changed

- **Version alignment.** All 16 workspace packages and the marketing site
  (`website/`) aligned to `0.254.0` in lockstep.

### Removed

- **Temporary debug files.** Removed `check-deps.cjs`, `find_broadcast.js`,
  `find-vite.cjs`, `find-vite.js`, `ideas.md`, `refactor_plan.md`,
  `report.md`, and `llms.txt` from the repository root.

## [0.250.0] — 2026-06-12

> The hot-path performance release. Seven targeted optimizations eliminate
> redundant CPU work, allocations, and TUI re-renders in the agent loop,
> token estimation, compaction, and markdown rendering paths. Benchmarked
> at 59.5× estimation speedup @ 400 messages and 15.3× parseInline speedup
> on cache-warm TUI re-renders. No breaking changes; additive barrel exports
> only.

### Changed

- **Token estimation cache.** `_estTokens` pre-computed per-message field
  eliminates the O(n·m) content-block walk on every `estimateMessageTokens`
  and `estimateRequestTokens` call. Computed once at message-append time via
  `ConversationState.appendMessage()` / `replaceMessages()`; checked by both
  the typed and untyped estimation paths. Cached time flat at ~0.006ms
  regardless of message count (was 0.369ms @ 400 messages).
  (`packages/core/src/types/messages.ts`,
  `packages/core/src/core/conversation-state.ts`,
  `packages/core/src/utils/token-estimate.ts`)

- **Tool definition token pre-computation.** `estimateToolDefTokens` result
  cached on `Tool._estDefTokens` by `ToolRegistry` at registration time,
  eliminating 50+ `JSON.stringify(tool.inputSchema)` calls per estimation
  invocation. Recomputed on `wrap()` since wrappers may change metadata.
  (`packages/core/src/types/tool.ts`,
  `packages/core/src/registry/tool-registry.ts`)

- **`eliseOldToolResults` early-exit scan.** Lightweight scan for oversized
  tool results before allocating a full message-array copy. Most compaction
  passes find nothing to elide (threshold >2000 tokens); skipping the
  allocation avoids ~200 object allocations per idle compaction cycle.
  (`packages/core/src/execution/compaction-core.ts`)

- **`parseInline()` memoization.** 5000-entry LRU cache on the markdown
  inline parser eliminates redundant char-by-char parsing on TUI re-renders.
  Typical assistant responses have ~67% line duplication; warm cache hits
  resolve in ~11ns (essentially `Map.get`).
  (`packages/tui/src/markdown.tsx`)

- **Polling consolidation.** Merged the todos-poll (2s) and status-bar
  stale-guard (2s) into a single `setInterval` tick, eliminating one
  React re-render per cycle when both values change after an agent turn.
  (`packages/tui/src/app.tsx`)

- **`buildActivePlan` mtime cache.** `DefaultSystemPromptBuilder` now stats
  the plan file before reading — plans change at human pace, not on every
  iteration. Avoids `fs.readFile` + `JSON.parse` on every system-prompt build.
  (`packages/core/src/core/system-prompt-builder.ts`)

- **`ConversationState.snapshot()` shallow-freeze.** Replaced recursive
  `deepFreeze` (O(n·m·d) freeze calls) with inline `Object.freeze` on the
  wrapper + 3 content arrays (4 calls total). Removed 12-line unused utility.
  (`packages/core/src/core/conversation-state.ts`)

### Fixed

- **`AutoCompactionMiddleware` estimator cache bypass.** Custom estimators
  passed to the middleware are now called fresh on every invocation — the
  `_cachedTokens`/`_cachedMsgCount` cache only applies to the deterministic
  `estimateRequestTokensCalibrated` path. Fixes 3 test failures where the
  cache returned stale values from mutable estimator closures.
  (`packages/core/src/execution/auto-compaction-middleware.ts`)

### Added

- **`pnpm bench:perf`** benchmark script. Runs three micro-benchmarks
  (token estimation cache, `parseInline` memoization, `eliseOldToolResults`
  early-exit) against the built dist. 500 iterations, 50 warmup.
  (`scripts/bench.mjs`, `package.json`)

- **Barrel exports.** `computeMessageTokens` and `eliseOldToolResults`
  added to `@wrongstack/core`; `parseInline` added to `@wrongstack/tui`.
  (`packages/core/src/utils/index.ts`, `packages/core/src/index.ts`,
  `packages/tui/src/index.ts`)

## [0.166.1] - 2026-06-09

> The WebUI-fleet & slash-command-polish release. Consolidates the
> `0.148.2`–`0.156.0` line into a single documented release. The headlines are
> a new **`/delegate` slash command** for handing work to specialized subagents,
> a redesigned **WebUI FleetPanel** with clickable agent cards and detail
> overlays, **live subagent output streaming** in the TUI AgentDetail overlay,
> **`/next` and `/suggest` slash commands** with clickable next-step buttons in
> both WebUI and TUI, a new **Playwright browser automation agent** joining the
> fleet roster, and a **slash-command refactoring pass** that standardises
> subcommand parsing across the CLI. Additive only; no breaking changes.

### Added

- **`/delegate` slash command.** A new `Agent`-category slash command hands a
  discrete piece of work to a dedicated subagent and waits for its result. The
  subagent runs with its own context, its own LLM call, and its own budget —
  useful for self-contained tasks that would otherwise blow up the leader's
  context. Supports both roster roles (`bug-hunter`, `security-scanner`, …) and
  free-form name-based delegates. (`packages/cli/src/slash-commands/delegate.ts`,
  `docs/slash/delegate.md`)

- **`/next` and `/suggest` slash commands.** Two new `Run`-category commands
  surface AI-suggested next actions after a task completes. `/next` runs the
  first suggestion immediately through a `delegate` call; `/suggest` lists
  available suggestions as clickable buttons in the WebUI and as a dedicated
  panel in the TUI assistant messages. Both commands read from the session's
  active context and the task/todo state.

- **Playwright browser automation agent.** A new fleet role and MCP server
  preset let the Director spawn subagents that drive a headless Chromium browser
  via Playwright — useful for end-to-end testing, visual regression checks, and
  scraping workflows that need JavaScript execution.

- **Live subagent output stream in AgentDetail overlay.** The TUI agent detail
  panel now renders a live streaming tail of the subagent's text output and tool
  calls, updated in real time as events arrive from the FleetBus. A
  copy-to-clipboard button captures the subagent's final output on task
  completion, and the streaming buffer is larger for smoother rendering.

- **WebUI FleetPanel redesigned.** Subagent cards in the FleetPanel are now
  clickable — clicking opens a detail overlay showing the agent's full status,
  current tool, iteration/tool counts, and live output stream. A new **Agents
  tab** in the sidebar lists all spawned agents as a compact clickable list.

- **Clickable header chips.** Every header chip in the WebUI (Fleet, Process,
  Checkpoint Timeline, Phase) now scrolls to its corresponding panel on click —
  no more hunting through the sidebar to find the right instrument.

- **`/resume` renamed to `/sessions`.** The command now surfaces a richer
  session list with metadata (provider, model, token count, duration, outcome)
  instead of just a prompt for a session ID. The old `/resume` name is preserved
  as an alias for backward compatibility.

- **SessionStore, MemoryStore, ModeStore wired to WebUI via CLI.** The WebUI
  backend now receives the session store, memory store, and mode store from the
  CLI host, so the WebUI can browse past sessions, search memory, and switch
  modes without a separate backend process.

### Changed

- **Slash command subcommand parsing standardised.** A new `parseSubcommand`
  helper in `@wrongstack/cli` provides a consistent pattern for slash commands
  with sub-actions (list/add/remove/enable/disable/…). Commands migrated:
  `collab`, `settings`, `models`, `autophase`. An `unknownSubcommand` helper
  produces a standardised error message with available subcommands.

- **Core user-facing strings generalised.** Hardcoded brand references across
  the WebUI, TUI, and CLI were replaced with configurable placeholders, making
  the codebase more adaptable and reducing the number of strings that need
  manual updating on each release.

- **`noOpVault` deduplicated to `@wrongstack/core`.** The no-op secret vault
  helper was duplicated across CLI helpers and inline objects in several
  execution paths; it now lives in one place at
  `@wrongstack/core/defaults/no-op-vault`.

- **WebUI TodosPanel improved.** The sidebar todos panel now supports sorting
  controls and a collapsible completed section, making it easier to scan
  in-progress work in long task lists.

- **Collab debug noise suppressed.** Verbose `collab.*` message logging in the
  CLI WebUI server was downgraded to DEBUG level so it no longer spams the
  console during normal multi-agent sessions.

### Fixed

- **ProcessMonitor and CheckpointTimeline overlays now open with one click.**
  Previously both overlays required a double-click to activate; they now
  respond on the first click, matching the other panel activation behaviour.

### Docs

- **Slash command documentation expanded.** New reference pages for `/delegate`,
  `/next`, `/suggest`, `/prune`, `/suggest` (suggestions), `/auth`, `/tasks`,
  and `/modelcaps`. Existing pages for fleet, MCP, sessions, yolo, and
  spawn-agents updated with current behaviour. The "Adding a core slash
  command" contributor guide was expanded with concrete examples and the
  `parseSubcommand` pattern.

### Changed — versions

- **All workspace packages aligned to 0.166.1**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`, and
  `@wrongstack/acp`. The marketing site (`website/`) is aligned in lockstep.

## [0.148.0] - 2026-06-09

> The developer-experience & release-consolidation release. Ships a **`/dev`
> slash command** for running shell commands from the chat without LLM
> involvement, fixes a **vitest fallback** in the `test` tool, and consolidates
> ~30 intermediate version bumps (0.118.1 → 0.148.0) into a single documented
> release line. All 15 workspace packages and the marketing site are aligned to
> 0.148.0 in lockstep. Additive only; no breaking changes.

### Added

- **`/dev` slash command — run shell commands from chat.** A new `Run`-category
  slash command executes arbitrary shell commands from the chat input and
  displays the output as a display-only history entry. The LLM does not see the
  result — this is a developer convenience shortcut, not a tool invocation.
  Commands run in the current working directory, timeout after 60 s, and cap
  output at 500 lines. Built on `node:child_process.exec` with `shell: true`.
  (`packages/cli/src/slash-commands/dev.ts`, `docs/slash/dev.md`)

### Fixed

- **`test` tool: fall back to vitest when no config file is detected.** When
  `runner: 'auto'` is specified and `detectRunner()` finds no config file
  (`vitest.config.ts`, `jest.config.js`, `.mocharc.json`), the tool now falls
  back to `'vitest'` as the default runner instead of returning `'none'`. This
  matches the test's stated expectation ("falls back to vitest when no config
  file found") and the project's convention of vitest as the primary test
  runner. (`packages/tools/src/test.ts`)

### Changed — versions

- **All workspace packages aligned to 0.148.0**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`, and
  `@wrongstack/acp`. The marketing site (`website/`) is aligned in lockstep.

## [0.118.1] - 2026-06-08

> The test-suite maintenance release. Aligns the agent-catalog test assertions with
> the current 47-role fleet roster (updated from 43), ensuring `pnpm release:check`
> passes cleanly. All other behavior is unchanged. Additive only; no breaking changes.

### Fixed - Test suite

- **Agent catalog count assertions corrected.** `agent-catalog.test.ts` and
  `dispatcher.test.ts` now assert `47` catalog agents instead of `43`, matching
  the current `ALL_AGENT_DEFINITIONS.length` and `FLEET_ROSTER` size.

### Changed - versions

- **All workspace packages aligned to 0.118.1**: `wrongstack`, `@wrongstack/cli`,
  `@wrongstack/core`, `@wrongstack/mcp`, `@wrongstack/plug-lsp`,
  `@wrongstack/plugins`, `@wrongstack/providers`, `@wrongstack/runtime`,
  `@wrongstack/skills`, `@wrongstack/telegram`, `@wrongstack/tools`,
  `@wrongstack/tui`, `@wrongstack/webui`, and `@wrongstack/acp`.

## [0.109.1] - 2026-06-08

> The TUI monitor-control & goal-path cleanup release. Consolidates the
> `0.108.0`-`0.109.1` line into one documented entry: monitor overlays keep the
> chat input alive without losing F-key/Esc handling, the F9 goal panel now reads
> the same canonical goal file as `/goal` and the autonomy engines, code blocks
> stop wrapping their borders, and the Windows build script resolves package
> binaries reliably. Additive only; no breaking changes.

### Fixed - TUI monitor input handling

- **Hidden input mode.** The TUI `Input` component can now render as a
  constant-height placeholder while keeping both keyboard listeners mounted.
  This keeps F-key and Esc routing alive while modal panels occupy the bottom
  region.

- **Monitor overlays stay controllable.** Fleet, agents, worktree, todos, queue,
  and goal panels keep the chat input live underneath them. The process list
  remains modal because its kill actions own single-key shortcuts.

- **No double-toggle on Esc.** Worktree and AutoPhase phase monitors now own
  their own Esc handling instead of being toggled twice by the central router.

- **Agents monitor no longer captures `j`/`k`.** Navigation is arrow-key only so
  typing into the live chat input under the panel does not get swallowed.

### Fixed - Goal persistence and autonomy

- **Single canonical goal path.** `goalFilePath(projectRoot)` now delegates to
  `resolveWstackPaths({ projectRoot }).projectGoal`, so `/goal`, the eternal and
  parallel autonomy engines, the CLI, and the TUI F9 panel all read/write the
  same per-project `~/.wrongstack/projects/<slug>/goal.json`.

- **F9 goal panel refresh.** The TUI refreshes goal state on open and while the
  panel stays open, so goals created mid-session and progress updates from
  autonomy loops appear without restarting the TUI.

- **Goal-store tests updated.** Tests now assert that the goal file path matches
  `resolveWstackPaths().projectGoal` instead of the old standalone hash
  directory.

### Fixed - Rendering and build

- **Code block width clamping.** TUI code blocks now use an explicit frame width
  so bordered boxes do not overflow and wrap the right border into the next line.

- **Build script PATH hardening.** `scripts/build.mjs` prepends root and
  package-local `node_modules/.bin` directories before spawning package builds,
  improving `tsup`/`tsc` resolution under `cmd.exe` on Windows.

### Changed - versions

- **All published workspace packages and the marketing site are aligned to
  0.109.1**: `wrongstack`, `@wrongstack/cli`, `@wrongstack/core`,
  `@wrongstack/mcp`, `@wrongstack/plug-lsp`, `@wrongstack/plugins`,
  `@wrongstack/providers`, `@wrongstack/runtime`, `@wrongstack/skills`,
  `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`,
  `@wrongstack/webui`, and `@wrongstack/acp`.

## [0.107.2] - 2026-06-08

> The WebUI operations & terminal-polish release. Consolidates the
> `0.104.1`-`0.107.2` line into a documented release: the WebUI gains live
> goal, process, checkpoint, autonomy, and preference surfaces; AutoPhase and
> phase monitoring are easier to scan; and the TUI gets safer markdown table
> wrapping plus assistant-body width fixes. Additive only; no breaking changes.

### Added - WebUI operations surfaces

- **Goal panel.** The WebUI now polls `goal.json` through the WebSocket backend
  and renders the active goal, refined/original text, deliverable checklist,
  progress, trend, recent journal entries, and lifecycle state in a collapsible
  panel.

- **Process monitor.** A new WebUI process overlay lists running tool processes,
  shows active counts, marks protected processes, and exposes kill / kill-all
  actions through `process.list`, `process.kill`, and `process.killAll` messages.

- **Checkpoint timeline.** The WebUI can list session checkpoints and request a
  rewind to a previous checkpoint through `session.checkpoints` and
  `session.rewind`, giving long sessions a visible recovery path.

- **Autonomy picker.** The WebUI gets a compact mode picker for `off`, `suggest`,
  `auto`, `eternal`, and `eternal-parallel`, keeping autonomy state visible and
  switchable without typing slash commands.

- **Local preference controls.** Settings now include reusable slider/select
  controls and local preference storage for UI-level behavior.

### Changed - WebUI and AutoPhase

- **AutoPhase view refinement.** The AutoPhase view, phase agents monitor,
  phase panel, task board, worktree lanes, sidebar wiring, and WebSocket
  handlers were tightened so fleet/phase state is easier to read while work is
  running.

- **WebUI server endpoints.** The WebUI backend now handles goal, process,
  checkpoint, and preference-related WebSocket messages alongside the existing
  agent/session stream.

- **Browser launch behavior.** The WebUI server open-browser helper was hardened
  so starting the standalone UI is more predictable across environments.

### Fixed - TUI rendering

- **Markdown table width handling.** TUI markdown tables now use separator
  widths as minimums, measure visible inline-marker width correctly, and wrap
  long cells instead of blowing past the terminal width.

- **Assistant body width.** Assistant history rendering now gives message bodies
  a more stable width, reducing awkward wrapping in narrow terminals.

- **Live activity strip/process registry polish.** Running-process and activity
  display paths were tightened so live status is less noisy while tools execute.

### Changed - versions

- **All published workspace packages and the marketing site are aligned to
  0.107.2**: `wrongstack`, `@wrongstack/cli`, `@wrongstack/core`,
  `@wrongstack/mcp`, `@wrongstack/plug-lsp`, `@wrongstack/plugins`,
  `@wrongstack/providers`, `@wrongstack/runtime`, `@wrongstack/skills`,
  `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`,
  `@wrongstack/webui`, and `@wrongstack/acp`.

## [0.104.0] - 2026-06-08

> The autonomy-control & release-realignment release. Consolidates the
> intermediate `0.89.5`-`0.103.2` bumps into the first fully documented
> `0.104.0` line. The headline work is a richer **goal lifecycle** with LLM
> refinement, deliverables, progress estimates, and a TUI **F9 goal panel**;
> a self-driving **AutonomyBrain** for bounded unattended decisions; a modular
> auth manager with an in-session **`/auth` dashboard**; and the previously
> shipped structured task system, `/setmodel` diagnostics, tech-stack validator,
> and humanized Telegram notifications. Additive only; no breaking changes.

### Added - Goal and Autonomy

- **Goal auto-refinement.** `/goal set <text>` now refines the raw mission with
  the active LLM when available, falls back to a heuristic refiner otherwise,
  extracts concrete deliverables, and stores both the original and refined goal
  in `~/.wrongstack/projects/<hash>/goal.json`.

- **Goal progress tracking.** Goals now persist deliverables, progress percent,
  progress notes, progress history, trend state (`accelerating | steady |
  stalling`), lifecycle state (`active | paused | completed | abandoned`), and a
  bounded 500-entry journal for long autonomous runs.

- **TUI F9 goal panel.** A new goal overlay shows the current mission,
  refined/original text, deliverables checklist, progress bar, trend, iteration
  count, lifecycle state, and last task without leaving the TUI.

- **AutonomyBrain.** A dedicated autonomous decision layer evaluates blocked or
  uncertain workflows inside configured risk bounds. It fast-paths common
  cases (deadlocks, exhausted retries, continue/proceed decisions), can ask the
  session LLM for complex decisions, and emits human-readable decision summaries
  for chat history or journals.

### Added - Auth and Model Operations

- **`/auth` slash command.** Active sessions now have a non-blocking credential
  dashboard: `/auth`, `/auth status <provider>`, `/auth open`, and `/auth help`.
  It works in both the plain REPL and Ink TUI and points users to `wstack auth`
  for interactive key management.

- **Modular auth manager.** The old monolithic `auth-menu.ts` is now a
  backward-compatible shim over `auth-menu/` modules (`top-menu`,
  `provider-menu`, `add-provider`, `direct`, shared helpers, and types), making
  provider/key flows smaller and testable.

- **`/setmodel resolve` and `/setmodel doctor`.** `/setmodel resolve <role>`
  explains the exact role -> phase -> `*` -> leader fallback chain, while
  `/setmodel doctor` validates matrix entries, provider availability, API key
  coverage, model names, stale keys, and uncovered roles.

### Added - Task, Fleet, and Telegram

- **Structured `task` tool and `/tasks` command.** Tasks now sit between plans
  and todos, with dependencies, type/priority classification, estimates, agent
  assignment, persistence, progress rendering, and promote-to-todos flow.

- **Tech-stack validator.** A bundled `tech-stack` skill and fleet role validate
  package/framework choices against current registry reality, reject dead or
  obsolete dependencies, and prefer Node built-ins when practical.

- **47-role fleet roster.** The Director catalog grows to 47 roles, including
  the single-shot `tech-stack` meta agent, with count-dependent catalog,
  dispatcher, and spawnability tests updated.

- **Humanized Telegram notifications.** Telegram tool/session notifications now
  format output as natural prose, show meaningful lines instead of raw object
  dumps, preserve semantic truncation boundaries, and include clearer token/cache
  summaries.

### Changed - Website and Documentation

- **README realigned for 0.104.0.** Current tool, skill, fleet, slash-command,
  goal, auth, and release-gate details now match the shipped workspace.

- **Marketing site realigned for 0.104.0.** `website/` package metadata, JSON-LD,
  OpenGraph/Twitter descriptions, hero stats, feature cards, skills/tools counts,
  and site changelog now describe the current release.

### Tests

- Auth, `/auth`, `/setmodel`, Telegram formatting, bot truncation, agent catalog,
  dispatcher, and task/fleet count tests were expanded alongside the release.

### Changed - versions

- **All workspace packages bumped to 0.104.0**: `wrongstack`, `@wrongstack/cli`,
  `@wrongstack/core`, `@wrongstack/mcp`, `@wrongstack/plug-lsp`,
  `@wrongstack/plugins`, `@wrongstack/providers`, `@wrongstack/runtime`,
  `@wrongstack/skills`, `@wrongstack/telegram`, `@wrongstack/tools`,
  `@wrongstack/tui`, `@wrongstack/webui`, and `@wrongstack/acp`. The app
  package and the marketing site (`website/`) are aligned in lockstep.

[Older entries](CHANGELOG.history-005.md)
