# Changelog history — Volume 010: 0.289.0 to 0.282.1

[Current changelog](CHANGELOG.md) · [History index](docs/changelog-history.md)

## [0.289.0] — 2026-07-18

> The **self-correcting review release**. Chimera and continuous auto-review now
> understand the work around a changed file, can dispatch targeted fix agents
> for serious findings, and re-review the result in a bounded loop. This release
> also completes the internal AutoPhase → Goal vocabulary migration and raises
> confidence across the monorepo with a broad integration-test and coverage pass.

### Added — Context-aware review and bounded cascade
- **Richer review context** — review agents receive per-file diffs, sibling
  changes, recent commits, active TODOs, the current Kanban card, and Chronicle
  provenance instead of judging isolated file snapshots. Rename and quoted-path
  parsing is hardened for real-world Git output.
- **Continuous `/auto-review` surface** — the opt-in `wstack-auto-review`
  plugin exposes its status and configuration, debounces iteration-complete
  changes, and sends bounded batches through the governed Chimera review path.
- **Severity-driven fix agents** — `cascadeOn: "high" | "critical"` can
  dispatch `bug-hunter` and, for security-related findings,
  `security-scanner` to investigate and apply verified fixes.
- **Closed self-correcting loop** — after cascade agents finish, WrongStack
  re-reads the changed files and reviews the post-fix state. `maxCascadeDepth`
  bounds the fix → re-review cycle (default `2`), with an explicit manual-review
  notice when the limit is reached.
- **Post-session Chimera parity** — `cascadeOn` and `maxCascadeDepth` are also
  wired into the Chimera plugin, so session-end reviews can use the same bounded
  correction flow as continuous auto-review.

### Changed — Goal terminology and runtime reliability
- **AutoPhase internals are now Goal internals** — source directories, exported
  `AutoPhase*` symbols, CLI/TUI state, tests, and documentation were migrated to
  `Goal*` naming. Consumers of the old exported names must update their imports.
- **SDD task generation is implemented** — `TaskGenerator.generateFromSpec()`
  now turns spec requirements into task nodes, unblocking the TaskFlow suite.
- **TUI interaction fixes** — completed tasks no longer leave a stale draft that
  swallows Enter, `/clear` cleans up fleet state, Escape handling is consistent,
  and the banner model label refreshes after remount.
- **Security and persistence hardening** — command arguments are redacted at
  telemetry emit sites, SuperMemory SQLite matches JSONL hygiene and deletion
  safety, agent-status registry writes are serialized, and OAuth links are
  rendered as clickable OSC 8 terminal hyperlinks.

### Added — Verification depth
- **Broad integration coverage** now exercises Director, session storage,
  ToolExecutor, mailbox/HQ protocol paths, SDD controls, Kanban concurrency,
  SuperMemory, TechStack, LSP search, WebUI finalization, and core utilities.
- **Coverage reporting and gates** were refreshed from verified monorepo-wide
  results, with flaky SDD, Kanban, and responsive WebUI assertions stabilized.

### Changed — Release alignment
- **All release surfaces are aligned to `0.289.0`** — workspace manifests,
  both apps, website metadata and badges, README highlights, and the website
  changelog share the same release line.

### Added — Adaptive `/goal` coordination
- **`[DONE: index|prefix]` deliverable markers** — autonomy iterations can
  now mark individual deliverables complete via a 1-based index or a
  case-insensitive text prefix (e.g. `[DONE: 2]` or `[DONE: refactor auth]`).
  Markers are idempotent and silently ignored when they don't match.
- **`GoalKanban` ↔ `/goal` two-way sync** — when the coordinator runs,
  every newly-completed deliverable moves its matching Kanban task into
  the `Done` column with `status: 'completed'`. Conversely, a task already
  marked completed in the UI rewinds the goal's `progress` and re-applies
  the `✅` marker on the next coordinator pass.
- **Deterministic progress bar** — `goal.progress` is now
  `Math.round(done / total * 100)` derived from the deliverables checklist
  (not from whatever percentage the LLM emitted). `progressNote` is set to
  `'<done>/<total> deliverables complete'`, which the TUI's `GoalPanel`
  already renders next to its bar.
