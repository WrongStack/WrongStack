# Changelog history — Volume 011: 0.304.0 to 0.290.0

[Current changelog](CHANGELOG.md) · [History index](docs/changelog-history.md)

## [0.304.0] — 2026-08-11

### Added

- **What a roster agent learned is now scored against what actually happened.** Every completed task is scanned for the directives it exercised — matched on the anchors capture already extracts (exact commands, paths, package names) — and each one takes that task's success or failure onto its own record (`applied=N; wins=M` on the entry). Attribution runs *before* capture, so a directive written by a task cannot open its record with a win it did nothing to earn, and a cancelled task is not scored at all. The record then decides what eviction drops first, whether a taught near-duplicate may replace an existing rule, and which directives the distillation pass is told to keep.
- **A directive that keeps failing is retired.** After eight applications below a 0.3 success rate it stops being injected, is scrubbed out of the skill addendum and consolidated document it had been distilled into, and is logged to `.wrongstack/agents/<role>/quarantine.md` (local) rather than deleted — a rule can be right about a project that has since changed. If the agent writes it again it re-enters with a fresh record and gets a retrial.
- **`/agent-improve <role> show` and the WebUI Self-Learning tab report learning quality, not just volume**: directive hit rate, how many directives have never been exercised, a hit-rate chip per role in the list, a Retired section, and a `loaded` badge plus affinity score per skill. New `agent-roster.quarantine` message; `agent-roster.skills` now carries `score`/`eager`/`eagerLimit`.
- **Blocked work now explains itself on every surface.** SimpleUI, TUI, and WebUI todo rows carry the dependency that is holding them back instead of showing an unexplained blocked state.
- **Last-resort fallback breadth is configurable.** `fallbackMaxLastResortCandidates` bounds how many emergency candidates may be appended, is visible in `/fallback`, and is validated by config doctor.

### Changed

- **The leader's roster menu describes what each agent does.** It was built from the first 80 characters of each role prompt — every one of which opens `You are the X agent. Your job is…`, so a third of each line was boilerplate and the distinguishing half was truncated. It now renders the curated `capability.summary` the catalog already writes for all 75 agents and the dispatcher already routes on. Measured before the change: of 77 roles offered, 10 had ever completed a task and 2 accounted for 73% of all captured learning, while `database`, `backend`, `frontend`, `devops` and `android` had never once been chosen.
- **`spawn_subagent` leads with `description` instead of `role`.** Passing a role skips dispatch entirely, so a half-remembered id silently cost the specialist; the schema and usage hint now say so.
- **Skill ranking no longer treats failure as evidence of relevance.** The success rate skipped Laplace smoothing when a skill had no outcomes, so ten straight failures scored above an untried skill, and a per-load bonus paid a skill for having been selected — a loop. Ranking is now centred on a neutral prior, decays outcome evidence with a 30-day half-life, and gives untried skills an exploration bonus that fades with use. With no history every candidate still scores identically and the curated order is preserved.
- **Kanban tracks work without becoming permission to perform it.** Prompt guidance, task dispatch, and managed lifecycle adoption now treat the board as an evidence and coordination surface; adoption can be explicitly reversed, and all start-readiness consumers share the same dependency and composite-parent predicates.
- **Fallback construction has one authority.** Direct model fallback, One Shot, and profile-based callers now converge on `FallbackProfileManager.resolveCandidates`, preserving explicit-chain isolation while applying the last-resort cap after deduplication.

### Fixed

- **The distillation pass no longer deletes what earlier passes distilled.** The per-skill addendum was rendered from the capture buffer and written over the file, but the buffer is pruned after every pass — so a model-less run, or a single per-skill call timing out before the pruning consolidation, silently discarded every directive an earlier pass had produced. The pass now merges onto the existing addendum, and a pass with nothing new is a true no-op.
- **The spawn skill budget no longer spends its last bytes on generic text.** An over-budget skill was dropped whole; the bundled body is now shortened so the project addendum survives. Measured on this repository, `reviewer`'s learned `testing` practice overflowed the 16 000-character budget by 381 characters and was cut on *every* spawn while 8 KB of generic body from two other skills stayed — its counters read `testing.loaded: 0` beside `chimera.loaded: 197`.
- **The automatic-optimization cooldown applies without a model.** It was measured from the last consolidation, which a model-less pass never writes, so `minIntervalMs` never applied and a full pass re-ran after every capture. The stamp now lives in `learning.json` as `lastOptimizeAt`.
- **The dispatcher's model tie-break was never wired.** `dispatchAgent` is two-stage by design, but nothing supplied stage two to the `Director`, so every description the keyword heuristic could not resolve fell through to the `executor` generalist. The host now provides a classifier (model-matrix slot `dispatcher`) that declines rather than throws, leaving routing on its heuristic result on any failure.
- **`git` and `release` agents can now say they are stuck.** Every tool preset carries `mailbox` so a blocked subagent can escalate; `vcs` was the only one without it, silencing the two roles whose work (force-push, tag collision, dirty tree) least often has a safe default.
- Capture no longer reverts the optimization pass's bookkeeping by writing `learning.json` from a value read earlier in the call.
- **Todo and Kanban state no longer drift under pruning and repeated sync.** Ordering is stable, board growth is bounded, acceptance criteria survive the bridge, and the WebUI inspector keeps its task context as rows move.
- **A prompt refresh or `beforeRun` failure cannot wedge the next agent run.** Both operations now execute inside the run's `try/finally` boundary, so lifecycle cleanup always releases the active-run state.

## [0.303.0] — 2026-08-10

### Added

- **Roster agents now develop their skills per project, not just accumulate notes.** A subagent ends a run with a directive tagged to the skill it refines (`## LEARNED [skill: testing]`, or routed automatically from the wording). A background pass distils the directives for each skill into `.wrongstack/agents/<role>/skills/<skill>.md` and the runtime injects that addendum directly beneath the bundled skill body on the next spawn, instructing the agent to prefer it where the two differ.
- **Skill selection is ranked by project affinity.** The full curated skill pool for a role (carried as the new `SubagentConfig.skillPool`) is ranked by routed learning, task outcome and usage before the eager-load cap is applied, so a skill this project developed can displace an unused sibling. `skills/affinity.json` holds the counters; a skill can be pinned.
- **The distillation pass runs unattended.** `fleet.learning.autoOptimize` (default on) triggers on buffer size or on directives waiting to reach their skill, with a 20 s debounce, a 6 h per-role cooldown, process-wide serialization, exponential failure backoff and a start-up sweep. Each pass emits `agent.learning.optimized`.
- **New surfaces:** `/agent-improve <role> optimize|skills [<skill>] [pin|unpin]`; WebUI Self-Learning skills panel with affinity, addendum bodies and auto-optimize status; a TUI feed line when a background pass completes; `subagent.skills.dropped` for skills that fail to load.
- `scripts/repair-agent-learning.mjs` migrates and repairs pre-existing `learned.md` buffers.
- **The Codebase Index now has a deeper incremental intelligence path.** Tree-sitter WASM adds C, C++, Java, C#, PHP, Ruby, Swift, Kotlin, Elixir, and Shell extraction with a safe regex fallback; content-addressed invalidation avoids reparsing unchanged content; and hybrid trigram/semantic search combines FTS5 and local 384-dimensional TF-IDF vectors with reciprocal-rank fusion. (`188eb5f17`)
- **Call-graph and indexing work scale beyond an in-memory scan.** Recursive SQLite CTEs power transitive callers, callees, and dead-code reachability; large seed sets stay correct through temporary tables; and sufficiently large repositories can use a bounded parser-worker pool. The project-server protocol can negotiate MessagePack frames while retaining a JSON fallback. (`188eb5f17`)

### Changed

- **`.wrongstack/agents/` is now committed.** What an agent learned about this codebase is a project asset; leaving it ignored meant every clone and CI run started the roster untrained. `archive/` and `skills/affinity.json` stay local.
- **Learning capture also runs on failed and cancelled tasks**, and on ACP-delegated agents, which previously discarded every `## LEARNED` block they produced.
- **The capture frequency cap is a rolling 30-minute window** instead of a per-process counter that never reset — in a long-lived project daemon it had become "3 captures per role, ever". `/clear` resets it explicitly.
- Consolidation archives the raw buffer and resets it, and its metadata now snapshots the post-prune state so the freshness gate compares like with like.

### Fixed

- **Roles silently stopped learning once `learned.md` passed 8 KB.** The size gate blocked every automatic capture and had no path that could clear it, because consolidation wrote a separate file and never touched the raw buffer. Over-budget buffers are now trimmed at write time (cheapest entries first) and size never blocks a capture.
- **Repeated captures corrupted the buffer.** Stored `How` anchors carried their own list markup, so each re-render wrapped them again (`- *How:*   - *How:* …`). Anchors are stored bare and the renderer owns the label, making a parse→render round-trip a fixed point.
- **`.json` path anchors were truncated to `.js`** by a first-match extension alternation, handing agents file paths that do not exist.
- **`/agent-improve <role> capture` could never succeed** — it read a `lastAgentOutput` context key nothing ever wrote. **`consolidate` persisted nothing** on the CLI path; both surfaces now share one implementation.
- **Post-consolidation deltas selected the wrong directives.** The structured buffer is sorted, so slicing by entry count returned whichever entries sorted last; the delta is now selected by capture timestamp. Entry counting no longer uses `splitLearnedEntries`, which returns 2 for any structured document.
- **The "teach this agent" flow was silently destructive** — appended text was invisible to the structured parser and the next capture rewrote the file without it.
- Cross-role conflict detection compared whole documents, so shared boilerplate made almost any two roles look like they conflicted; it now compares individual directives.
- The commit-SHA scrubber no longer deletes ordinary words spelled from hex letters (`defaced`, `acceded`).
- `knowledge.json` `liveQueries` and `verifyThreshold` reached a prompt for the first time; the agent-prompt cache key now includes the project root.
- **Website: every prerendered command route and sitemap URL lost its first letter** (`/commands/mailbox` was emitted as `/commands/ailbox`). The build-time slug helper double-stripped the leading slash. 98 command URLs corrected.
- **Windows self-update now resolves the global package manager rather than a project-local shim.** `wstack update` also gives a recoverable locked-native-file diagnosis instead of leaving a failed update ambiguous. (`958d785a3`)