- **One-shot Brain consultation** — when every deliverable is complete,
  the coordinator asks Brain once for a strict `goal_reached` vs
  `keep_working` verdict. `goal_reached` persists
  `goalState: 'completed'`, `engineState: 'stopped'`,
  `progressNote: 'goal reached'`, `reachedAt`, and `reachedNote: 'goal reached'`.
  `keep_working` (and `deny`) keep the goal active at `100%` so the next
  iteration can re-attempt. Brain is never called when the deliverable
  list is empty, when markers complete no deliverables, or when Brain
  isn't wired.

### Changed
- **Coordinator is the sole owner of completion decisions.** The legacy
  `[PROGRESS: 100%]` auto-complete path no longer unlinks `goal.json`
  when a `[DONE:]` marker was emitted in the same iteration. The single
  guard `if (parsed.progress >= 100 && coordinatedProgress === undefined)`
  enforces the contract: if the new flow ran, it owns the verdict.
- **`goal.json` is preserved on reach.** `/goal reached` now persists the
  final state (`goalState: 'completed'`, `reachedAt`, `reachedNote`) in
  the file instead of deleting it, so the TUI progress bar and the
  WebUI status snapshot keep showing the 100% / "goal reached" verdict
  across reloads and across sessions.

### Added — Schema (additive, backward-compatible)
- **`GoalFile.kanbanBoardId?: string`** — preferred lookup key for the
  Kanban sync; falls back to the existing tag-based search if absent.
- **`GoalFile.reachedAt?: string`** — ISO timestamp recorded when Brain
  confirms `goal_reached`.
- **`GoalFile.reachedNote?: string`** — currently the literal
  `'goal reached'`; reserved for future verdict variants.
- **`JournalEntry.source: 'deliverable'`** — new source for the
  per-deliverable audit entry the coordinator appends.

### Reference
- Coordinator: `packages/core/src/storage/goal-coordination.ts`
- Engine wiring: `packages/core/src/execution/eternal-autonomy.ts`
- Storage: `packages/core/src/storage/goal-store.ts`
- Slash reference: `docs/slash/goal.md` (new "Adaptive coordination" section)
- Tests: `packages/core/tests/storage/goal-coordination.test.ts` (8 cases),
  `packages/core/tests/execution/eternal-autonomy.test.ts` (full-loop case)

## [0.288.0] — 2026-07-17

> The **interactive launch-menu release**. A plain `wstack` launch now opens a
> remembered four-option surface picker on a TTY, covering TUI/REPL, WebUI,
> SimpleUI, and HQ without requiring users to memorize flags. The release also
> aligns the root, all 21 packages, both apps, and the marketing website to
> `0.288.0`.

### Added — Interactive launch menu
- **`wstack` shows a four-option launch menu on a TTY** when no surface
  flag is given. The menu lets the user pick between TUI/REPL, WebUI,
  SimpleUI, and HQ, plus an optional port + host for the bound
  surfaces. A previous choice is summarized as a one-line
  "Continue with these? [Y/n/q]" gate, mirroring the existing
  `runLaunchPrompts` pattern. Implementation lives in
  `packages/cli/src/boot/launch-menu.ts` and is wired into
  `cli-context.ts` between the help/desktop/HQ short-circuits and
  `boot()`.
- **`--no-menu` flag** opts out of the menu and falls back to the
  historical behaviour (the first interactive prompt becomes the
  TUI/REPL picker).
- **`LaunchMenuChoice` schema** added to `packages/core/src/types/config.ts`
  and persisted as `config.launch.menuChoice` so the next launch can
  offer the summary gate.
- **`docs/cli/launch-menu.md`** describes the menu flow, default ports,
  skip rules, and opt-out paths.

### Changed — Release alignment
- **All release surfaces are aligned to `0.288.0`** — the root manifest,
  21 workspace packages, 2 apps, website package metadata, JSON-LD software
  version, homepage version badge, README release summary, and website
  changelog now share one package line.

## [0.287.0] — 2026-07-15