## [0.302.2] — 2026-08-09

### Fixed

- **Explicit fallback chains are now authoritative.** Setting `fallbackModels` (or a named `fallbackProfile`) to a usable chain no longer dilutes the user's intent by prepending every configured provider or favorites. Auto-derivation, favorites, the default profile, and `resolveAllConfigured` depth only fire when no explicit chain produced usable models, so a dead explicit chain still falls through to last-resort depth. (`c5e61e113`, `f3e5166a8`)
- **Stop cancels the current attempt, not the whole session.** The WebUI Stop button now respects the abort signal inside `runFallbackChain` so user cancellation halts fallback rotation, and the abort controller map is keyed by `sessionId` instead of `WebSocket` so pressing Stop only cancels the targeted session's run, not every concurrent session in the host. (`684b433e5`)

## [0.302.0] — 2026-08-08

Consolidates the intermediate `0.301.1` package bump.

### Added

- **The CLI-hosted WebUI now serves HTTP and WebSocket traffic from one port.** The host can launch discoverable child sessions for additional projects while preserving project/session identity and bounded lifecycle cleanup. (`84c3e14bb`)

### Changed

- **The public plugin inventory now reports 72 managed plugins**, matching the canonical runtime catalog: 6 core plugins, 64 suite plugins, and 2 bridges. (`2ef680672`)

### Fixed

- **WebUI Kanban detail views are more reliable.** Task trees and verification dashboards retain their selected task context, while the inspector no longer renders a duplicated action surface. (`ee972764d`)
- **OpenCode Go requests preserve sticky routing.** Provider calls now send `x-opencode-session`, keeping a WrongStack session on the same upstream model route. (`1482df22b`)
- **Shared Vitest aliases no longer corrupt prefixed package names.** Central aliases are typed and sorted longest-first, and TUI snapshots use stable dates instead of drifting with the calendar. (`6d22a42eb`, `8aac142cb`, `614b560bb`)

## [0.301.0] — 2026-08-07

The broader set of changes included in this release has not yet been specified.

### Documentation

- **Mailbox session-affinity guard documentation now matches PR #314.** The `acceptMailboxMessageForSession` contract explicitly preserves strict `!== undefined` presence checks so malformed persisted values continue to fail closed.

## [0.300.0] — 2026-08-05

### Added

- **WebUI palette system.** Appearance settings now offer emerald-gold, blue-navy, and purple-pink palettes over the light/dark theme. The selected palette persists locally, synchronizes across tabs, and applies consistently to the top bar and settings surfaces. (`bcb946c89`, `9378ba482`, `b306ff3e6`)
- **Opt-in chat-input auto-collapse.** The WebUI input remains expanded by default; users can enable a persisted Auto-collapse preference that responds to transcript updates and session transitions, then expands again at completion. The control remains reachable even while the input is collapsed. (`83142e8f8`, `efd2f6f8e`)

### Changed

- **WebUI runtime colors now use semantic theme tokens** rather than hard-coded palette values, keeping light and dark variants consistent and testable. (`67e70bf3c`)
- **Loopback WebUI and SimpleUI HTTP APIs require a token on every bind.** The instance registry supplies that token to the legitimate FleetNotifier `POST /api/fleet/ping` caller, rather than treating loopback as an authentication boundary. (`5a26cd0f2`)

### Fixed

- **Council decisions preserve reliable timeout, cancellation, diversity, and usage semantics.** Overall and per-seat budgets compose correctly; only caller cancellation produces a cancelled result; unresolved open-question disagreement remains visible; and correlation warnings use only attributable valid votes. (`4779a00bf`)
- **Fresh Council runs no longer display a previous verdict.** Reconnect replays are deduplicated, while a new seat clears stale resolution state before the next vote. (`44f846b1c`)
- **Sensitive agent-state files are protected from silent writes.** Permission helpers now recognize configuration, trust, and authentication state as protected paths. (`5a26cd0f2`)

## [0.299.0] — 2026-08-04

### Added

- **Requirements Intake, from request to submitted record.** The new `@wrongstack/requirement-intake` domain package preserves an immutable original request, tracks source-annotated normalized fields, validates LLM suggestions as proposals requiring explicit acceptance, and applies fail-closed authorization, optimistic concurrency, locking, and idempotent submission. It is available through REST, `/intake`, SDD, WebUI, and the read-only-by-default `wstack-requirement-intake-mcp` server. (`81a052383`, `e546fc402`)
- **Council-backed decisions and Kanban verification.** Core Council receives typed persona ids and a one-shot LLM orchestration seam; Kanban can now send acceptance criteria with concrete diff evidence to a multi-perspective Council verifier. A verdict never substitutes for evidence, and unresolved dispatches remain visible instead of being treated as a pass. (`8136fac09`, `f8f9e6718`)
- **Codebase call-graph tools.** Tier-1 `codebase-incoming-calls` and `codebase-outgoing-calls` traverse the SQLite reference graph to return enriched callers or callees for a symbol. They distinguish missing symbols from empty results, report ambiguity/unresolved references, preserve global ordering across chunked SQL queries, and are available through project-index dispatch paths and the public API. (`e1ef4fc0b`, `dcc3bf946`, `dc8a82383`, `89b1c5b57`, `e61515f33`)
- **First-party project-service MCP presets.** Kanban, Mailbox, and Codebase Index MCP servers can be enabled from the built-in registry with their explicit capability boundaries. (`4e976523e`, `be0b874a3`)
- **HQ Kanban visibility.** The HQ board now includes a read-only task inspector and queue-health bar. (`61c3bef46`, `f14854f81`)

### Changed

- **The CLI-hosted WebUI uses the same project-scoped Requirements Intake service as the standalone server.** Intake records are no longer unavailable merely because the browser surface was started from the CLI; hosts without a project root continue to return an explicit unavailable response. (`e546fc402`)
- **Workspace inventory now contains 29 packages and 2 apps**, with 61 built-in tools, 29 bundled skills, a 77-role roster, and 64 focused plugin exports. (`9f0ef4694`)

### Fixed

- **Kanban project daemons exit reliably.** Idle shutdown now waits for readiness where needed and routes every exit path through a bounded stop-and-exit path, preventing cleanup failures from leaving a zombie process or stale endpoint. (`2ff9a1355`, `b8864e6a1`, `eb5b41318`)
- **Worktree and SDD recovery protect evidence.** Conflict-marker detection handles CRLF and Markdown setext headings without false positives; a dirty tracked worktree is never hard-reset during rollback, and an unsafe rollback refusal hard-stops the SDD run. (`de7bb9be8`, `51a4ca708`, `022224ec9`, `6ce3b8a2`)
- **Network and UI boundaries are hardened.** HTTP execution and loopback checks use the shared IP-aware guard for SSRF-resistant validation, while HQ authentication prevents duplicate submissions and restores accessible, deliberate focus behavior. (`9c197bf18`, `18b99104f`, `c3ab1c7bd`, `c297b23c5`)
- **TUI sidebar scrolling accounts for routed panels and legacy swarm settings**, preserving visible worklist rows in narrow rails and mixed persisted configurations. (`dfe7362c7`, `7fa7bbdc6`, `f37f7e8ea`, `f1432619d`)

## [0.298.3] — 2026-08-03

Consolidates the intermediate 0.298.2 package bump.

### Added

- **Models.dev model management across WebUI and TUI.** Providers can now add a catalog model or custom definition, edit its schema inline, select the active model, remove an override, or reset it to the catalog. The persisted `modelsDev` definition is schema-validated and retained as a delta, while top-level `config.models` takes precedence over provider-local custom definitions for the same model id. (`f71ae3cfe`, `8775d7312`, `98da3cf66`)
- **TUI per-panel routing.** Every F-key panel plus Connections can be placed in the right sidebar or lower region from Settings. The sidebar presents a layered mission-control rail and accepts up to six open routed panels, with deterministic overflow visibility. (`1efb406b6`, `aef431c7d`)

### Changed

- **SAGE anchor verification batches Git blob checks** for a memory into one subprocess, preserving per-anchor results while avoiding one Git spawn per anchor. Review proposals now keep their target, reason, and suggested action in typed fields rather than overloaded tags. (`b08b2c34a`, `69d75ff19`)
- **WebUI provider settings use the row-based model editor** rather than a chips-only list, including dense filtering, catalog selection, inline editing, and translated controls in all supported locales. (`8775d7312`, `c8a8f6d28`)

### Fixed

- **Model edits preserve complete definitions.** Updates deep-merge limits and costs, preserve untouched models.dev fields, reliably persist capability toggles, classify catalog rows correctly, and discard stale catalog-search responses. Custom-model add/remove now keeps the provider allowlist synchronized. (`2ccea36a5`, `1dd2dcb7e`)
- **TUI panel routing updates and sizing are stable.** Persisted settings are used after the picker closes, fleet compatibility state remains synchronized, and nested routed panels respect the actual sidebar dimensions. (`f1f5c2d3a`, `1f54ac558`, `6199f1d53`, `a0a9f7b52`)
- **Trust boundaries are stricter.** ACP client callbacks now use bounded, fail-closed permission handling; untrusted mailbox sends cannot forge `sessionAffinity`; and saving settings to a new scope merges the destination config before writing so destination-only values are not lost. (`85953d8f4`, `4c56a88dd`, `99a39c166`, `a321a4fd2`)

## [0.298.1] — 2026-08-02

### Added