### Added — Always-on Director Mode & Goal Flow
- **Director Mode is permanently enabled** — `--director` / `--no-director`
  CLI flags, the `directorMode` configuration field, the runtime
  `promoteToDirector()` switch, and the `/director` "promote" semantics have
  all been removed. `isDirectorMode()` unconditionally returns `true`,
  `ensureDirector()` always builds the Director, the delegate tool is
  registered unconditionally, and the entire fleet surface (`/spawn`,
  `/fleet`, `/delegate`, `/goal`, `/supervisor`, `/shadow`) is available on
  every session.
- **Goal Flow with Kanban launch** — `/goal set` now auto-creates a Kanban
  board for the deliverables, renders a Goal event plus a kanban preview,
  prompts for the autonomy mode (Eternal or Parallel), and launches the
  chosen mode. The new `GoalKanbanPanel` auto-refreshes every two seconds
  during an autonomy run.
- **TUI context window inspector** — F-key panel that shows live token
  pressure, a per-segment composition bar, and a token-by-tool table.
- **SuperMemory WebUI integration** — full CRUD panel, WS handlers,
  `/memory` navigation, and a memory-graph viewer that renders anchor
  nodes, supersedes / supersedes-by / contradicts relations, and tooltips.
- **TUI cron surfaces** — `/cron` slash command, cron-jobs panel, cron
  trigger chip, and the cron-store / cron-jobs wiring behind them.
- **Cron-aware `Date` helpers** — SuperMemory now tolerates empty or
  malformed `ts` values via `parseDate()`, `daysAgo()`, and `fmtDate()`.
- **WebUI memory lifecycle hardening** — request-generation tokens and
  explicit listener cleanup keep `loadMemories()`, `handleSave()`, and
  `handleDeleteConfirm()` from leaking WS handlers or leaving `saving` /
  `deleting` stuck.
- **WebUI context dashboard hardening** — request-generation token, scoped
  timeouts, and proper WS unsubscribe guarantee that `fetchDebug` cannot leave
  the dashboard in a permanent "loading" state and that updates never reach
  unmounted components.

### Added — Memory, Mailbox & Tooling
- **ToolExecutor "governed execution bridge"** — meta-tools (`tool_use`,
  `batch_tool_use`) must now route nested calls through a bridge installed on
  `Context.meta` by the live `ToolExecutor`. The bridge reruns every nested
  call through the normal schema, hook, permission, capability, timeout,
  scrub, and audit path. Tools that try to bypass it fail closed with an
  actionable error and never touch `tool.execute()` directly.
- **ACP `session/request_permission` error responses** — when the configured
  permission policy throws, the ACP session now answers the JSON-RPC request
  with a structured `-32603` error instead of leaving the requester hanging.
- **Project-wide agent mailbox contract** — every client and agent now shares
  one canonical project identity across processes, sessions, branches, and
  linked Git worktrees. System prompts at every token-saving tier explain how
  to discover peers, read mail, address exact agent ids, and broadcast.
- **Mailbox read-receipt batching** — the agent-loop mailbox checker now
  issues a single `ackMany` per iteration instead of one `ack()` per message,
  removing the read–modify–rewrite hot loop on multi-message turns.
- **SuperMemory CRUD in `/memory` CLI command** — `remember`, `update`, and
  `delete` work end-to-end against the SuperMemory store with structured
  flag-based arguments and validation feedback.

### Changed — UX, Tooling & API
- **Next-step prompt contract** — `<nextsteps>`, `/suggest`, and prediction
  output now contain only exact agent-directed messages that can be submitted
  through the TUI or WebUI; human-only chores are excluded and no-op status
  text is no longer stored as a selectable suggestion.
- **TUI F3 agents monitor redesigned** — left/right split with a compact
  sidebar of agent cards and a wider transcript pane, bounded by a real
  `maxPanelRows` budget so the panel no longer overflows inline layouts.
- **TUI banner redesign** — gradient FIGlet wordmark, version pinned to the
  top-right, compact connection-info block, and links block at the bottom.
- **TUI terminal-resize correctness** — `<Static>` re-emits history at the
  new width on resize, and `ScrollableHistory` tracks terminal width via
  React state to avoid stale renders.
- **Cron-driven PostToolUse hooks run in the background** — advisory
  PostToolUse hooks (`test-runner-gate`, `type-gate`, `format-on-save`,
  `dead-code-detector`, `diff-summary`, `refactor-suggester`,
  `security-hotspot-scanner`, `config-validator`, `schema-evolution-guard`,
  `interface-contract-guard`, `feature-flag-tracker`, `doc-sync-guard`,
  `spec-linker`, `auto-i18n-extractor`, `accessibility-auditor`,
  `api-compatibility-gate`, `migration-planner`, and friends) run
  fire-and-forget. PreToolUse hooks and security-critical PostToolUse hooks
  (`secret-scanner`, `path-guard`, `checkpoint`, `lint-gate`, `loop-breaker`,
  `injection-shield`, `token-budget`) stay synchronous.
- **`MultiAgentHost` keeps `isDirectorMode()` true at every stage** — the
  Director is built lazily on first spawn but the host reports
  `isDirectorMode() === true` from construction, so callers no longer have to
  special-case the pre-spawn window.
- **`MultiAgentHost` interface** — `promoteToDirector()` always materialises
  the lazy Director; the obsolete `directorMode` option, `directorPinned`
  launch flag, and `Cannot promote ... --director` error path have been
  removed.

### Fixed — Correctness, Stability & Tooling
- **`isSuperMemoryStore` guard checks every Super Memory method** — the
  duck-type now verifies `getSuperMemory` and `deleteSuperMemory` as well,
  preventing late `TypeError`s from non-conforming `MemoryStore` instances
  in `/memory update` / `/memory delete`.
- **`goalTag` board selection uses exact match** — the Kanban goal-tag
  picker now matches board tags by exact equality instead of `includes()`,
  so `goal:auth` no longer hijacks the `goal:authentication` board.
- **`closePanels` resets `contextPanelOpen`** — toggling another panel no
  longer leaves the context panel stale, so `/context window` reliably
  closes before re-opening.
- **TUI reducer is exhaustively checked** — new action variants surface as
  compile errors instead of silently returning `undefined`.
- **Worktree-monitor action names match the reducer** — F4 toggles and the
  `/worktree` slash command use the same `toggleWorktreeMonitor` action
  the reducer expects.
- **`MemoryManager` request lifecycle** — `loadMemories`, `handleSave`,
  and `handleDeleteConfirm` now use generation tokens, timeouts, and
  explicit unsubscribe so the panel never reports stale results or leaks
  WS handlers across reloads.
- **Workspace memory backend simplification** — `superMemory.enabled=false`
  no longer switches memory backends; the Super Memory store is now the
  single canonical store and `enabled` only gates auto-injection / hygiene
  behaviour.
- **Lint and test tooling hardening** — `test-runner-gate` plugin and its
  tests were rewritten to use `node:child_process.execFile` via a callback
  promise (it was previously awaiting a non-promise, which masked real
  failures). WebUI accessibility audit, TUI input double-stdin suppression,
  CronPanel unused-variable cleanup, CronTrigger fragment removal, and
  desktop SVG `<title>` were all resolved in this release.

### Tooling — Build & Test
- **TypeScript 7 build system stayed in place** — esbuild + native
  `tsc --emitDeclarationOnly`; no `tsup` or `jszip` is used. WebUI/HQ
  bundles use the Vite 8 / Rolldown `manualChunks` function contract.
- **Coverage thresholds** — root Vitest: ≥73% lines/funcs, ≥72% statements,
  ≥64% branches. WebUI: ≥19% statements/branches/lines/funcs. These are
  calibrated to the codebase without DOM/jsdom and without LSP stubs.

## [0.286.0] — 2026-07-13

> The **autonomous Brain, realtime mailbox, and accessibility hardening**
> release. The Brain grows a headless autonomous decision layer with live
> settings across CLI/TUI/WebUI and exact option-id enforcement; the mailbox
> bridge adds SSE push, indexing, compaction, and HTTP hardening; WebUI and HQ
> get a broad accessibility/performance pass; the TUI gains a fullscreen F3
> agents monitor; MCP OAuth becomes governed; and the workspace manifests,
> website, README, and changelog are aligned to `0.286.0`.