- **Kanban architecture program (Phases 0–4).** Canonical task classifier (15 queue buckets) with deterministic enforcement; board kind system (project, session mirror, SDD mirror, import, archive) with retention policies; shared dispatch service with lease fencing; parent/child atomic gate (parent cannot reach Done until all children completed); session-board prune (archive/delete past TTL); lifecycle-aware stale recovery preserving managed lifecycle stages. (`9226bb53a`, `44c9c57da`, `8638a2364`, `3e1fdfd4e`, `16d97e531`)
- **TUI: link highlighting in markdown renderer.** `[text](url)` and bare URLs are colored in accent. (`127f92abd`)
- **CLI: subcommand docs parity.** 7 missing help entries added; manifest generator script. (`2e365bfb6`)
- **Core: typed environment-variable parsing helpers** — `envBool`, `envInt`, `envFloat`, `envString`, `envEnum`. (`e655ee336`)
- **Core: unified tool error taxonomy.** Structured `ToolErrorInfo` attached to all tool error results. (`e12a16f3b`)
- **WebUI: display settings tab** mirroring TUI display fields. (`ac2ca1cba`)

### Changed

- **WebUI shell decomposition.** App.tsx split from 981 to 447 lines — WorkbenchTopbar, PanelSuspense, and ViewRouter extracted as focused modules. (`f52a67730`, `9e2016fd0`)
- **WebUI-HQ: CSS monolith consolidation.** The 4,340-line HQ stylesheet split into 6 focused style modules. (`020dfdfc8`)
- **Core: tool error results wired into executor catch blocks** — replaced voided `classifyToolError` with structured `toolErrorResult`. (`70f97f9e9`)

### Fixed

- **Security hardening (25+ fixes).** WS-001: CSRF/rebinding guard on WebUI HTTP surface; WS-002: OAuth callback HTML escaping + headers; WS-003: port-aware loopback WS origin trust; WS-004: MCP payload validation + Win32 spawn hardening; WS-005: token required for Origin-less WS clients; WS-006: ACP WebSocket authentication; WS-007: unconditional HQ secret scrubbing; WS-008: YOLO escalation chain closed; WS-009: HQ query-param tokens confined to loopback; WS-010–012: HQ auth expiry, capability gate, open-mode floor; WS-013: provider API key isolation from baseUrl changes; WS-014/022/037/053: Pages job permissions + unwired controls; WS-016: repo-committed prompts can no longer redefine the agent; WS-021/052: design.materialize write containment; WS-034: scrubber anchor derivation; WS-038: gitignore security artifacts; WS-044: HQ browser tokens stored as SHA-256 verifiers. Vault KEK leak and CI supply-chain gaps closed; atomicWrite mode ceiling and Windows ACL hardening on sensitive appends.
- **TUI: powerline-rail width budgeting** — separator cost mismatch fixed (5→2). (`3a1215c6c`)
- **TUI: silence-terminal stdout.write restore leak** in `unsilenceTerminal`. (`f294de6eb`)
- **WebUI: 8 vertical scroll containers** missing `min-h-0` constraint. (`f624c50a5`)
- **SAGE: config drift** — removed `bash` from `inject.triggers` type. (`77dbf658b`)
- **Tools: file-size caps** added to `json` and `diff` tools to prevent OOM on large files. (`0efc8d236`)

## [0.297.2] — 2026-07-31

Consolidates intermediate bumps 0.296.4 through 0.297.2.

### Added

- **Persistent version chip + update-available warning** across TUI, WebUI, and SimpleUI. (`31a0808de`, `6972df07c`)
- **Statusline: default density changed to minimum** across TUI/CLI/core/WebUI; picker and chip registry synced to rendered four-line layout. (`9f715b387`, `95e67f20e`, `c84170895`)
- **Dead-code-scan improvements** — pnpm-workspace.yaml `packages:` key scoping, barrel re-export traversal, build-output entry-point mapping to source. (`c69b9e95c`–`b431294d0`)
- **SimpleUI decomposition** — settings/prefs, mailbox cluster, worklist commands, topbar chrome, and update banner extracted into focused hooks and components. (`51d09c16b`–`4c1b398ab`)

### Changed

- **IPC socket paths shortened** for macOS `sun_path` headroom across SAGE, Kanban, Mailbox, and Chronicle daemons; endpoint-invalid surfaced in health panels. (`4649d6c94`, `4779936e7`, `318ca33e0`, `f209b6183`)
- **Coverage thresholds lowered** from 100% per-file to 90% aggregate across 6 vitest configs. (`f4606cea5`)
- **Core: HQ protocol envelope primitives** extracted to a dependency leaf. (`603a61db3`)

### Fixed

- **Core: heap-watchdog `lastMajorGcAt`** read a stale timestamp from the previous GC event. (`391dc14ea`)
- **TUI: settings picker field 42 (Read symbols)** now persists and applies live. (`725333105`)
- **Next-steps suggestions** gated on the turn final message. (`974c31597`)
- **WebUI-HQ: peer envelopes** no longer poison resume cursors; restart heuristic tightened. (`215c568a9`)
- **Architecture: phantom tools cycle** removed; regex literals in module scanner stripped. (`b01687b51`)
- **i18n: missing `endpointInvalidBadge` and `endpointInvalidRemedy`** added to 6 locales. (`d1c490d6b`)

## [0.296.3] — 2026-07-30

### Added

- **Mailbox: one project owner over local IPC.** Every CLI, TUI, WebUI, SimpleUI, Desktop, HQ, agent-loop, tool, and HTTP-bridge caller now reaches one elected project service over a deterministic Unix socket or Windows named pipe. The owner alone opens `_mailbox.sqlite`, serializes messages, per-actor receipts, agent/client presence, credentials, retention, and one-time legacy imports, and exposes PID, storage, protocol, client, request, latency, and uptime health. (`9c7fad0cb`, `a0a7d0edd`)
- **Kanban: project-scoped SQLite service and live event bridge.** Boards, assignments, presence, queue claims, revision-checked mutations, legacy import, and HQ/WebUI updates now run through one elected IPC owner. Daemon events replace board-directory watchers, reconnects trigger authoritative reconciliation, and the supervisor bridge forwards mutations without giving clients direct database access. (`248a2953e`, `941f1cd4e`)
- **Chronicle: authoritative SQLite journal.** The project Chronicle owner now stores the hash-chained event stream in SQLite, uses indexed SQL for query/facet/summary operations, performs row-level retention, imports verified legacy JSONL transactionally, and keeps the legacy reader available through `WRONGSTACK_CHRONICLE_STORE=jsonl` for migration verification.
- **SAGE: standalone MCP memory server.** New `@wrongstack/sage-mcp` package and `wstack-sage-mcp` binary expose the existing project-owned SAGE backend to MCP clients over stdio or loopback HTTP. The default surface is read-only; `--writable` explicitly enables confirm-class tools while destructive-tier tools remain hidden. (`53b7a8a5e`)
- **SAGE: unified search service and external IPC guidance.** A shared search contract now supports lexical, path, tag, kind, audience, status, importance, confidence, recency, and pagination filters, with dedicated guidance for direct IPC consumers and MCP clients.
- **TUI: service-connections panel.** `/connections` (`/conn`, `/conns`) and `Ctrl+N` open an auto-refreshing health panel for Chronicle, Codebase Index, SAGE Memory, Kanban IPC, and Mailbox IPC, including owner PID, mode, clients, active requests, queue depth, latency, and uptime. (`58de0bf8b`)
- **TUI: copy retained and streaming boxes.** Every retained chat box and active tool-stream box now exposes a copy target with virtual-scroll-aware hit testing; reasoning-hidden content is not offered as a copy target. (`46a55d009`, `ee4d28fd5`)
- **Prompt refinement: configurable pre-refine grace countdown on every interactive surface.** TUI, WebUI, and SimpleUI now share a configurable delay before the refiner LLM call (default 3 seconds; presets `0, 2, 3, 5, 8, 10`). In the TUI, **Enter** refines immediately, any other key sends as-is, **Esc** cancels, and the panel identifies the refiner provider/model. (`a73ace08d`, `555fe0104`)
- **SimpleUI: project mailbox drawer.** The lightweight browser surface can inspect unread and recent messages, see online agents and mailbox health, send direct mail, and mark read, acknowledge, reopen, or soft-delete messages through the same server-backed WebSocket routes as the other surfaces.
- **WebUI: clearer SAGE and fallback workflows.** All memories and audience-scoped guidance now occupy separate full-width tabs, tag filters collapse when inactive, SAGE tool results render as memory cards, and fallback-model references are parsed consistently across WebUI and SimpleUI.
- **TUI: live terminal-title model updates.** `/model` and `/setmodel` immediately update the idle terminal title without waiting for the next tool or provider event. (`4c1220981`)
- **Read tool: indexed symbols in advanced mode.** Advanced reads can include matching Codebase Index symbols, with CLI and TUI settings to control the additional context. (`ec9ea1db7`)
- **WebUI: durable queued-message and next-step actions.** Queued sends now survive reconnects more predictably, while next-step actions expose clearer send, edit, and dismissal behavior. (`f5d7e00b5`)
- **TUI: searchable refine-failure model picker.** Typing filters the fallback-model list so large provider catalogs remain quick to navigate. (`c86278581`)

### Changed