### Added — Brain, mailbox & media
- **Autonomous Brain control plane** — added headless autonomy, an LLM pool,
  multi-LLM council support, and a decision ledger, with live/persistable Brain
  settings shared across CLI, TUI, WebUI, and the reusable model picker.
- **Exact Brain option selection** — Brain decisions with options now require an
  exact option id, preventing prose such as "do not spawn" from accidentally
  selecting a `spawn` option.
- **Realtime mailbox bridge** — added SSE delivery for external agents,
  ack/delete/restore events, sender/recipient indexes for fast queries, HTTP
  bridge rate limiting/from-validation/TTL coverage, and mailbox auto-compaction
  UI with localized badges.
- **WebUI image input** — chat now carries pasted, dropped, picked, regenerated,
  and edit-resend image attachments as real `ImageBlock`s, with a vision-adapter
  fallback for non-vision models.
- **Governed MCP OAuth** — MCP authorization now routes through the governed
  OAuth path instead of ad-hoc approval flow glue.

### Changed — WebUI, TUI & docs
- **Accessibility sweep** — enabled the Biome accessibility preset and resolved
  label, role, aria-expanded, icon-button, autofocus, contrast, semantic-list,
  keyboard, and Radix Dialog modal warnings across WebUI, HQ, and website
  components.
- **TUI agents monitor** — F3 now opens a fullscreen agents monitor and Esc
  priority handling closes overlays reliably.
- **WebUI performance polish** — lazily loads `react-markdown`,
  `@uiw/react-textarea-code-editor`, and SetupScreen paths, debounces mailbox
  refresh bursts, fixes analytics timer cleanup, and replaces unsafe
  `crypto.randomUUID` / index-key patterns.
- **Welcome, Kanban, and settings UX** — refreshed the WelcomeScreen with
  gradient prompt cards, improved Kanban live polling and task-card semantics,
  and added display toggles for thinking logs and tool-call grouping.
- **Release and project docs** — updated tool counts, licensing badges, fleet
  roster numbers, release checklist state, roadmap status, and the `wstack init`
  deprecation wording.

### Fixed — runtime correctness
- **Subagent and HQ cleanup** — retired completed subagents more reliably,
  filtered dead sessions from HQ views, and fixed memory leaks found during the
  audit pass.
- **Core status and logging fixes** — conflict-marker detection is deterministic,
  mailbox status tie-breaks are stable, missing permission-policy schema exports
  are restored, and plan/task-store save failures use structured JSON logging.
- **Goal lifecycle repairs** — fixed three goal lifecycle bugs and refreshed the
  TUI goal summary every tick so status lines update after goal clearing.
- **Test-suite portability** — repaired POSIX runner failures and kept the tool,
  core, TUI, and security-scanner regressions passing across platforms.

### Changed — tests & versions
- **Coverage and regression net** — expanded targeted tests across kanban,
  tools, TUI, WebUI Server, ACP, MCP, telegram, super-memory, SDD, providers,
  mailbox SSE, Brain decisions, and release/workflow cleanup paths while raising
  coverage thresholds.
- **Version alignment** — all workspace packages, the apps, the HQ dashboard,
  and `website/` are aligned to `0.286.0`; README and CHANGELOG release copy now
  match that package line.

## [0.285.0] — 2026-07-11

> The **TypeScript 7 build-system and release-docs alignment** release. The
> workspace build moved off 19 individual `tsup` configurations and onto one
> topologically ordered esbuild + TypeScript 7 package driver, while compiler
> API consumers use the supported TypeScript 6 compatibility package. README
> and the website now describe the current 18-package + 2-app workspace shape
> and the release copy is aligned to `0.285.0`.

### Changed — build system
- **TypeScript 7 + esbuild packaging** — replaced all 19 `tsup` configurations
  with one topologically orchestrated package driver: esbuild produces ESM/CJS
  bundles and native TypeScript 7 emits declaration trees. Package dependencies
  remain external, flattened declaration entry points use safe re-export shims,
  and the WebUI/Vite, CLI shebang, WebUI Server bin, and Electron preload/main
  contracts are preserved.
- **Compiler API compatibility isolated** — syntax diagnostics and codebase
  indexing use Microsoft's `@typescript/typescript6` compatibility package,
  while workspace builds and typechecks run on TypeScript 7.0.2. This follows
  TypeScript 7's supported side-by-side path until its new API stabilizes.

### Changed — docs & website
- **Workspace package count refreshed** — README and the website now describe the
  current workspace shape as 18 packages + 2 apps, update the package table with
  `@wrongstack/kanban`, `@wrongstack/sdd`, `@wrongstack/security-scanner`,
  `@wrongstack/webui-server`, and the published `wrongstack` app, and remove
  stale workspace-count wording from release copy.

## [0.284.0] — 2026-07-10

> The **HQ dashboard hardening and prompt-cache stability** release. The HQ
> browser gets a real token layer — a full-screen token gate, a single
> sessionStorage-backed token source, and an auth scope that gates exactly the
> data channels — plus a machine→project→terminal→agent fleet topology map, a
> mailbox composer with server-routed message actions, and per-agent live
> transcripts in the Console. The core agent freezes each system-prompt epoch
> and splits the prompt into core/session/volatile regions so the provider
> cache prefix stays byte-stable; built-in tools declare structured selection
> boundaries; ChatGPT/Codex OAuth gains a fallback loopback port and
> `id_token` account recovery; and boot validates saved provider/model
> defaults before offering them. All 18 packages, 2 apps, and the website are
> aligned to `0.284.0`.

### Added — HQ command center
- **Browser token gate** — when HQ runs in browser-token mode, a token-less or
  stale-token tab now renders a full-screen token-entry gate instead of a bare
  JSON 401 or an endless "reconnecting…"; submitting stores the token and
  reloads the dashboard authenticated.
- **Single browser-token source** — a new `lib/auth.ts` reads the `?token=`
  startup URL once, persists it to `sessionStorage`, and feeds every consumer:
  HTTP requests through `authorizedFetch` (`Authorization: Bearer`) and the WS
  client through `?token=`.
- **Fleet topology map** — the Fleet Map view is rebuilt on a pure
  machine → project → terminal → agent topology builder with live agent badges
  and dedicated regression tests.
- **Mailbox composer + message actions** — compose mailbox messages from the
  dashboard and act on existing ones (mark read, acknowledge, reopen, soft
  delete, restore) through `POST /api/mailbox/messages/:id/action`; the server
  resolves the target project mailbox from `sessionId`/`projectId` so a
  browser can never supply a raw filesystem path.
- **Per-agent Console transcripts** — the Live Console merges subagent
  `agent.message` payloads into transcript entries, so selected agents render
  chat-style thinking/tool/error turns the same way sessions do.
- **Publisher connect diagnostics** — after five consecutive failed HQ
  connects the publisher emits one structured warning naming both possible
  causes (unreachable server vs rejected client token) instead of queueing
  silently forever.

### Added — core agent & tools
- **System-prompt regions** — `SystemPromptBuilder.buildRegions()` splits the
  prompt into `core` / `session` / `volatile` regions; core + session form the
  provider-cache prefix and stay byte-for-byte stable, while volatile blocks
  (active plan, plugin contributors) are appended at request time.
- **Frozen prompt epochs** — each system-prompt array is frozen at its first
  request boundary so turn-time code cannot silently invalidate the provider
  cache prefix; the completed-work ledger now rides as a volatile request-time
  block instead of mutating the prompt in place.
- **Tool selection boundaries** — tools can declare
  `selection: { doNotUseWhen, useInstead }`; eight built-ins (`read`, `write`,
  `edit`, `bash`, `exec`, `glob`, `grep`, `patch`) ship boundaries and the
  system prompt renders them next to each tool listing.

### Changed
- **HQ auth scope** — the dashboard shell (index.html, `/assets/*`, SPA
  fallback) is served publicly; browser tokens now gate exactly the data
  channels — every `/api/*` route and the WS upgrades.