- **Mailbox storage is SQLite/IPC-only in production.** `RemoteMailbox` is now the sole production client and the server owns automatic compaction and credentials. Legacy JSONL messages, registrations, clients, and credentials are imported once and left untouched for recovery; production no longer writes them. (`a0a7d0edd`)
- **Core mailbox API is intentionally smaller (BREAKING).** `DefaultMailbox`, `GlobalMailbox`, `getSharedMailbox`, `_clearMailboxSingletons`, and the obsolete HQ mailbox factory are no longer public. Integrators must use `createProjectMailbox`, `getSharedProjectMailbox`, `RemoteMailbox`, or the exported project-server and credential-store contracts. (`37d8c4697`)
- **Codebase Index full rebuilds use bounded parsing and storage.** Declaration extraction uses bounded source slices, raw source is not retained, reference ownership uses binary search, force rebuilds defer redundant reference repair, and an optional short-lived parser-worker pool handles TS/JS sources. `WRONGSTACK_INDEX_PARSE_WORKERS=0..4` controls it; `WRONGSTACK_PERF_PROFILE=frugal` disables workers. On the source benchmark this reduced CPU from ~39.4s to ~30.5s, peak heap from ~243 MiB to ~139 MiB, peak RSS from ~544 MiB to ~423 MiB, and wall time from ~37.6s to ~33.1s.
- **CLI startup defers the interactive session graph.** The entry point now separates flag parsing and lightweight commands from full interactive assembly, removes the dead picker subtree, and keeps package boundaries explicit. (`f3f03a603`, `4b14fb872`)
- **TUI statusline configuration matches the rendered four-line layout.** The picker order, navigation, chip icon registry, mailbox spacing, SAGE totals, and line-four memory pipeline counters now reflect the actual status bar. (`95e67f20e`, `c84170895`, `328243559`, `bf2bef6a3`)
- **Resource profiles apply consistently.** Shared SQLite warning suppression and perf-profile cache/mmap defaults now cover additional stores; TechStack's registry cache is capped and prunes expired/oldest entries instead of growing for the process lifetime.
- **Project services expose explicit lifecycle controls.** Mailbox, Kanban, Chronicle, Codebase Index, and SAGE owners clean up stale project state, support controlled shutdown, and report richer connection health; HQ also bounds stale clients and applies WebSocket backpressure. (`4836a08c5`)
- **Codebase Index dead-code analysis follows real package entry points.** Build-output and `bin` entries map back to source, pnpm workspace parsing is scoped to the `packages:` block, and barrel re-exports are traversed without false dead-code reports. (`c69b9e95c`…`b431294d0`)

### Fixed

- **CLI: subagent teardown leak (host-subagent-factory).** `dispose()` now calls `agent.teardown()` so the per-subagent Context's `drainAgentHooks()` runs and clears the mailbox heartbeat `setInterval`, awareness-polling `setInterval`, HQ publisher connection, and `mbox.startAutoCompactTimer()` timer registered at subagent construction. Without this, every retired subagent retained 4 live timers and 1 HQ socket for the rest of the leader process's lifetime — a long-running kanban-dispatch loop with N subagents accumulated 4N timers and N HQ sockets. Two focused regression tests in `multi-agent.test.ts` pin `agentHooks.size === 0` after `dispose()` and after three sequential subagent retirements.
- **Core: Director.remove now drops its own `subagentMeta` and `priceLookups` entries.** When the Director runs without a `FleetManager` (the non-fleet fallback path used by tests and lightweight consumers), the per-subagent metadata and price-lookup Maps live on the Director itself. `remove()` previously cleared `subagentBridges`, `manifestEntries`, `usedNicknames`, `taskWorktrees`, `budgetPolicy`, and `fleetManager` — but NOT its own `subagentMeta` and `priceLookups`. The price-lookup key is derived from `subagentMeta` (provider/model), so `remove()` now resolves it before deleting the meta entry. Two focused tests in `director.test.ts` pin the per-retirement cleanup and the 50-retirement idempotence invariant.
- **Core: FleetManager.removeSubagent now drops `priceLookups` correctly.** The previous `priceLookups.delete(subagentId)` was a no-op because the Map is keyed by `${provider}/${model}` (shared across subagents using the same model), not by subagentId. `removeSubagent` now resolves the price-lookup key from `subagentMeta` (provider/model) BEFORE deleting the meta entry — order matters because `Map.delete` is a no-op on a missing key. Two focused tests in `fleet-manager-extra.test.ts` pin the per-retirement cleanup and the 50-retirement idempotence invariant.
- **TUI: useTuiActivity caches `os.cpus()` and merges the enhance animation into the timing tick.** The per-tick `useMemo` keyed on `nowTick` (10s clock) used to call `os.cpus()` to read the core count — each call allocates a fresh array. Hoisted to a module-level `CPU_CORES` constant so the per-10s tick path does zero `os` work. The loading-dot animation (`setEnhanceBusy`) used to own a SECOND independent 1s `useAnimation` interval that kept ticking even when nothing else was active, doubling the Ink render cadence during enhance. Both now share one tick (`isActive: timingActive || enhanceActive`) and `enhanceDots` is derived as `enhanceBusy ? timingFrame % 36 : 0`. Two regression tests in `use-tui-activity.test.ts` pin the shared-tick invariants.
- **TUI: `/clear` resets all session-specific UI state.** Conversation state, pending refs, memory/context counters, copy targets, panel state, token previews, and other session-bound values no longer survive into the next conversation. (`14856ac9b`)
- **TUI: failed startup closes the opened session writer.** Hydration or initialization failures no longer leave a live writer/ownership claim behind. (`da9ccdcc9`)
- **Session registry: Windows atomic publication tolerates transient locks.** Registry replacement retries bounded `EPERM`/`EBUSY` races while preserving atomic publish and exclusive live-session ownership. (`eae22feb6`)
- **Kanban: tool and lock timeouts no longer contradict each other.** The callable tool deadline now exceeds the 15-second contention lock instead of timing out at 5 seconds while a valid lock wait is still active. (`2e2883245`)
- **WebUI settings state remains synchronized.** Exhaustive-dependency handling and local-preference resets no longer capture stale values or discard unrelated settings. (`5aa2b1e13`)
- **TUI statusline memory accounting is restored.** The memory injector pipeline counters render on line four again and record totals come from the active SAGE surface capability rather than an obsolete path. (`328243559`, `bf2bef6a3`)
- **TUI history and copy affordances stay aligned.** Copy icons track retained/streaming boxes through virtual scrolling, hidden reasoning does not expose a misleading target, and the live-stream icon no longer shifts relative to its box. (`46a55d009`…`9b4d2bf84`)
- **SQLite startup noise is scoped away.** The Node experimental warning is suppressed only while loading `node:sqlite`; unrelated warnings continue to flow normally. (`375c17f8f`)
- **Chronicle legacy import isolates broken day chains.** Each day family imports in its own transaction; a hash or sequence break quarantines that entire day without repairing or partially importing it, while healthy days continue. Quarantine metadata persists, `ping` exposes the missing dates/reasons, and TUI/WebUI health reports degrade visibly instead of serving an apparently complete audit trail. Infrastructure failures still fail loudly, and failed store opens release SQLite/WAL handles before a real retry.
- **Connections health probes the canonical mailbox endpoint.** TUI and WebUI now derive the mailbox pipe from the project data directory, matching the daemon owner, instead of probing a second endpoint from the repository root and reporting a healthy live service as sleeping.
- **Security Scanner bounds file-head reads.** Large-file discovery no longer requires loading complete files when only a bounded prefix is needed.
- **Fallback and session messages are normalized across browser surfaces.** Provider/model references, rendered next steps, SAGE blocks, and session-swap guards now preserve the active session and avoid showing protocol text as chat content.
- **Subagents share provider quarantine state.** CLI, runtime, Chimera, and WebUI-created subagents now receive the host `ProviderModelStatusTracker`, preventing rate-limited models from being retried through an isolated fallback path. (`90bcb3738`)
- **Todo checkpoints keep session and trace identity separate.** TUI resumes and WebUI session switches rebind the checkpoint store without leaking todos across sessions or confusing trace IDs with session IDs. (`2368e9873`)
- **Long-running state remains bounded.** Context file-tracking collections, pending tool status, Chronicle stream state, and Kanban listeners now have caps, expiry, or independent stale-state cleanup. (`d253c0e38`, `8b52dbb97`, `499e949dd`)
- **SAGE ignores writes to already-closed client sockets.** Broadcast and error-response paths contain socket teardown races instead of crashing the project service. (`d6369f459`)
- **TUI branch-switch notices flow through conversation state.** Git branch changes are journaled consistently rather than bypassing the retained conversation state. (`5f8b9ad91`)
- **CLI storage observability distinguishes routine activity from failures.** Expected persistence telemetry stays quiet while actual storage errors remain visible. (`ba60a6a56`)

### Tooling

- **CI warms workspace distributions before TUI heap-soak and Playwright E2E jobs.** Tests that import built package entrypoints no longer start against missing/stale `dist` output. (`30961bcf4`)
- **Windows SQLite cleanup tests retry WAL/SHM removal.** Kanban teardown now tolerates short-lived `EBUSY` locks, and the test-type ratchet fixtures match the current contracts. (`e1692a4a6`, `6a64aa338`)
- **Architecture guards enforce single-owner project services.** New mailbox/Kanban daemon boundaries reject direct production store construction and public API snapshots pin the smaller mailbox surface.

### Documentation

- Added the mailbox single-owner/SQLite architecture, Chronicle SQLite journal design, SAGE direct-IPC and unified-search guides, the standalone SAGE MCP architecture/safety/tool references, and Telegram broker ADR plus operations runbook. (`936818b00`, `a862225b2`)

## [0.296.2] — 2026-07-28

### Fixed

- **Core: parseHqFrame test retry under full-suite worker contention.** Added `retry: 1` to the `parseHqFrame` describe block — the 5 intermittent failures only appear under full-suite load (1,829 files, 25% maxWorkers) and pass in isolation; the retry lets transient contention self-heal without masking real regressions. (`479e13d2c`)
- **Core: ChronicleRemoteJournal test retry under full-suite worker contention.** Added `retry: 1` to the `ChronicleRemoteJournal` describe block — the 4 intermittent `this.client.call is not a function` failures only appear under full-suite fork-worker load with `vi.useFakeTimers()` and pass in isolation. (`ef77a61b1`)
- **Core: ChronicleMetricsStore test retry for Windows SQLite EBUSY races.** Added `retry: 1` to the `ChronicleMetricsStore` describe block — the 5 intermittent failures are Windows SQLite WAL file-locking races (`EBUSY` on `metrics.db-shm` unlink) under parallel test workers; all 4 tests pass in isolation. (`ef77a61b1`)