- **ChatGPT/Codex OAuth hardening** — the loopback server falls back to port
  `1457` when `1455` is busy, the authorize URL carries the actual bound port,
  scopes include the connectors API, and the account id is recovered from the
  `id_token` when the access token lacks it.
- **Saved-default validation at boot** — before offering "Continue with
  these?", boot verifies the saved provider still exists, has a usable
  credential, and that the saved model is still visible; invalid defaults
  route to the picker with a reason (or exit with guidance in
  `--no-interactive` runs) instead of crashing later in provider setup.
- **Catalog-backed model lists** — for ChatGPT/OpenAI/Codex the saved config
  model list is treated as a cache/visibility hint augmented from the curated
  catalog, and provider mutations clear stale top-level provider/model
  defaults (`clearStaleProviderDefaults`).
- **TUI auth panel URLs** — OAuth flow URLs render fully wrapped in a hint
  color instead of truncating, so they can be copied or clicked.
- **Desktop project manifests** — `projects.json` and desktop state entries
  are normalized and deduped through one shape-tolerant parser (accepts
  `projects`, `recentProjects`, and `recents` arrays).
- **Docs** — `AGENTS.md` consolidated as the single agent-facing project
  reference (`CLAUDE.md` removed); the tool-author guide documents the new
  `selection` boundary field.

### Fixed
- **Desktop recents survival** — unregistering a project no longer removes it
  from the recent-projects list.
- **HQ mailbox project resolution** — `projectId` now matches both the
  registry `projectSlug` and the sha-derived id publishers stamp on event
  envelopes, so mailbox sends and actions reach projects regardless of id
  scheme.

## [0.283.1] — 2026-07-08

> The **HQ prompt delivery and picker polish** patch. HQ PromptDock can now
> choose whether an operator prompt is a steer, BTW note, or queued message, and
> falls back to direct mailbox delivery when no client is connected; the HQ Live
> Console renders richer chat/tool transcripts; terminal provider/model pickers
> share the new responsive boxed UI; and the SQLite codebase indexer avoids
> repeated statement preparation during large writes. All workspace packages and
> the website are aligned to `0.283.1`.

### Added — HQ command center
- **PromptDock send types** — HQ prompts can be sent as `steer`, `btw`, or
  `queue`, with the emitted subject derived from the selected type so a steer,
  FYI note, or queued prompt cannot drift into the wrong subject label.
- **Offline mailbox delivery** — the HQ dashboard falls back to
  `POST /api/mailbox-send` when a target project has no connected client,
  writing directly to the project mailbox through server-side session/project
  resolution instead of requiring an online terminal.
- **Richer Live Console transcript** — `@wrongstack/webui-hq` now renders
  selected session transcripts as chat turns with user/assistant bubbles,
  collapsible tool cards, diff views for edits/writes, terminal-style output,
  pretty JSON/input views, and todo checklists.
- **HQ dashboard regression coverage** — PromptDock subject derivation and the
  transcript formatting/rendering helpers now have focused tests.

### Changed
- **Responsive terminal pickers** — the startup provider/model picker now uses
  the refreshed boxed layout, adapts to terminal width, and the numbered
  fallback picker uses the same visual treatment.
- **Faster codebase indexing writes** — `IndexStore` caches prepared SQLite
  statements during symbol writes to avoid repeated prepare/finalize overhead on
  large indexing runs.

### Fixed
- **PromptDock subject/type mismatch** — the subject line now follows the send
  type single source of truth, preventing stale queue-flavored subjects on
  steer/BTW sends.
- **CI lint blockers** — two Biome error-level violations were cleared so the
  release gate stays green.

## [0.283.0] — 2026-07-08

> The **interactive surfaces and kanban reliability** release. TUI slash
> commands now open first-class panels for MCP, tools, Brain, Shadow, Help, and
> the remaining command-backed surfaces; WebUI gets a broad visual/i18n refresh
> with persisted tool toggles; built-in modes split into lite/deep families;
> context-window overrides are honored consistently; kanban orchestration gains
> queue/recovery/cost guardrails; and mailbox, Telegram, fallback, and shell
> confirmation paths are tightened. All workspace packages and the website are
> aligned to `0.283.0`.