## [0.296.1] — 2026-07-27

### Added

- **Chronicle: per-project telemetry server.** CLI/TUI producers now batch scrubbed Chronicle event envelopes over local IPC to one project owner, which serializes the hash chain, rotation and retention while owning a single file watcher, query cache, and metrics projection. Coding Intelligence queries use the same server, with the in-process journal retained as an explicit source/dev fallback.
- **WebUI Connections health.** Settings now reports WebUI, Chronicle, Codebase Index, and SAGE project-service ownership, mode, PID, storage, watcher, queue, client, request, and latency health from one refreshable screen, while distinguishing required services from on-demand sleeping services.
- **WebUI Context Window Editor.** Zustand store, React component, and server-side handler for interactive context-window message removal with validation, repair preview, and conflict detection. (_Note: shipped in `f08d71c32` alongside the TUI interrupt-controller test due to a staging overlap._)
- **Mailbox: Global Mailbox P0 contract repairs.** Foundation-layer rewrite with v2 read projection, version-fence enforcement, compaction preservation, security gate, multiprocess concurrency, and rollback compatibility. (`92215fa2a`, `263e15cfc`, `754410b6e`)
- **Provider status: 429 quarantine and waiting-room panel.** Immediate 429 quarantine with prose reset-hint parsing, sibling-model quarantine on account-level quota exhaustion, and a WebUI waiting-room panel. (`eee3e61a9`, `e68ed3f41`)
- **Storage: session ID and name resolution.** Dedicated session ID resolution module wired into session store and agent loop, plus session name resolution, content preview, and enhanced recovery metadata. (`c8e14c60a`, `f55cfc1f3`)
- **Chimera: review report tracking.** Lifecycle and finding commands for review report tracking. (`404b3a333`)
- **Prompts: lite and pro system variants.** New lite system prompt variant and system-pro prompt selection via `systemPrompt.variant` config. (`57739604d`, `cd17dde7a`)
- **SimpleUI: art-deco design overhaul.** Full interface overhaul with art-deco design system aligned to the corporate brand palette. (`e0d8025bb`, `0b61ee317`)
- **CLI: ECONNRESET handling.** `ECONNRESET` is now handled as a broken pipe on Windows instead of crashing. (`012518ce0`)
- **TUI: dedicated `useSessionInterruptController` test suite.** 8 tests covering `abortLeader` streaming-ref cleanup, `resetSession` full reset (including `tokenPreviewsRef`), and teardown neutering. (`4f04ff663`)

### Changed

- **Monorepo: large-scale module decomposition.** Extracted focused modules across 10 packages — desktop (runtime groups, project picker, path resolution), CLI (REPL rendering, memory commands, subcommand help), core (fallback tools, session store, config loader, agent identity), TUI (input validation, status bar formatting, settings picker), WebUI (kanban board, code map, agent office, agent roster), tools (kanban contracts, codebase index writer), and SAGE (SQLite store helpers). No behavioral changes; all existing tests pass. (`e6cc6cc7b`…`2f9fd40aa`, 19 commits)
- **Dependencies: workspace refresh.** All workspace dependencies refreshed to latest compatible versions. (`14f7b72b2`)

### Fixed

- **TUI: Map/ref leaks in fleet bridges, abort handler, and `/clear`.** Four related fixes for long-running sessions with heavy subagent fan-out: (1) `use-director-fleet-bridge` now calls `finalizeTurn()` on `subagent.removed` before cleanup so force-terminated agents still commit their final chat message, and clears `labelsRef` on effect teardown via a `seen`-Set; (2) `use-subagent-events` tracks all ref-touching subagent IDs in a `seen` Set and clears `labelsRef`/`ctxDispatchRef` on effect teardown; (3) `abortLeader()` clears `streamingTextRef`, `streamSegmentsRef`, `pendingDeltaRef`, and `flushTimerRef` immediately after abort since the normal `provider.response` cleanup never fires on a mid-stream abort; (4) `resetSession()` clears `tokenPreviewsRef` on `/clear` so stale attachment previews don't survive across conversations. Verified by heap-soak benchmark (plateau slope ≈ 0 at 2,000 entries) and full TUI suite (244 files, 3,784 tests). (`7f1db9d1d`, `c82089abd`)
- **Coordination: lifecycle leaks and concurrency isolation.** Closed partial-spawn orphan-agent and controller-entry leaks, three lifecycle leaks in budget policy and collab controllers, and isolated concurrent collab sessions with ownership guards on all event filters. Fixed `removeNode` dependent-readiness ordering so dependents transition to ready. (`023fdf38d`, `77c4ee7f1`, `50fbf65a7`, `f54d3f585`)
- **TUI: harden `extractSageBlock` trailing-whitespace tolerance.** Trailing blank/whitespace lines after the SAGE block no longer cause the strict `every()` check to reject the entire block, leaking SAGE content into tool output. (`d248d7305`)
- **CLI: flush conversation journal before clearing session state.** Prevents data loss when `/clear` races with the journal writer. (`9443c1df3`)
- **Mailbox: `isFanOutRecipient` base-alias matching.** Now catches base aliases, not only exact agent IDs. (`76c5816f0`)
- **CLI/Core: ignore aborted output consumers.** Prevents unhandled rejection noise when a run is interrupted mid-stream. (`bf3b8f08b`, `4f466d026`)
- **Plugins: pass vault to built-in plugins.** Built-in plugins now receive the vault reference. (`f449cef48`)
- **Sync: harden cloud synchronization.** Improved error handling and retry logic. (`1b6246140`)
- **SimpleUI: consume rendered next steps.** Next-steps blocks are now properly consumed instead of rendered as raw text. (`2388bea47`)
- **Autonomy: advance past stalled todos.** The autonomy engine no longer gets stuck on a stalled todo item. (`211bf84a2`)
- **Skills: invalidate SkillLoader cache after create/edit.** The skill loader cache is now invalidated after `skills.create` and `skills.edit`, and the build-once guard in the system prompt builder was removed. (`b2b6d2ec9`)
- **Core: harden agent config and manifest data contracts.** Stricter validation of agent configuration and knowledge manifests. (`225510c41`)
- **Chimera: remove hard-coded review fallbacks and unused symbols.** Cleaned up review fallback logic and removed unused symbols causing `check:test-types` failure. (`083e09d48`, `e4f0020f6`)

### Tooling

- **CI: TUI heap-soak regression gate.** New `tui-heap-soak` job runs the quick profile (120 entries, 2 plateau samples at 72/160 columns) and asserts plateau slope stays within ±512 KiB/sample and mounted heap stays under 50 MiB. Wired into the composite CI Gate. (`07da8dc74`)
- **Architecture: regenerated snapshots.** Core API, hotspot, and test-typecheck baseline snapshots regenerated from committed state. (`fff22edd9`)

## [0.296.0] — 2026-07-25

### Added

- **Chronicle: derived metrics store.** A disposable SQLite projection (`<chronicle>/metrics.db`, node:sqlite/WAL) turns the raw journal into queryable aggregates — `provider_daily` (per provider×model×day attempt/success/failure/retry/fallback counts, tokens, duration stats), `task_outcomes` (status, timing, retries, board/run/session lineage, files touched), `file_lineage` (each mutation with full session/agent/task/board/tool/model attribution), and `token_cost` (latest cumulative cost per scope). Ingest is incremental via per-partition byte offsets, so raw partitions can be purged by retention without losing metrics. `wstack chronicle metrics [providers|tasks|files|summary]` and the `chronicle.metrics` WebUI message expose it; the Coding Intelligence dashboard gains Model-reliability and Task-outcomes strips fed from the store instead of re-scanning the journal.
- **Chronicle: task/kanban file lineage.** `file.event` mutations are now persisted with `scope.kanbanBoardId` and task attribution, and `kanban.*` events join the durable coding-signal set, so "which session, board, and task caused this file change" is answerable directly from scope filters.
- **Chronicle: journal retention.** `chronicle.retentionDays` (default 30, floored at 7, `0` disables) arms the existing checkpoint-safe auto-purge, which previously had no configuration surface.
- **CLI: dedicated session-registry wiring module.** Session-registry setup was extracted from `cli-main.ts` into `./wiring/session-registry.ts` (`setupSessionRegistry`) for a clearer startup composition. (`99e6d83aa`)
- **Agent roster: headless consolidation.** Role learning entries can be consolidated headlessly via an LLM synthesis pass, with live WebSocket broadcast and a debounced roster refresh. (`29ebd6a5d`)
- **Config: dedicated config-type modules.** Config types were split into focused files, and new `ModelRuntimeConfig` exports were added. (`60dca9df1`)
- **Goal: duration-realism assessor.** A new assessor evaluates whether a goal's estimated duration is realistic. (`d469c5483`)
- **Goal WS handler: chimera auto-review.** Completed goal tasks now trigger an automatic chimera review pass. (`3e19e7276`)
- **Docs: full README rewrite** covering architecture, scale, and comparison sections. (`4fc05b70d`)

### Changed

- **Directory rules: explicit empty tool allowlists now deny all tools.** A rule in `.wrongstack/directory-rules.json` with `allowOnlyTools: []` is treated as an intentional deny-all constraint. Remove `allowOnlyTools` from a rule to impose no allowlist constraint; use a non-empty list to permit only the named tools.
- **Kanban decomposition: empty command markers remain manual checks.** Success criteria containing only a dollar-sign marker, `run:`, `verify:`, or `cmd:` (with optional whitespace) are no longer classified as executable command checks; command markers must be followed by command text.
- **WebUI i18n: full SettingsPanel locale parity.** All SettingsPanel locale files were restructured to 456/456 key parity, Spanish features/subtitle and German locale strings were translated, and `PluginToggleList` was wired into the context tab. (`bc020d035`, `d232e53c6`, `dbd0ecf22`, `215b9e3f9`, `fa5bfce52`)

### Fixed

- **Chronicle: fleet snapshots dominated journal volume.** `session.agents_updated` (a full-fleet state snapshot fired on every flush, ~76% of journal bytes) and `network.request.started/completed` are now reduced to windowed rollup aggregates instead of persisted raw; `provider.attempt.started`'s prompt manifest records its tool-name roster once per `manifestHash` rather than re-embedding it every attempt. Combined with retention, steady-state journal growth drops ~75%.
- **Chronicle: partitions over ~512 MB could not be purged or verified.** Entry verification read each partition into a single string, exceeding V8's maximum string length on large legacy partitions and leaving `purge`/`verify` permanently unable to process them; verification now streams line by line.
- **Chronicle: `provider.fallback` produced a blank-identity metrics row.** The event carries its provider identity under `attributes.from`, not top-level runtime, so the metrics store recorded fallbacks under an empty `('', '')` key; they are now attributed to the provider fallen back from.
- **ProviderError duck-type guard across package boundaries.** Added `ProviderError.isProviderError()` static method that checks structural properties (`name === 'ProviderError'`, `status`, `retryable`, `kind`) rather than relying solely on `instanceof`, which can fail when npm hoists duplicate `@wrongstack/core` copies at runtime. Updated 7 critical `instanceof ProviderError` call sites in `provider-runner.ts`, `fallback-model.ts`, `retry-policy.ts`, and `isContextOverflowShaped()` to use the combined guard. (#304)
- **`fallbackAuto: false` config now respected.** `fallbackCandidates()` previously used `!opts.closedWorld` instead of the actual `config.fallbackAuto` value, and unconditionally appended smart-defaults. Now resolves `effectiveFallbackAuto` from `config.fallbackAuto` and only appends smart-defaults when true. (#305)
- **SSE `TypeError: terminated` now normalized to retryable ProviderError.** `WireAdapter.stream()` wraps `yield* this.parseStream()` with error normalization so transport errors (`terminated`, `fetch failed`, `ECONNRESET`, `ETIMEDOUT`, `UND_ERR_*`) become retryable `ProviderError(status=0, kind=network)` instead of escaping as raw `TypeError`s that bypass retry and fallback. (#306)
- **WebUI Chimera toggle defaults to disabled.** `context-meta.ts` now uses `chimeraExt?.['enabled'] === true` (strict opt-in) instead of `!== false`, matching the plugin's `defaultState: 'inactive'`. (#307)
- **`--desktop` no longer crashes with `ERR_INVALID_URL`.** `rendererIndexPath()` now returns a `file://` URL (via `new URL(...).href`) instead of a bare filesystem path, fixing Electron's `loadURL()` requirement. (#293)
- **TUI long-prompt input supports vertical scrolling.** Added `MAX_VISIBLE_ROWS=10` cap with scroll-offset tracking that auto-follows cursor position, a scroll indicator in the bottom frame, and Home/End navigation support. (#295)
- **WebUI-server prefs validation.** Added missing display-only prefs to the validation whitelist, fixed `modelAvailabilitySchedule` typing, moved `groupToolCalls` / `showThinkingLogs` into `BOOLEAN_PREF_KEYS`, and moved `modelAvailabilitySchedule` into `ARRAY_PREF_KEYS`. (`b2a03f2fc`, `98464199d`)
- **WebUI settings tabs.** Fixed nested `TabsContent` in `BasicSettingsTabs`, corrected accent-color i18n keys, and removed an unused `TabsContent` import. (`dbd0ecf22`, `215b9e3f9`)
- **Tests: WebSocket handshake in `handleMessage` calls.** `handleMessage` calls now pass a `WebSocket`, with protocol counts and mock syntax updated to match. (`e6716108b`)

## [0.295.0] — 2026-07-23

> The **repository identity, shared HQ Kanban, Brain control plane, and indexed
> memory release**. Projects now carry a clone-stable identity, HQ provides a
> cross-machine Kanban workspace, Brain decisions become configurable and
> replayable, and SAGE defaults to indexed SQLite/FTS5 storage. The release also
> hardens deterministic verification and aligns every package, app, README, and
> website surface to `0.295.0`.

### Added

- **Repository-stable project identity.** `.wrongstack/project.json` carries a committed `proj_<ULID>` across clones, worktrees, forks, and machines, so HQ merges their telemetry and Kanban snapshots under one project without per-machine alias configuration. `wstack project id|init|rekey` and `/project id|init|rekey` expose the lifecycle; explicit rekeying lets a fork become an independent HQ project. Existing `hq.projectAlias` identities remain a fallback when no committed identity exists.

- **HQ shared Kanban view.** The HQ dashboard now exposes a dedicated read-only Kanban workspace with project and board selection, live snapshot-triggered refresh, periodic reconciliation, WIP signals, task metadata, and responsive columns. Boards are loaded through the project-scoped Kanban API, so every clone or machine carrying the same committed project identity sees the same project board.

- **TUI: soft half-block wordmark.** The startup banner's `WRONGSTACK` pixel face is now designed on a 5×5 grid with 2-bit density (empty / lower-half `▄` / upper-half `▀` / full `█`). Each cell renders across two terminal rows, doubling the vertical resolution to 10 rows so diagonals and curves fade through half-blocks instead of the previous hard "either fully lit or fully blank" look. The 53-column footprint and 65-column layout breakpoint are unchanged.

- **Brain: deterministic rule tier.** `brain.rules` is evaluated before anything that costs tokens — match on source, risk band, fallback, offered options and question/context patterns; `defer` carves exceptions out of broader rules. An invalid pattern disables only its own rule and is reported via `/brain rules`.
- **Brain: replay trace.** `brain.trace` records one JSONL row per decision — every tier the ladder ran, every pool target called (including the failures the fallback loop swallowed), every council seat's vote, timings and tokens. Rows convert to `BrainEvaluationCaseV1` fixtures for offline replay. Disabled by default; `content: none | redacted | full`.
- **Brain: decision provenance and `/brain stats`.** `brain.decision_*` events now carry the resolving `tier`, so deterministic decisions can be told apart from ones that cost a provider call.
- **Brain: LLM quality gate.** Empty or hedging responses ("I don't know", "insufficient evidence") are no longer presented as decisions; optional `minConfidence` floor; configurable `maxTokens`; `denyIsTerminal` distinguishes a genuine model refusal from a dead pool.
- **Brain: LLM circuit breaker.** A dead pool previously cost `models.length × decisionTimeoutMs` on *every* decision; it is now skipped after N consecutive failures, with a half-open probe and per-target health ordering.
- **Brain: decision cache.** `brain.cache` (off by default) replays a previous council/LLM verdict for an identical repeated question. Deterministic tiers and `ask_human` are never cached, and a decision the ledger later observes to have failed is evicted.
- **Brain: configurable heuristics, monitor and escalation.** `brain.heuristics` switches each built-in pattern individually (plus a custom resolution vocabulary); `brain.monitor` gains `enabled`, `policy` (`llm | steer | observe`), per-signal toggles, `fileEditTools`, and the previously unreachable `errorStormWindowMs` / `stallCheckIntervalMs`; `brain.terminalPolicy` selects the headless escalation variant.
- **Brain: remaining council/ledger knobs.** `council.perCallTimeoutMs`, `maxConcurrency` (previously pinned at 3), `distinctness`, `judgeMaxTokens`, custom `seats`; `ledger.maxMemoryEntries`, `interventionRetryWindowMs`.
- New `/brain` subcommands (`stats`, `rules`, `heuristics`, `llm`, `trace`, `cache`, `escalation`, `monitor`), with matching controls in the WebUI Brain settings and the TUI Brain panel.

### Fixed

- **Brain: `maxAutoRisk: 'all'` behaved as `'high'`.** The ceiling was looked up in a table keyed by *request* risk, which has no `all` entry, so it silently resolved to the fallback level — `critical` requests were auto-denied by the very tier configured to be permissive, and never reached the LLM.
- **Brain: Brain settings changes deleted un-surfaced config blocks.** `apply()` persists the whole canonical config, and its builder omitted `brain.trace`, `brain.llm` and the new `council.*` fields, so changing any Brain setting erased them from the user's config file. A round-trip guard now asserts the property for every top-level and nested field.
- **Brain: council token usage always reported zero.** The council adapter's LLM caller discarded provider usage and hardcoded `{input: 0, output: 0, total: 0}`, making the cost of every council decision structurally invisible.
- **Brain: file-churn signal never fired for non-standard edit tools.** The tracked tool names were a fixed set; hosts whose edit tools are named differently got no churn detection and no way to notice.
- **Brain: the single-LLM prompt had no trust boundary.** The council voter prompt marked question/context as untrusted evidence; the single-model tier did not, while the monitor injects raw tool output straight into that context.
- **Brain: truncated responses became decisions.** A response cut off at the token budget was accepted as a verdict; `stopReason: 'max_tokens'` is now surfaced.

### Changed

- Super Memory now defaults to the indexed SQLite/FTS5 backend. Existing JSONL records migrate automatically; `engine: "jsonl"` remains available as an explicit compatibility option and as a fallback when `node:sqlite` is unavailable.
- Chronicle WebUI facet aggregation now scans each journal snapshot once for all requested fields instead of re-reading every partition once per facet; older servers remain supported through the existing single-facet protocol.
- Codebase watcher bursts now batch files whose debounce windows expire together into one worker/SQLite index operation while preserving per-file debounce behavior.
- Session listings now reuse cached summary arrays and incrementally consume appended `_index.jsonl` ranges, avoiding full index reparses after cross-process session updates.
- Chronicle file observation now hashes project files with bounded concurrency and reuses complete rescan fingerprints, eliminating the second stat/read/SHA-256 pass when `fs.watch` omits a filename.
- `loadPlugins()` now returns a `PluginHostHandle` (with `.loaded`, `.failed`, `.dispose()`, `.disposed`) instead of the loose `{ loaded, failed }` object. Destructuring `const { loaded, failed } = await loadPlugins(...)` remains compatible. `unloadPlugins()` is deprecated — prefer `handle.dispose()` for unambiguous host-scoped teardown.
- Kanban verification now keeps package managers and runtimes out of the generic shell allowlist, invokes only locally resolved Vitest/Jest entrypoints with argv-safe spawning, treats nonzero runner exits as failures, drains output deterministically, and terminates timed-out process trees.
- **All release surfaces aligned to `0.295.0`** — the root, 21 packages, 2 apps, website manifests and structured metadata, README highlights, website changelog, and this changelog report the same current release.

## [0.293.0] — 2026-07-20

> **API stabilization patch.** Deprecated compatibility shims are removed,
> the permission model is safe-by-default, structured logging replaces
> ad-hoc `console.*` calls, and the OpenAI tool-call adapter no longer
> emulates legacy bugs. See
> [`docs/migration/v0.293.0.md`](docs/migration/v0.293.0.md) for the full
> migration guide.

### Security
- **ACP permission policy is now safe-by-default** — `ACPSession` defaults to
  `readOnlyPermissionPolicy` instead of auto-approving everything. Trusted
  paths (Director, `/acp` slash, `wstack acp spawn/parallel`) explicitly opt
  into `defaultPermissionPolicy`. New or unknown callers get read-only by
  default ("deny by default, allow by exception").
- **`execFileSync` replaces `execSync`** in `cli-main.ts` — eliminates the
  shell-injection surface for the git-branch probe. Arguments are passed as
  an argv array, never parsed by a shell.
- **Home-directory startup guard** — `wstack` now refuses to start when the
  current working directory is the user's home directory (`%USERPROFILE%` on
  Windows, `$HOME` on Linux/macOS). Instead of silently creating a `.git`
  repo at the top of the filesystem and treating every file under it as
  project state, it prints a red warning ("This is not a working directory")
  and exits with code 1. Utility subcommands (`wstack auth`, `wstack version`,
  etc.) are unaffected — they dispatch before the guard fires.

### Removed (BREAKING)
- **`jsonArgumentsBuggy` option removed from the OpenAI tool-call adapter**
  (**BREAKING**) — `FromOpenAIOptions.jsonArgumentsBuggy`, the matching
  conditional bug emulation in `from-openai.ts`, and the entry in
  `openai-compatible.ts`'s `VALID_QUIRK_KEYS` are all gone. Providers that
  previously passed `{ quirks: { jsonArgumentsBuggy: true } }` to emulate the
  legacy OpenAI Realtime/Responses `arguments: "{}"` quirk now always receive
  the raw `arguments` string untouched. Drop the key from provider configs or
  the adapter will ignore it silently (no error). See
  `docs/plans/breaking-changes-next-major.md` for the full rationale.
- **`streamFleet` boolean removed; replaced by `fleetChatVerbosity` enum**
  (**BREAKING**) — The `AutonomyConfig.streamFleet` boolean, the
  `FleetStreamController.enabled`/`setEnabled` API, and the `LiveSettingsInput.streamFleet`
  field are all gone across core, cli, tui, webui, and webui-server. Use
  `fleetChatVerbosity: 'off' | 'full'` and `setMode()` instead. The WebUI
  local-prefs store includes a v10 migration that maps legacy
  `streamFleet: true → 'full'` and deletes the old key. `/settings stream-fleet`
  and `/agents chat` slash commands now use the enum directly.
- **`yoloDestructive`, `forceAllYolo`, and `confirmDestructive` removed**
  (**BREAKING**) — These were no-op compatibility fields on
  `PermissionPolicyOptions` and the runtime container's permission interface.
  YOLO mode already auto-approves every non-denied tool call (including
  destructive ones) via the sole `yolo: boolean` toggle. The
  `DefaultPermissionPolicy.setYoloDestructive`/`getYoloDestructive`/
  `setConfirmDestructive`/`getConfirmDestructive` methods are also gone.
- **Deprecated API aliases removed** (**BREAKING**) — `CodexRefreshedTokens`
  (use `OAuthRefreshedTokens`), `setCodexTokenPersister` (use
  `setOAuthTokenPersister`), `ProviderAvailability` (use `ProviderHealth`),
  and `HookRunnerOptions.allowShell` (use `allowNonPolicy`) are all gone.
  None had any consumers in the codebase.

### Added
- **Alibaba Token Plan Personal Edition provider** — 11 models (Qwen, GLM,
  DeepSeek, Wan2.7, HappyHorse) with drift-guard test coverage.
- **WebUI OAuth device-flow experience** — provider sign-in shows device codes,
  polls authorization state, reports progress and failures, and labels OAuth
  provider types consistently across settings and supported locales.
- **Richer context and memory inspection** — the WebUI replaces its inspector
  with an agents sidebar, adds a fullscreen memory graph, and redesigns context
  dashboards with detailed memory/token breakdowns. The TUI context panel and
  status bar expose the same information with clearer layout and thresholds.

### Changed
- **Modern token-saving tiers** — models with 128k-or-larger context windows use
  minimal prompt trimming instead of the legacy aggressive tier, retaining full
  capabilities while reducing recurring prompt overhead.
- **Prompt-cache defaults are optimized** — stable identity, tool-usage, and
  environment blocks carry cache markers; OpenAI prompt caching is enabled and
  cache lifetime defaults to one hour.
- **Structured Logger migration** — `console.*` calls in `phase-orchestrator`,
  `llm-selector`, `models-registry`, `selective-compactor`, `compaction-core`,
  and `compactor.ts` (HybridCompactor) + `intelligent-compactor.ts` now use the
  structured `Logger` interface. All three compactor classes wire
  `setCompactionDebugLogger(this.logger)` in their constructors.
- **TUI status presentation is calmer and denser** — memory context moves into
  the dedicated fourth status line, utilization uses a five-level Catppuccin
  progression, and the thinking-word animation uses a softer pastel palette.

### Fixed
- **Context visualization edge cases** — percentage bars are clamped, duplicate
  status-section decoration is removed, and the WebUI context modal no longer
  captures a stale timeout closure.
- **All release surfaces aligned to `0.293.0`** — workspace manifests, apps,
  README highlights, changelog data, migration docs, and website metadata now
  identify the same current release.

## [0.292.1] — 2026-07-20

> The **fresh coordination and resilient fallback patch**. Mailbox HTTP clients
> avoid stale retained messages by default, provider fallback reacts more
> accurately to quota and endpoint failures, and the browser interfaces gain
> smaller internal seams plus clearer user-message presentation.

### Added
- **Mailbox HTTP look-back controls** — `/mailbox/query`, `/mailbox/check`, and
  `/mailbox/events` accept `?sinceMs=<milliseconds>`. The standalone bridge and
  HQ gateway default to a one-hour window, `sinceMs=0` requests the full retained
  history, and positive overrides are capped at seven days. The same cutoff is
  applied before acknowledgements and to live SSE events so filtered messages
  are neither exposed nor marked read accidentally.
- **Mailbox bridge contract coverage** — router, HQ mutation, bridge mutation,
  and staged-source guard tests pin query forwarding, validation, timestamp
  filtering, acknowledgement behavior, and the public look-back constants.
- **SimpleUI component and hook seams** — agent/session selection, model
  selection, composer actions, file mentions, image attachments, and sticky
  scrolling now live in focused hooks and components with dedicated tests.

### Changed
- **SimpleUI composition is slimmer** — the main application now delegates its
  roster, model, composer, attachment, mention, and scroll behavior without
  changing the surrounding session workflow.
- **WebUI user-message surfaces are transparent** — standard and watch-mode
  user bubbles retain their primary-color border and directional corner while
  using normal foreground colors for readable links, code, and blockquotes.

### Fixed
- **Provider quota parsing is more complete** — retry delays and exhaustion
  signals embedded in provider response bodies are recognized, including
  usage-limit and rate-limit-exceeded wording.
- **Fallback routing rechecks live state** — provider availability is evaluated
  before each fallback attempt instead of relying on an earlier snapshot.
- **Endpoint-level 502 handling distinguishes outages from lost connectivity** —
  reachable-network failures enter the provider waiting room, while genuine
  connectivity loss avoids incorrectly penalizing the endpoint.
- **All release surfaces aligned to `0.292.1`** — workspace manifests, app
  packages, website metadata and release content, README highlights, and this
  changelog now report the same current version.

## [0.292.0] — 2026-07-20

> The **task-aware memory, context resilience, and HQ auth forensics release**.
> Super Memory retrieves project knowledge only when the current task calls for
> it, context management adapts to real gateway limits, and HQ authentication
> audit entries can be tied back to a secret-safe projection of persisted state.

### Added — HQ auth audit forensic tie-back (`contentHash`)
- **`contentHash` field on `HqAuthAuditEntry`** — every audit entry now carries
  a SHA-256 hash of the redacted `auth.json` projection, letting an operator
  reviewing `auth-audit.jsonl` tie an entry back to the exact on-disk state
  that produced it without the log ever holding derivable token material.
- **`hqAuthContentHash` helper + `HQ_AUTH_CONTENT_HASH_REDACTED` sentinel**
  (exported from `@wrongstack/core`) — the helper computes the hash over a
  projection where raw token strings, `passwordHash`, and `cookieSecret` are
  replaced by the sentinel, so two files that differ only in secrets hash
  identically. Re-derivable from the current `auth.json` via
  `hqAuthContentHash(await readHqAuthFile(dir))`.
- **Five emission sites carry `contentHash`** — `first-run` (browser + client)
  and `password-rotate` in `auth-store.ts`, `expired-prune` (browser + client)
  in `hq-server.ts`, and `token create` / `token revoke` in the `wstack hq`
  CLI handler. Every `kind` in the `HqAuthAuditKind` union now has at least
  one emission site with forensic tie-back. All five re-read the persisted
  file after writing (rather than hashing the in-memory snapshot) because
  `writeHqAuthFile` re-stamps `updatedAt` on the persisted payload.
- **`wstack hq audit verify` CLI helper** — re-derives the contentHash from
  the current on-disk `auth.json` and prints it alongside the resolved file
  paths, so an operator can compare against audit entries without writing a
  script. Exits 1 with an honest `(unavailable)` message when `auth.json` is
  missing (distinguishing it from the unreadable/malformed case).
- **Projection-shape snapshot test** — `auth-store-content-hash.test.ts` pins
  a known `(file → hash)` pair so any future change to the redacted projection
  (field set, key order, sentinel value) surfaces as an intentional test
  update rather than a silent hash migration across every deployed audit log.
- **`hq audit verify` test coverage** — `hq-audit-verify.test.ts` (7 cases)
  pins the output format, both exit-code paths, and the CLI-to-core hash
  contract.

### Changed
- **Task-aware Memory Injector** — on-demand retrieval now combines concrete
  tool paths/queries with live todo and Kanban state, expands direct seeds via
  graph and structural anchors, prefers long-lived project knowledge, and
  records pressure/budget/candidate/injection measurements. Every run now emits
  a bounded decision trace: the TUI renders activation/injection cards and the
  WebUI keeps the latest 50 runs as inspectable widgets with tag/anchor match
  reasons, confidence, freshness, importance, persistence, score, rejection
  reason, and character budget details. Activation (selected) and injection
  (actually written into context) are tracked separately. The trace stays outside model context. The normal
  budget rises to 8 diverse hints / 2800 characters and contracts near context limits.
- **Super Memory is on-demand by default** — ordinary turns no longer receive
  memory automatically; bounded, relevant active hints are attached only after
  matching file, search, edit, or shell tool calls. Deleted tombstones never
  enter model context, while stale hints are limited to mutation warnings.
- **Gateway-specific context limits are learned after overflow** — when a route
  rejects a request below the model catalog's advertised window, the session
  adopts the observed effective ceiling for subsequent context reporting and
  compaction instead of continuing to use the inflated catalog denominator.
- **Selective compaction keeps a refined working set** — selector previews span
  old constraints and the current tail, recent working pairs are protected in
  code, and collapsed tool exchanges retain bounded file/error evidence without
  carrying their raw payloads forward. Rewrites remain threshold-driven to
  preserve prompt-cache stability between compactions.
- **Active-profile settings routing is consistent** — CLI, TUI, WebUI, auth,
  provider, plugin, and MCP configuration mutations target the selected profile
  instead of treating the root bootstrap file as a settings store.
- **Context reporting and interface state are more reliable** — `/context`
  opens through the TUI panel path, status-line accounting uses the effective
  provider context, and derived WebUI fleet selectors retain stable snapshots.
- **All release surfaces aligned to `0.292.0`** — workspace manifests, app
  packages, website metadata and release content, README highlights, and this
  changelog now report the same current version.

## [0.291.1] — 2026-07-19

> The **explainable permissions and runtime hardening release**. Permission
> decisions are now inspectable before execution and recorded after execution;
> autonomy has an explicit opt-out; Super Memory gains safe maintenance tools;
> and provider routing, profile migration, TUI behavior, and session replay are
> more resilient under real-world workloads.

### Added — permissions, autonomy, and operations
- **Read-only permission explainer** — `wstack permissions explain` evaluates a
  proposed tool call through the effective permission policy and returns a
  structured decision trace without executing the tool.
- **Chronicle permission decisions** — effective allow, confirm, and deny
  outcomes are recorded so operators can audit which policy governed a tool
  call and why.
- **Explicit YOLO opt-out and first-run disclosure** — `--no-yolo` and
  persisted `yolo: false` provide a clear override, while the first interactive
  launch explains the selected behavior. Explicit deny rules continue to win.
- **Super Memory maintenance workflow** — memory listing is paginated, deleted
  record purging is opt-in, embedding backfill is idempotent, and
  `scripts/super-memory-maintenance.mjs` provides a dedicated maintenance entry
  point for large stores.

### Added — bundled operational skills
- **`auto-review` and `mnemosyne` now ship with `@wrongstack/core`** — their
  project-independent instructions and Mnemosyne agent prompt resource are
  available in every WrongStack project instead of remaining local development
  skills. Bundled-skill discovery is sorted within each priority layer so
  eager prompt-budget selection is deterministic across filesystems; eager and
  progressive context paths are covered by integration tests.

### Changed — routing and configuration reliability
- **Profile migration is concurrency-safe** — migration writes are serialized,
  backed up, and hardened against multiple WrongStack processes starting at
  the same time.
- **Reviewer routing stays explicit** — Chimera review subagents always receive
  the active session provider/model, the shared reviewer fallback chain cannot
  resolve empty, and runtime drift checks keep CLI and core defaults aligned.
- **Provider-only matrix routes are preserved** — resolving a route no longer
  drops a provider selection when no model override is present.

### Fixed — execution and interface stability
- **Provider tool-schema compatibility** — top-level `anyOf`, `oneOf`, and
  `allOf` schemas are normalized for Anthropic and OpenAI tool payloads.
- **Session replay integrity** — empty assistant turns are no longer persisted,
  and existing empty turns are repaired when sessions are replayed.
- **Process and command guards** — Node runtime termination checks and command
  validation are hardened without weakening explicit user-approved execution.
- **TUI streaming stability** — measurement no-ops no longer trigger render
  churn, streaming output no longer causes unexpected upward scrolling, and
  asynchronous coordination tests wait on observable state instead of fixed
  timers.
- **All release surfaces aligned to `0.291.1`** — workspace manifests, app
  packages, website metadata and content, README highlights, and changelog
  release data now report the same current version.

## [0.290.0] — 2026-07-18

> The **Super Memory deletion-protection and storage-health release**. It closes
> autonomous deletion paths, adds review-mediated decisions, and keeps the
> JSONL backend compact and observable as stores grow.

### Added — Super Memory storage health
- **Periodic JSONL compaction** — the append-only `memories.jsonl` log now
  compacts automatically after mutations when total memory records exceed 3×
  the unique ID count (minimum 500 records). The rewrite is atomic (temp-file +
  rename) and preserves non-memory records. Uses the same revision-based dedup
  logic as `loadMemories`. JSONL backend only; SQLite compacts automatically
  via UPSERT.
- **`/memory compact-log` slash command** (JSONL backend only) — manual
  on-demand log compaction, complementing the automatic threshold-gated path.
  Unlike `/memory compact` (LLM-based content deduplication), this is a
  mechanical operation that rewrites the JSONL keeping only the latest record
  per memory ID. The SQLite backend returns a capability message instead.
- **`resolveCandidate` review pipeline** — new store method that applies
  user-authorized review decisions (delete/archive/keep) to candidate targets.
  Permanent memories refuse deletion even via the resolver. The resolver is
  the sole authorized path for autonomous deletion — it passes `force`
  internally as the review decision.
- **`compactLog()` public API** — the compaction logic is now exposed as a
  public method returning before/after statistics, enabling programmatic and
  CLI invocation. JSONL backend only.
- **`getLogStats()` public API** — read-only log health metrics (raw records,
  unique IDs, duplicate ratio, file size) surfaced in `/memory stats` with
  a compaction hint when the duplicate ratio exceeds 3×.

### Changed — Super Memory deletion protection
- **`memory_delete` requires `force: true` for ALL deletions** — previously
  only `persistence: 'permanent'` memories were guarded. Now every deletion
  via the `memory_delete` tool and `deleteSuperMemory` store method requires
  explicit authorization via the `force` flag. The tool schema, store guard,
  and system prompt all reflect this contract. Note: `memory_update({ status:
  'deleted' })` and `forget` remain available as lower-level escape hatches
  for non-permanent memories; the guard specifically closes the autonomous
  agent paths (Mnemosyne, consolidator, unguarded tool calls).
- **SessionMemoryConsolidator is strictly add-only** — the consolidator (runs
  unattended after every session) can no longer issue `edit` or `delete` ops.
  LLM-emitted non-`add` operations are silently ignored. This closes the
  unsupervised substring-matched deletion path identified in the mass-deletion
  postmortem.
- **Mnemosyne Phase 3 is propose-only** — the custodian agent files review
  proposals via `memory_candidates({ action: 'propose' })` and never calls
  `memory_delete` or `memory_update({ status: 'archived' })`. Final decisions
  belong to the user via `memory_candidates({ action: 'resolve' })`.
- **JSONL dedup prefers non-deleted on equal revisions** — when two records
  share the same revision, the store now prefers `active`/`stale`/`archived`
  over `deleted`. A same-revision tombstone is treated as a stale duplicate,
  not a newer state. Previously, file ordering determined the winner, causing
  active memories to appear deleted after log reordering.

### Fixed — Super Memory
- **JSONL dedup ordering bug** — fixed the root cause of active memories
  silently flipping to `deleted`: the `revision >= current.revision` tiebreaker
  used last-in-file-wins on equal revisions, allowing a same-revision tombstone
  appended after an active record to overwrite it. Changed to strict
  `revision > current.revision` with status-preference on ties.
- **Super Memory mass-deletion root cause** — closed the three autonomous
  deletion paths identified in the postmortem: (1) Mnemosyne Phase 3 direct
  deletions (now propose-only), (2) consolidator LLM-issued edit/delete ops
  (now add-only), (3) unguarded `memory_delete` tool calls (now require
  `force: true`). The `memory_update({ status: 'deleted' })` and `forget`
  paths remain available as explicit escape hatches for non-permanent memories.

[Older entries](CHANGELOG.history-010.md)