### Added — interactive surfaces
- **TUI slash-menu panels** — `/mcp`, `/tools`, `/brain`, `/shadow`, and
  `/help` now open interactive Ink panels with reducer-backed keyboard flows
  instead of dumping static command text.
- **Remaining command-backed panel wiring** — `/agents`, `/coordinator`, and
  `/goal` now route into their existing TUI surfaces where appropriate, keeping
  the slash menu and monitor panels in sync.
- **Continue/shell safety panels** — TUI history rehydration, continue-intent
  detection, shell command warning UI, and reducer state make risky continue or
  shell-confirm paths explicit and resumable.
- **WebUI settings panels** — Brain, Shadow, and Tools settings are exposed in
  the WebUI settings surface with matching i18n entries.

### Added — kanban and benchmarks
- **Kanban reliable queue groundwork** — queue health, recovery routing,
  reliable-queue behavior, retry/cost handling, and Director integration now
  have dedicated types, manager/storage support, tool surface updates, and
  regression tests.
- **Kanban orchestration docs** — the roadmap, orchestration contract, and
  cost/director integration design now document the intended queue and
  recovery behavior.
- **Local manifest benchmark suite** — `@wrongstack/bench` adds local manifest
  suite/grader support, richer fingerprint handling, and session-metric
  updates for local benchmark runs.

### Changed — modes and context
- **Built-in modes split into lite/deep families** — token-saving variants
  (`audit-lite`, `debug-lite`, `plan-lite`, `refactor-lite`, `research-lite`,
  `review-lite`, `test-lite`) are now explicit mode definitions, and `/mode`
  docs/tool output describe the new families.
- **Context-window overrides honored consistently** — mode/context-window
  overrides now flow through CLI execution, REPL, TUI settings, and mode
  picker paths instead of being dropped in selected surfaces.
- **Model fallback/tool menu polish** — fallback switching and tool-menu state
  handling were tightened so provider/model changes and tool selections behave
  consistently across surfaces.

### Changed — WebUI polish
- **Broad component refresh** — WebUI layout, settings, side panels, dashboards,
  SDD/kanban views, message bubbles, welcome/setup screens, and activity bar
  styling were refreshed together with English/Turkish i18n updates.
- **Accent-color contract** — `packages/webui/src/lib/accent-colors.ts` now
  centralizes accent color resolution and is locked by unit tests.
- **Persisted tool toggles across surfaces** — tool enable/disable choices now
  round-trip through CLI-hosted WebUI introspection, standalone WebUI message
  handling, Desktop wiring, and the TUI tools picker.

### Fixed
- **Global mailbox read/write serialization** — mailbox reads now share the
  same lock discipline as writes and capture post-write file stats inside the
  lock, closing a race around concurrent mailbox access.
- **Telegram command rename** — the Telegram plugin's generic `status` slash
  command is now `telegram-health`, avoiding collisions with core status-like
  surfaces.
- **Tool package test resolution** — Vitest resolves the tools package from
  source in the relevant test paths, avoiding stale built-artifact assumptions.
- **Version line** — all workspace manifests, the HQ dashboard package, and
  `website/` are aligned to `0.283.0`, with release snapshots updated.

## [0.282.1] — 2026-07-06

### Added
- MCP server configs now support `passthroughEnv`, letting official stdio MCP
  presets forward only explicitly named parent environment variables (for
  example `GITHUB_TOKEN`, `BRAVE_SEARCH_API_KEY`, or provider-specific keys)
  while keeping the default child-process environment scrubbed.

### Fixed
- The configured max tool timeout is now passed to the tool executor in every
  CLI construction path, so long-running tools respect `maxToolTimeoutMs`
  consistently.
- MCP server config loaded at boot now merges with built-in presets before the
  registry starts, preserving newer preset defaults such as `passthroughEnv`
  for configs saved by older versions.
- WebUI subagent output cleanup now strips both canonical `<nextsteps>` blocks
  and legacy `<next_steps>` blocks, including persisted older output.
- The WebUI `Ctrl+M` quick model switcher now filters by model description in
  addition to provider id, model id, and display name.

[Older entries](CHANGELOG.history-009.md)
