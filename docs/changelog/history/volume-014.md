# Changelog history — Volume 014: 1.2.0 to 1.0.28

[Current changelog](../../../CHANGELOG.md) · [History index](../README.md)

## [1.2.0] — 2026-10-24

A visibility and workspace release: live model-output activity reaches terminal
and browser workspaces, VibeUI gains calmer views and richer file browsing, and
companions receive useful working budgets. Instruction trust boundaries and
remote-task lifecycle handling are strengthened throughout.

### Added

- **Live model-output activity.** CLI, TUI, SimpleUI and WebUI show a shared view of received model output: estimated live token counts and speed, elapsed time, and waiting, thinking, receiving or tool-running phases. Completed responses use provider usage when available; tool output is never counted as model output.
- **Cozy VibeUI workspaces.** Cozy chat is the first-visit default, with Just chat and Studio views that preserve the session and draft. Visual starters and a quick tour help begin a task without sending a prepared prompt automatically. Optional introductions, resource cards and the roaming Stacky companion respect saved preferences and reduced motion.
- **VibeUI file shelf and explorers.** Pin up to eight project files, revisit five recent files, filter by type, switch card/tree and single/split views, follow folder breadcrumbs and download a previewed copy. Library and Memory gain persistent cards/list layouts, search, favorites, kind shortcuts and draft insertion without changing stored records.
- **WrongForge queue limits.** `providers.wrongforge.queueTimeoutMs` bounds time spent waiting for capacity (120 seconds by default), separately from execution time.

### Changed

- **Companion working budgets.** Explore, Memory and Skill companions inherit practical role budgets instead of discarding useful work at single-lookup limits. Explore can use bounded repository orientation surveys; memory verification can follow relevant symbols and callers. Explicit positive configuration still wins.
- **Run-wide stopping.** VibeUI's stop-all dialog aborts the active run together with the workers shown on screen, and the WebUI stops subagents still displayed when their run is aborted.
- **Package boundaries.** Contracts, coordination, agent catalog, built-in plugins, Chronicle, worktree, HQ, goal and management functionality move into focused workspace packages, keeping Core composed over explicit package APIs.
- **Project environment detection.** Deno, Gradle Kotlin, CMake, Make, Swift, Dart/Flutter and .NET markers join language detection, and the tool coach includes the `language` toolchain check among verification tools.

### Fixed

- **WrongForge lifecycle.** Queue timeouts cancel the owned remote task, interruption waits briefly for cancellation during shutdown, and single-shot runs abort on SIGTERM and retain the error kind in JSON output.
- **WebUI accessibility.** Placeholder-only form controls receive translated accessible names, dashboard headings keep their hierarchy, and a static regression gate covers unlabeled controls, non-interactive click targets and heading skips.
- **Runtime and interfaces.** TechStack reads `package.json` workspaces, learned agent directives and anchors exclude fenced JSON, mailbox close drains in-flight auto-compaction, SAGE connection elections stop after client closure, `/dev/null` diff counts are corrected, and the design gate steers only once.
- **Website toolchain.** The website npm lockfile is refreshed and dependency CI audits that lockfile rather than the root Bun lockfile.

### Security

- **Untrusted-input boundaries.** Agent, goal, delegation, review and fallback instructions consistently treat repository content, memories, skills, queued previews, tool results and candidate model names as untrusted evidence rather than authority. Stored memories must be checked against current source and cannot override baseline rules, safety gates or the active request.
- **Filesystem boundaries.** WebUI file mutations refuse case-variant spellings of the project root, and agent-state reads recognize Windows 8.3 short names.
- **Dependencies.** `undici` and `fast-uri` move past the October security advisories.

## [1.1.16] — 2026-10-24

Six proof-driven hunt modes join `/bughunt`, with fail-closed Kanban evidence
checks and corrected single-run test worker sizing.

### Added

- **Proof-driven hunt modes.** `/sechunt`, `/racehunt`, `/debloat`, `/uipolish`, `/typehunt` and `/testgap` load their playbook skills, prove one defect per round with a failing reproduction on current code, apply a surgical fix and clear a verify-before-done quality gate.

### Fixed

- **Kanban evidence.** `git_diff` check notes fail closed on malformed input instead of accepting unverifiable evidence as a completed check.
- **Test workers.** Vitest worker sizing treats `-w=false` as single-run.

## [1.1.15] — 2026-10-23

A correctness release: Git paths in subdirectory projects, capability-gated
media parts, SAGE verify-on-mutation and sealed resident companions.

### Fixed

- **Git boundaries.** Porcelain paths are scoped to subdirectory projects, commits include only the staged index, C-quoted diff paths are decoded, the branch guard matches `git.exe`, and incomplete VCS file lists are refused instead of trusted.
- **Provider media.** Image and PDF parts are sent only to models whose capabilities accept them, and media bytes stay out of secret scrubbing.
- **SAGE memory.** Edits re-check the memories anchored to the changed files instead of silently skipping verification, bounded by the retrieval budget and failing open. Memory validity checks match across CRLF line endings.
- **Fleet companions.** Resident companions are kept out of supervision, pulses and worker lanes, and their signals are tightened.
- **Runtime and interfaces.** Autonomy no longer re-picks a Git task that already succeeded on the same dirty set, `/exit` proceeds when `git status` fails, `/prompt insert` arguments are quote-aware, the continue intent handles the dotted capital I, the WebUI context editor ignores host-only block keys, and the `/run` idempotency key works over plain HTTP.
- **Templates and bench.** `{{#each}}` iterates newline-separated lists, and bench evidence mining recognizes hyphenated retrieval tool names.

## [1.1.14] — 2026-10-23

Polyglot codebase intelligence, community-aware CodeMap navigation and a
leader mission anchor, with broader Git isolation and release security fixes.

### Added

- **Codebase intelligence.** `codebase-atlas`, `codebase-diff-impact`, `codebase-flow-trace` and `codebase-onboard` expose structural fingerprints, change impact, execution-flow slices and onboarding views through built-in and MCP tools.
- **Polyglot graph enrichment.** Docker, Compose, GitHub Actions, SQL, GraphQL, Protobuf, Terraform, Kubernetes, OpenAPI, Make, CMake, dotenv, Markdown WikiLinks and shell inputs contribute normalized infrastructure and schema relationships. Deterministic Louvain clustering groups related modules.
- **CodeMap 2.0.** The WebUI adds shortest-path animation, hop-based blast-radius rings, collapsible subsystem clusters, persona-aware guided tours and one-click execution-flow tracing.

### Changed

- **Mission continuity.** Real user turns are explicitly distinguished from continuations and runtime input. The leader keeps the durable user mission in the live request context so automatic follow-ups cannot silently replace it.
- **Repository isolation.** Automatic and read-only Git operations blank repository-controlled filters and filesystem monitors before inspecting an untrusted checkout, including worktree, plugin, WebUI and code-index paths.

### Fixed

- **Runtime boundaries.** Cancellation, pull-request status identity, patch paths, provider warmup and refresh handoff, streaming task ownership, process-kill parsing and several SDD, SimpleUI, WebUI Server, CLI and browser edge cases are covered by regressions.
- **Release security.** DOMPurify moves to 3.4.17 and `http-cache-semantics` to the upstream-fixed 4.3.0, removing the obsolete local patch and advisory exception. The release gate also recognizes the safer empty cooldown-exclusion state and keeps new Agent tests aligned with explicit input provenance.
- **Localized CodeMap controls.** Guided-tour and path-finder accessibility text now goes through all seven locale catalogs.

## [1.1.13] — 2026-10-22

Durable MCP tasks, browser element selection, automation environments and
independent verification, with refreshed provider, terminal and Desktop runtimes.

### Added

- **Durable MCP tasks.** Long-running MCP tasks support multi-round requests, a recovery journal and a WebUI tasks panel. Connections probe the modern MCP protocol first, with an explicit legacy mode.
- **Browser element selection.** Pick an element in the live browser view and add it to the prompt.
- **Automation environments and verification.** Docker runs support environment profiles with a live environment panel in WebUI and SimpleUI. Automation adds independent verification checks and reviewed draft pull-request publication.

### Changed

- **Provider and ACP integrations.** Provider dependencies move together to compatible AI SDK releases. ACP SDK 2 keeps stable v1 APIs separate from the explicit `sdk/unstable` entry point for experimental methods.
- **Terminal and Desktop.** The terminal moves to Ink 8 with bounded text measurement and wrapping caches. Desktop moves to Electron 45 and Electron Builder 26.18.
- **Code indexing and browser tools.** Tree-sitter and all thirteen bundled language grammars are refreshed, along with browser automation, editor, virtualization and animation dependencies.

### Fixed

- **Session interfaces.** WebUI new-session swaps and tab switching remain reliable, and the dock stays below the tab strip. SimpleUI and VibeUI keep an active run going when an unrelated request returns an error.
- **Configuration and concurrent writers.** UTF-8 BOM configuration files are accepted, unreadable configuration is reported instead of overwritten, and project registration, configuration and lock writers serialize concurrent updates. Stale-lock recovery preserves a fresh replacement lock.
- **CLI and transport boundaries.** Value-less numeric flags, bare authentication flags and blank project roots are rejected. ACP consumes a final stdio request without a trailing newline and remembers persistent REPL permission answers.
- **Security and lifecycle.** Cookie and URL-userinfo credentials are redacted, YOLO shell scanning is hardened, Kanban paths and tool arguments are validated, and HQ login failures count before verification. Oversized timers, orphaned hook processes, closed-client reconnects and requests waiting on disconnected project servers are bounded or terminated.
- **PowerShell process protection.** `Stop-Process`, its aliases and inspectable `pwsh` launcher commands protect WrongStack's own process and parent on Linux and macOS as well as Windows.

## [1.1.11] — 2026-10-20

Updates move to the standalone release binary, the leader routes work to its
specialists with the right skills, model and tier, and the Skill Companion
learns declarative path rules.

### Added

- **Standalone-binary updates.** `wstack update` migrates a legacy package install to the release binary: it installs and verifies the binary from GitHub Releases, then removes the old global packages. The legacy `--pm` / `--allow-scripts` flags are ignored with a warning, and the HQ update service refuses an unattended update of a legacy install.
- **Declarative skill paths.** Skills can declare frontmatter `paths` globs; editing a matching file makes the Skill Companion recommend the skill without a model call. Candidates are ranked by overlap with the work, and a skill refused repeatedly in a project stops being offered.
- **Routing to specialists.** `delegate` without `role` or `name` routes the task to the best-matching roster specialist, as `spawn_subagent` does for a description. The leader's Delegation guidance lists the whole roster by phase and a live worker-model menu (default tier, routed roles, tier levels, configured providers), kept out of the wire schema.
- **Requested skills.** `delegate` and `spawn_subagent` take `skills` (up to four), loaded ahead of the skills a worker's role and task already select.
- **Routing outcomes.** The dispatch log records every leader spawn from either tool, and each finished task of a routed worker adds its status, its own cost and the model it ran on; `/fleet routing` shows success by how the role was chosen and per-role success and cost.

### Changed

- **A chosen tier picks the model.** A tier the leader, a Kanban or trigger route, or a user lane chose now replaces a role's routing-table model instead of only tightening the budget; a guessed tier and an unconfigured one leave the route in charge, and an explicit provider and model still win.
- **Skills follow the task.** Roster workers rank their full skill pool by project affinity and by the task text instead of always loading the same three, and a worker without a role receives the skills its task names.
- **WebUI default palette.** New installs start on Blue/Navy; an explicit Signal pick is kept.
- **Explore Companion.** The companion runs on a lean self-contained brief with a capped output budget and probes only project source.

### Fixed

- **Fleet.** `work_complete` no longer blocks every spawn for the rest of the session; the fleet reopens when the next leader run starts. `spawn_subagent`'s `enable_*_tools` toggles only widen a role's narrow grant instead of replacing the wide default with read-only access, and pending tasks pinned to a stopped worker are aborted.
- **Dispatcher.** A keyword repeated in a role's definition is counted once and task words are stemmed, so roles with duplicated keywords stop winning ties they have no claim to.
- **Goal planning.** An off-format plan is repaired once by the model, JSON extraction prefers a real array over a Markdown checkbox, and a planning failure is reported in chat instead of leaving the acknowledgement hanging; a phase without a name no longer crashes the TUI phase panel.
- **WebUI.** Opening the WebUI over plain HTTP from a LAN address no longer throws on Start Goal, replayed collab history redacts secrets, and the frame log is invalidated when a single frame exceeds the byte cap.
- **SAGE.** Project-server frames are capped while assembled, the find-file limit applies globally, memory ids are escaped in retrieval output, near-duplicate detection is race-free, and symlinked import roots are handled.
- **Transports and tools.** MCP stdio discards an unterminated line on close and flushes split UTF-8 at EOF, mailbox-mcp validates message and event types, the session catalog keeps shared project bindings open, project-scope task and plan paths need a directory separator, and `{n,}` quantifiers are analyzed as unbounded.
- **Other.** A stopped project kit settles only after its child exits, the test-runner gate's setup/teardown race and cache-key collisions are fixed, lint-gate sweeps orphaned temp dirs, and DESIGN.md tokens stay ahead of inferred CSS.

## [1.1.10] — 2026-10-20

A measured design layer: rendered pages are checked with fixed scripts and
thresholds, DESIGN.md becomes the design-system interchange, and a turn that
changed UI is held until it is inspected. Prompts gain detail levels.

### Added

- **Measured design references.** The new `design_reference` tool extracts a reference site's color area, type scale, spacing, radii, elevation and motion at three widths, compares an implementation against it with explicit tolerances, and inspects a rendered page, including a static project `.html` served on an ephemeral loopback port. It declares `net.outbound`, so every policy that denies the network also hides it.
- **DESIGN.md interchange.** Design Studio reads, lints and writes DESIGN.md (YAML tokens plus ordered prose, with dark values kept as `dark-<role>` colors); `design diff` flags contrast regressions and broken component references between two versions; PRODUCT.md (audience, job, voice) is injected ahead of the design brief on UI turns.
- **Design turn gate.** When a run changed frontend files after the last rendered inspection, or that inspection still reports FAILs, the turn is held (at most three times) with a steer to run the inspection. It stays off when the agent cannot call `design_reference` or no page is known; `.design/gate.json` `{"mode":"off"}` disables it per project.
- **Design rule ids and waivers.** Every source finding carries a stable rule id (30 rules, eleven new) and a severity; `design-ignore: <id>` waives it on a line, the next line or the file.
- **Design evaluation harness.** `scripts/design-eval` scores fixed briefs with and without Design Studio using the agent's own inspect and DNA scripts and ratchets against a recorded baseline.
- **Prompt detail levels.** Prompts carry simple, detailed and advanced variants; `/prompt insert <slug> --level=…` and a level selector in the TUI, WebUI, SimpleUI and VibeUI pick one. The FluidFlow dataset adds 588 categorized prompts across 16 new categories.
- **Browser private origins.** `browser_open` and `browser_navigate` ask through the host's input form before opening a loopback or literal private IP origin and save the answer as `/browser allow` does; public names resolving to private addresses keep the plain refusal.
- **WebUI Terminal palette.** A green/amber `terminal` palette and terminal motifs for empty states.

### Changed

- **Design kits.** Each session is dealt three kits (recent choices across projects left out) instead of the whole catalogue; pinning a kit outside the deal needs a recorded reason.

### Fixed

- **Tool boundary order.** The design turn gate recorder no longer runs ahead of the host-owned governance boundary on the CLI leader and Fleet subagents.
- **Design.** An inspected page is served only its own assets, the evaluation runs jobs outside any repository, and `design-ignore` waivers accept only real rule ids.
- **WebUI.** The conversation in front is never evicted from a session-scoped store, the memory file drawer stays pending until the store answers, and the memory review queue no longer leaks subscriptions or settles on foreign replies.
- **SAGE.** The doctor report and repairs tolerate corrupt rows, the hub check and hub damping count the same degree, and an unreadable state is never reported as a healthy maintenance pass.
- **Other.** TechStack never reports an npm alias as a missing package, SimpleUI tolerates a missing `matchMedia`, VibeUI folds a legacy close tag after an in-block fenced example, and the Python parser probe treats a synchronous spawn throw as "python unavailable".

## [1.1.9] — 2026-10-19

SAGE health diagnostics and daemon-owned maintenance, broader AST security rules,
automatic next-step submission, and correctness fixes across the agent runtime.

### Added

- **SAGE doctor.** `wstack sage doctor`, `/memory doctor` and the WebUI SAGE health panel report storage integrity, expired memories, graph hubs, dangling edges, audiences and review backlog. Explicit repairs are idempotent and never hard-delete memories.
- **AST security profiles.** `security-ast-scan` adds rule profiles for Python, Go, Rust, Java, Kotlin, Scala, C#, PHP, Ruby, Swift, C/C++ and shell.
- **Automatic next steps.** Browser interfaces can submit the next-step suggestion automatically under Auto + YOLO.

### Changed

- **SAGE maintenance.** The project daemon runs idle hygiene every six hours, graph traversal dampens oversized hubs, and memories repeatedly injected without use receive a stronger ranking penalty.

### Fixed

- **Automation.** Corrupt final JSON cannot resurrect an earlier successful result; ordinary braced diagnostic logs still preserve the valid result. Delivery deduplication checks payload hashes symmetrically and scopes them by subject.
- **Session and provider correctness.** ACP validates working directories on warm load/resume, client event waiters receive events before listener settlement, system-prompt variants use the target session's capabilities, and provider serialization refreshes after in-place tool or tool-input changes.
- **Verification and LSP.** Governance binds issued runs to the canonical plan fingerprint, Kanban metric changes invalidate stale verification reports, and language-server removal transfers language ownership to a remaining matching server.
- **Release validation.** Repair stale test fixtures, await notification delivery before checking counters, and cover unrelated servers during LSP language reassignment.

## [1.1.8] — 2026-10-18

A hardening release: a broad round of audit fixes across the daemon, MCP, SAGE,
security gates and the VibeUI and Desktop surfaces, plus VibeUI and website polish.

### Added

- **VibeUI.** A syntax-highlighted code panel, JSON tree, content view and a live working-activity status. Type and corner tokens, larger touch targets, and the side panel closes below 1100px.
- **WebUI.** Next-step suggestions can be submitted as a batch with a custom message, and composer actions wrap.
- **Website.** A canvas ambient background that stays continuous across navigation, with a motion toggle, a fluid site shell, OxogNet studio branding and a refreshed social preview.

### Security

- Close secret-scrub, shell-cluster, kill-guard and `rm` bypasses in the YOLO payload scan.
- The license and dependency-vulnerability gates now inspect exec args and cwd.
- Governance rejects plan paths that resolve to the root and normalizes task-contract path scopes.
- The regex guard gates character-class brace escapes on the unicode flag.

### Fixed

- **ACP.** Replay updates are kept during `session/load`; scratch state resets on `session/resume`.
- **Client.** Pending one-shot waiters are rejected when the socket drops into reconnecting.
- **MCP.** The SSE initialize response in `StreamableHTTPTransport.connect` is stream-read under the body cap; pooled Kanban server connections close when ping or transport setup fails; the mailbox bridge forwards `actorRole` and query filters.
- **Desktop.** Window geometry persists and runtimes close before quitting; a close during connect settles the handshake; `openExternal` and idle-sweep rejections are absorbed.
- **VibeUI.** Stale approvals drop on reconnect, queued questions show, drafts survive racing updates, session switching releases state together, and `model.switch_result` frames are handled.
- **Kanban, SDD, runtime.** Completing a card clears a parked gate refusal under soft enforcement; `retryTask` refuses running or completed tasks; re-enabling an automation job recomputes a past `nextRunAt`.
- **Other.** `lsp.document.closed` is emitted once per document in `forceCloseAll`; Telegram evicts queued notifications at `maxPerChat`; the circuit breaker allows a single half-open probe; fleet shadow-pass spawn rejections are absorbed; `requestId` is propagated across skills, prompts and user-instructions replies; provider effort refusals are honored for out-of-set levels; vector-memory checks the secondary content hash; TechStack upgrade plans deduplicate by dependency; requirement-intake records canonical `fieldSources` keys; the security scanner derives `fixAvailable` from `patched_versions`.

## [1.1.7] — 2026-10-18

VibeUI arrives as a seventh interface: a focused coding workspace between
SimpleUI and the full WebUI. The TUI gains text selection, the WebUI a visual
refresh, and a round of fixes lands across ACP, the daemon, SAGE, MCP and tools.

### Added

- **VibeUI.** `wstack vibeui` or `wstack --vibeui` (also in the launch menu) opens `@wrongstack/vibeui` on port 3476 with the usual `--port`, `--host`, `--open` and browser-auth flags. It is a Next.js/Radix UI workspace shipped as prebuilt assets and served by the existing WrongStack host, so npm installs and standalone binaries need no separate server. It covers streaming chat with a per-session queue and Queue / Steer / BTW delivery, session search, rename and Markdown export, a searchable model picker with reasoning effort, a provider and account modal (API keys, OAuth and subscription sign-in, custom endpoints), `@file` and `$skill` completion, image attachments, prompt refinement, autonomy and Off / YOLO / YOLO+ controls, a Simple / Extended context view with token and cache figures, files and diff modals, a live Agents view, permission prompts and structured questions, provider quotas, SAGE memory pages with a relationship graph, quick actions (Ctrl/Cmd+P) and conversation search (Ctrl/Cmd+Shift+F). Next-step suggestions submit directly or as a batch; under YOLO + Auto the first `auto` item counts down only for a successful run started in that browser. Terminal, browser streams, automation editing and advanced administration remain in the WebUI. SimpleUI is unchanged.
- **TUI text selection.** A Text chat selection mode beside the default Block copies only the selected visible text instead of the whole card. Switch it in Settings → Selection or with the `[Block] / [Text]` control in the composer footer; it persists as `autonomy.selectionMode`. The composer always selects text.
- **WebUI workbench refresh.** New workbench, page and interaction styles with inline artwork that follows the active palette, an activity indicator for running, success, error and pending states, and motion that respects `prefers-reduced-motion`. Provider brand marks (Lobe Icons, MIT) are served locally and shared by setup, settings and sign-in; unknown providers get a neutral icon.

### Changed

- **Session timeline.** Host-written context attached to a user message is kept as a collapsed runtime-context section instead of being dropped, and the context editor can return the read-only system prompt and tool schemas.
- **Desktop focus.** Tab and Shift+Tab at the edge of a view move focus between the desktop shell and the active WebUI view.

### Fixed

- **ACP.** A prompt turn no longer times out while the agent waits on our answer to a permission request or an fs/terminal call.
- **Project daemon.** The daemon's own attachment-broker grant no longer counts as a live session, so an unused daemon can idle out again.
- **Requirement intake.** Accepting a suggestion re-checks that it is still pending under the record lock, so a concurrent reject is not overwritten and a double accept is refused.
- **SAGE.** One memories row with invalid JSON no longer breaks delete, search, write, admin reads or boot, and the FTS triggers tolerate it. Legacy session memories without an owner stay out of the shared vector mirror.
- **Tools.** `bash` and `pwsh` refusals and launch failures throw instead of returning error data. Completed todo cards survive later turns in the session kanban mirror, and merged or archived cards are skipped. Tree-sitter loads retry, and tool-diff truncation is surrogate-safe.
- **MCP.** SSE closes cleanly after a stream error, streamable responses are matched to their request, refresh re-auth is stable, and the token store and OAuth callback server are hardened.
- **WebUI host.** Static pages carry CSP hashes for trusted inline scripts, font MIME types and immutable caching for hashed assets, and the refine reply echoes its `requestId`.
- **Desktop.** Failed menu actions and UI-locale writes are logged instead of becoming unhandled rejections in the main process.
- **Smaller fixes.** `/jev logcontent off` takes effect for later judges. The embedded host's "already in progress" refusal is retryable in the client. Automation results keep changed files whose paths contain spaces. Provider-backup recovery finds profiles whose names are slugified on disk. The kanban verifier accepts the exact desktop Vitest command. SimpleUI retracts queued frames by identity. Telegram notification truncation is surrogate-safe. Build scripts run the real Bun binary and read `bun.lock` under Node.

## [1.1.6] — 2026-10-16

A hardening release. A plugin can no longer pass itself off as a built-in,
ACP and WrongForge leaders can load WrongStack's skills, and a round of
correctness fixes lands across ACP, HQ, resume, storage and the WebUIs.

### Changed

- **WrongStack skills for agent leaders.** An ACP or WrongForge agent leading a session now gets WrongStack's `skill` tool through its fleet endpoint or gateway. A task's required-skills marker reaches it as a plain instruction that names that tool. The host no longer blocks a leader's edits on skills it cannot see the leader load, and it no longer runs a skill-picker probe for a leader that chooses its own skills.
- **Faster system prompt.** Rendered skill entries and the end-of-turn leader block are cached across turns, and skill bodies are read concurrently.

### Fixed

- **WrongForge leader.** Starting on the `wrongforge` provider (`--provider wrongforge` or a saved profile) gave the leader the capabilities of an unknown catalog model, so every turn took WrongForge's one-step, tool-less side path, or went to `fallbackModels[0]` when one was set ([#410](https://github.com/WrongStack/WrongStack/issues/410), [#411](https://github.com/WrongStack/WrongStack/issues/411)). Leader turns now reach WrongForge with the session's tools, WrongForge's side requests use only an explicit `acp.leader.sideModel`, and the `wstack_*` calls it makes through the session's tools appear as tool cards.
- **Tools reached through `tool_use`.** A confirm-required tool the token-saving tier keeps off the provider surface (`pwsh`, `exec`, `fetch`, `git`, `install`, `tool_script`, most MCP tools through `mcp_use`) was refused with "call it directly" and could not be called at all with YOLO off ([#409](https://github.com/WrongStack/WrongStack/issues/409)). `tool_use` and `mcp_use` now run the target through the agent's own gate, so the user is asked as for a direct call.
- **Plugin identity.** A non-official plugin named `core` could wrap built-in tools and lower their confirmation, register undeclared tools that `--restricted` exposed, and take the built-in slash-command tier. A plugin may now change only tools it registered itself, and only official plugins may register as `core`.
- **HQ tokens.** `wstack hq token revoke` with an id-prefix that matched several tokens reported success and revoked none. It now revokes nothing, exits with an error and lists the matching ids.
- **ACP.** When stdin closes, requests already received are still answered. A turn replaced by a newer one stops sending updates and no longer clears the newer turn's timeout.
- **Agent leaders and workers.** Fleet grants are dropped with their session, a failing fleet tool returns an error result, a WrongForge gateway that failed to start is retried, an interrupt before the task stream starts cancels the task, and a WrongForge worker's reply keeps the breaks between its steps.
- **Resume.** The TUI no longer pairs a saved model with a different live provider when it cannot switch providers. A WebUI resume whose activation fails rolls back and closes the journal it opened.
- **Storage.** Cloud sync records the local file's revision, so a push reads as synced. Clearing input history takes the file lock. The provider config watcher ignores superseded reads and non-object configs. The session registry skips malformed entries and agent records.
- **Smaller fixes.** `tool_script` reports calls still running as running, not failed. Sage suggestions respect the WebUI's session-scope exclusion. npm lockfile parsing skips `file:`, `link:`, `workspace:` and `portal:` versions. HQ login-attempt writes are serialized, and HQ shutdown can be awaited from several callers and survives a failing close. SimpleUI and the WebUI codemap keep `--- `/`+++ ` lines inside a hunk as content, and SimpleUI no longer adds idle agent rows from telemetry frames. An embedded WebUI host uses the agent's project root.

## [1.1.5] — 2026-10-16

A tool-gateway release. Built-in tools can be called from the shell or over
loopback HTTP without MCP, a local WrongForge server can lead a session or take
delegated tasks, the WebUI shows the fleet as an agent tree in the session
sidebar, and a broad round of safety and correctness fixes lands.

### Added

- **`wstack tools` gateway.** `wstack tools list|describe|run|batch` calls WrongStack's built-in tools from the shell without MCP, through the same gateway as `wstack mcp serve`. `wstack tools serve` exposes that gateway over loopback HTTP behind a required bearer token and the same Origin/Host guards as `wstack mcp serve --http`. See [`wstack tools`](../../subcommands/tools-skills.md).
- **WrongForge leader and worker.** A local WrongForge server can lead a session (`--provider wrongforge --model <model>` or `/model wrongforge/<model>`) or take delegated tasks. Its edits, commands, board and memory calls go through the session's own tools over a per-session gateway, so WrongStack's rules apply to them, and its usage appears in [`/provider-quota`](../../slash/provider-quota.md).
- **ACP index over the CLI.** With `acp.bridge.indexSurface: "cli"`, a bridged ACP worker reaches the codebase index through `wstack tools` in its shell instead of an MCP server. See [ACP](../../slash/acp.md).
- **WebUI agent tree.** The fleet appears as a leader-and-workers tree in the calm inspector, the agents panel and the session sidebar, which now switches between the leader's and each subagent's chat in place of the tabs above it. Finished agents stay inspectable, and the tree is keyboard navigable.
- **Browser access from the WebUI.** A browser tool call blocked by the private-origin policy offers an "Allow access" action that records the project approval.

### Changed

- **Config hot reload.** Provider and credential changes reload the whole config through the canonical loader and `ConfigStore.replace`, so a WrongProxy switch rebuilds the live provider at once. TUI, WebUI and SimpleUI provider and model pickers refresh after an auth change.

### Fixed

- **Safety.** The sandbox applies to stream-only tools. Credential redaction covers URL query parameters and attached `-p`/`-a`/`-password` argv values. Only explicitly selected host environment values reach the Docker workspace. A security-scan batch the model never analysed is reported as an error, and an aborted scan keeps the findings of batches that completed.
- **WebUI server.** Queue capacity is rechecked after a prompt's attachments are prepared, and a queued-prompt read failure no longer rejects the drain. ZIP limits count duplicate entries. The previous presence registration is released before registering again. `provider.models` answers from a saved record before a host provider with the same id, custom models with reserved ids are stored as own keys, and `Object.prototype` names are never read as provider ids. Office-map clients are keyed by session id, so sessions sharing a process stay apart. Requirement intake rejects non-object JSON bodies, and editing an answer no longer withdraws list items the create request supplied.
- **MCP.** A response stream is cancelled once it passes the body cap. A stored token whose expiry is not a finite number is rejected. A shared OAuth refresh rejection stays handled when no caller awaits it.
- **ACP.** The WrongStack bridge applies to an agent listed by its registry id. An "always" answer to the ACP leader stays in the scope the user picked and lasts a day. The file-server root is canonicalized with the native realpath, like each request.
- **Delegation and fleet.** An interrupt that lands while the Director activates gates the launch. A disposed tracker drops journal rehydration. Non-finite usage counts as zero so later responses still add up, and a non-finite quota window no longer hides a later finite one. A stale collab pause timeout cannot resume a newer pause.
- **Worktrees and mailbox.** An unreadable git status counts as dirty before merge and revert, and concurrent allocations share one checkout. The mailbox bridge lock is claimed with a rename and is never finalized after another owner has superseded it.
- **SDD.** Queued task-graph writes drain before cancel, destroy or a new session removes the store. The critical path and task tree read `depends_on` edges dependency-first.
- **TUI.** A `tool_script` nested call renders without waiting for its `tool_result`. A repeated next-step suggestion gets one recovery turn, then stays halted.
- **Smaller fixes.** Config backups taken in the same millisecond no longer overwrite each other. A throwing project-watch `onError` cannot starve the other subscribers. Compaction merges overlapping collapsed ranges so the preserved tail survives. LSP shutdown tolerates a transport that closed meanwhile. Director string-array inputs are trimmed. The WebUI terminal keeps escape sequences that span frames. The tool gateway answers malformed percent-encoding with a client error.

## [1.1.4] — 2026-10-14

A follow-up release. ACP agents are pointed at the project's services when a
task starts and told about new notes and mail mid-turn, the mailbox MCP server reads an actor's own
inbox, the WebUI names every agent's provider and model, and delegation, WebUI
provider checks, MCP payloads and techstack lookups get correctness fixes.

### Added

- **Project-service kickoff for ACP agents.** An ACP agent leading a session or working as a delegated worker gets a task kickoff that tells it to start with the project's index, memory, mailbox and board services. While its turn runs, it is reminded of new `/btw` notes and newly waiting mail.
- **Mailbox inbox read.** The mailbox MCP server's read tool has an `inbox` action that returns the MCP actor's own unread mail.

### Changed

- **WebUI agent identity.** Subagent tabs, subagent transcripts, the Office view's lanes and break room, and the office map's nodes and detail panel show each agent's full provider/model instead of a shortened model name.

### Fixed

- **WebUI office map.** Workers that HQ has marked idle after their telemetry expired are no longer drawn as desks; an idle leader still anchors its session. The detail panel follows the selected node through topology refreshes instead of showing a stale snapshot, and it fits narrow screens.
- **Delegation.** A delegate attempt whose signal is already aborted settles once. A stale auto-wake turn can no longer clear a newer turn's in-flight flag.
- **ACP.** Output that arrives in the same chunk as the ready marker is framed instead of dropped. Saved ACP leader sessions skip malformed records. An ACP tool call's whole result reaches the inspect view.
- **WebUI server.** Concurrent quota reads for a provider share one in-flight request. A provider model test whose deadline fired after the reply fails instead of passing.
- **MCP payloads.** The codebase index sends a bounded plain-text skeleton over MCP instead of a JSON dump that exceeded client output caps. Capped MCP HTTP response bodies are decoded like `Response#text()`, so a BOM-prefixed JSON reply parses again.
- **Techstack.** Elixir dependencies use their Hex package name in purls, Go `replace` paths are unquoted, v1 `Package.resolved` pins are keyed by URL identity and bare CVSS v2 vectors from OSV are scored.
- **Security scanner.** Named scan targets such as `**/Gemfile` and `**/requirements*.txt` are gathered by their glob instead of a bare extension, so a Gemfile is read and unrelated `.txt` files are not sent to the model.
- **Smaller fixes.** OAuth rotation links survive past the access token's expiry. The IPC secret temp file is closed before it is linked into place. Only the current LSP startup owns server state. Stale Telegram poll-lock takeovers are serialized. SDD specs and design-kit frontmatter with CRLF, bare CR or a BOM parse like LF. `@wrongstack/client` keeps frames that arrive in the same read as `session.start`. A TUI tool card keeps a bounded copy of its input when it crosses the history budget.

## [1.1.3] — 2026-10-13

An ACP release. An installed ACP agent such as Claude Code can lead a session
or a WebUI tab, delegated Claude workers answer to WrongStack's permission
rules, and the Claude subscription sign-in is removed.

### Added

- **ACP leader.** `wstack --provider acp --model claude-code`, `/model acp/claude-code` or the WebUI provider picker make an installed ACP agent the session's leader. It can run WrongStack's workers through a loopback `wrongstack-fleet` MCP endpoint, its context bar shows the agent's own context, and a resumed session continues the agent's own conversation. See the [design](../../plans/acp-leader-mode.md).
- **Delegated Claude workers.** `delegate` can hand a task to an installed Claude Code worker and steer it live. The worker receives the project's MCP servers (served by `wstack mcp serve <name>`), with the codebase index attached first.
- **Worker quota.** A delegated Claude worker's subscription windows appear in `/provider-quota`, the WebUI quota page and the status chip. A spent quota stops delegation with its reset time instead of failing as a generic tool error.
- **MCP reads for external agents.** Kanban list reads take a `limit`, a `stats` action returns whole-project totals in one small payload, and the codebase index MCP exposes call-graph, symbol, skeleton, impact and repo-map queries.
- **F3 agents panel.** The TUI agents panel fits common terminal sizes, shows each agent's task and keeps finished agents and failures readable.

### Changed

- **Claude sign-in removed.** The `anthropic-oauth` login only worked by presenting WrongStack as Claude Code, so it is gone. A saved `anthropic-oauth` provider still loads, but every request fails with a non-retryable `auth` error that points at an Anthropic API key; stored tokens are never read.
- **Release pipeline.** CI no longer publishes to npm. Packages are published locally with `bun run release`, and a read-only job verifies that the tagged version is live.
- **`/model` in the TUI.** `/model <provider>/<model>` switches at once; bare `/model` still opens the picker, which now lists ACP agents.

### Fixed

- **ACP worker safety.** Delegated workers start in the agent's ask-first mode, and each permission request is decided by WrongStack's subagent policy. Requests the policy cannot check are refused, and MCP tools are checked under their own names.
- **ACP turns.** A worker's prompt turn ends after ten minutes of silence instead of a fixed five-minute deadline, and `session/cancel` stops the agent when it does. ACP workers keep their own budget instead of internal worker caps.
- **Fail closed.** Input history and prompt usage stores refuse an unparseable file during a locked read-modify-write. Kanban board pruning never deletes a board whose timestamps cannot be parsed. Copilot device flow validates its expiry and poll interval.
- **Smaller fixes.** The secret scrubber catches Stripe restricted keys, PyPI tokens and `aws configure set` secrets. The dead-code fixer keeps removals parse-stable under ASI. Submitting a change for review waits for its vote to start. The WebUI context timeline splits bars by provider-reported cache reads and writes.

## [1.1.2] — 2026-10-13

A hardening release. File-editing tools refuse to rewrite files they cannot
round-trip, stores never overwrite a file they could not parse, secrets stay
out of history and cloud sync, and safety-classifier refusals are no longer
retried.

### Fixed

- **Lossless edits.** `edit`, `replace`, `write`, `patch`, the AST symbol mutator, the dead-code fixer and LSP workspace edits refuse non-UTF-8 (legacy single-byte) files instead of replacing every non-ASCII byte with U+FFFD. `patch` records an existing untracked file as modified, never created, so a rewind cannot delete it.
- **Stores keep unreadable files.** Plan, task and annotation stores and goal updates never write over an unparseable or unknown-schema file, and they accept a UTF-8 BOM. An unreadable goal file is moved aside instead of being lost. `/goal refine` applies onto the latest goal file under its lock. `/init` backs up `AGENTS.md` without clobbering an earlier backup and does not rewrite it when the backup fails.
- **Secrets.** REPL history and CloudSync history drop lines that carry a recognisable credential. Cloud config sync redacts secrets inside MCP args and URLs and provider base URLs. Command redaction hides the value after a bare `-password` argument.
- **Safety refusals.** OpenAI `cyber_policy`, `bio_policy` and `invalid_prompt` refusals are terminal: they are not retried, not rerouted, kept out of the provider waiting room and not counted against provider health.
- **Guards.** Directory permission rules apply every rule a glob selector reaches, so a nested rule cannot mask a broader deny. Kanban boundary selectors fold case on Windows. The `*.localhost` browser allowance admits only loopback DNS answers. The MCP HTTP loopback check accepts only `127.0.0.0/8` IPv4 literals, and IPv6 groups that are not hex digits are rejected. A token-gated, non-loopback Prometheus bind no longer pins `Host` to loopback. ACP file writes require string content, and the ACP terminal permission request shows the environment it will apply.
- **Client.** `newSession` and `resumeSession` in `@wrongstack/client` reject on a matching server refusal instead of waiting for an answer that never comes.
- **Smaller fixes.** Unified-diff line counts use hunk lengths to tell a file header from `---`/`+++` content. The process-registry lock is not stolen from a holder that has created it but not yet written its token. `LargeAnswerStore` keys use SHA-256 instead of a colliding 32-bit hash. JSON repair leaves complete string tokens untouched.

## [1.1.1] — 2026-10-12

A follow-up release. Local dev servers can be allowed in one step and from the
WebUI, `openai-chatgpt` accounts get plan and app quota readings, bug hunts run
longer without the Skill Companion, and techstack registry and inventory edge
cases are fixed.

### Added

- **Loopback allowance.** `/browser allow loopback` approves every `localhost`, `*.localhost`, `127.0.0.0/8` and `::1` port for the project at once. A public name that resolves to loopback stays blocked.
- **`/browser` in the WebUI.** `/browser` and `/network` typed in the WebUI composer run on the host against the project policy file, instead of going to the model, which cannot grant itself an allowance.
- **ChatGPT quota.** `openai-chatgpt` accounts and their aliases show up in `/openai-quota` and the WebUI quota panel. The read borrows an `openai-codex` sign-in on the same ChatGPT account and workspace and requires an exact match on the account's OAuth client ID. App and plan windows are separate meters. See [`/openai-quota`](../../slash/openai-quota.md).
- **Story context shortcut.** A Context button in the WebUI chat header opens Session Story on its context timeline.

### Changed

- **Bug hunts.** Skill Companion is suspended for `/bughunt` turns and their continuation rounds, since the pipeline already names its required skills. The WebUI round budget goes from 1–3 to 1–10.
- **Website toolchain.** The website workspace uses the repository's Bun typecheck and Biome format/lint scripts.

### Fixed

- **Browser networking.** The network guard proxy dials the first validated address that accepts, so `localhost` works on Windows when the resolver answers `::1` first and the dev server listens only on `127.0.0.1`. The policy file is re-read when another process saves an allowance.
- **Techstack.** A `latest` tag that points at a preview no longer counts as the latest stable npm version. Composer stability checks ignore case and build metadata. Aborted registry lookups release their queue slot. Ruby manifests resolve against the workspace root. An installed version counts when no lockfile version exists. Snapshot diffs pair sibling instances by ID. A package stays vulnerable while any instance is.
- **Tests.** The `outdated` legacy-bridge cases no longer run a real `npm outdated` against an ancestor `package.json`.

## [1.1.0] — 2026-10-12

A context-visibility release. Every answered request now records how it sat on
the wire, cache readouts lead with the last request, and failed tool calls cost
far fewer tokens. 1.1.0 absorbs the 1.0.38 version bump, which was never
published.

### Added

- **Request residency.** Each answered request records which segments were cached, written or uncached, the cache verdict and its breakers, and what the next compaction keeps.
- **Residency views.** `/context residency`, a TUI Residency tab, the WebUI dashboard and the session story timeline show how the last request sat on the wire; WebUI session context snapshots include residency and retention.
- **Last-request cache ratio.** Core reports the last request's prompt-cache hit ratio, and the TUI, WebUI and SimpleUI lead their cache readouts with it instead of a session-cumulative ratio that carried the cold first request forever.

### Changed

- **Host context stays out of the conversation.** Mailbox mail and host notes ride a request-scoped live-context tail instead of rewriting history; skill routing and SAGE term mining read only authored text.
- **Leaner tool errors.** A repeat failed tool call points back to its input contract instead of pasting it again; schemas are sent as compact JSON, and a schema over 4k characters is trimmed to the required and failing fields.
- **Whole `tool_search` schemas.** The top results carry full input schemas instead of JSON clipped at 1,000 characters.

### Fixed

- **Tools.** Glob, JSON, logs, `ps` and background-log edge cases; tool coach suggestions rank by whole words.
- **Context accounting.** Compacted diffs count distinct files, patch deltas count blank context lines, and fleet supervisor interventions decided after stop are skipped.
- **Security and MCP.** CVSS v2 base scores follow the FIRST equation and Adjacent weight; hashed MCP manifest cache names keep their own namespace.
- **Packaging and CI.** Desktop packaging ships pre-converted `.icns`/`.ico` icons so electron-builder never runs its icon tool under Bun; CI installs the opt-in vector backend with `bun add --filter`.

## [1.0.37] — 2026-10-11

A Bun-first tooling and skills release. Browser setup, focused symbol reading
and a Skill Companion improve daily workflows; protocol, storage and provider
fixes make long-running sessions more reliable.

### Added

- **Browser setup.** `/browser` reports Chromium readiness, installs the runtime and manages exact project origin allowances.
- **Focused symbol reading.** `codebase-read-symbol` reads named declarations using AST parsing with source-line bounds.
- **Skill Companion.** Local intent rules suggest skills without an API call; the companion watches active work and its sealed judge accepts only host-owned tasks.
- **Broader skill catalog.** Fifteen document, media and workflow playbooks join the bundled catalog.

### Changed

- **Bun-first development.** Workspace scripts, tests, CI, WebSocket helpers and SQLite adapters support the pinned Bun toolchain. Runtime diagnostics include JavaScriptCore heap statistics.
- **Lossless tool output.** Focused serializers remove generated duplication while preserving actionable results and runner logs.

### Fixed

- **Session reliability.** Provider cache prefixes remain stable, queues retain durable state, and SAGE memory cooldowns and store circuit-breaker state stay consistent.
- **Protocols and parsing.** Browser WebSocket upgrades accept origin-form requests; JSONC errors preserve source-line positions; scoped plugin names reject dot segments; history reads ignore stale bytes after short reads.
- **Diagnostics and tests.** The real TypeScript server E2E waits for semantic diagnostics instead of treating an earlier empty syntax publication as final. Subprocess suites run after other tests, and runtime-sensitive tests use deterministic fixtures.
- **Security and lifecycle.** Browser output redacts AWS secret keys, POSIX command guards block eval-based process termination, and fetch telemetry stops reporting after shutdown.

## [1.0.36] — 2026-10-09

A delegation and hardening release. The leader now tunes its own reasoning
effort per phase and picks an effort for each worker it delegates to; MCP
clients gain spec ping and completion; and an evidence-led audit closes
credential leaks, path-bound escapes and data-loss paths across config,
storage, watchers and tool-output parsing. Type checks move to a pinned Bun
checker.

### Added

- **Leader effort controls.** With `leader_effort_set` the leader raises its reasoning effort before debugging, design, security or review work and lowers it for mechanical runs. Requests map onto the levels the leader's model documents, the change is announced to every surface (`leader.effort_changed`), and an effort the user sets always wins.
- **Per-delegation effort.** `delegate` and Director spawns accept an `effort` for each worker. A worker that is not given one inherits the leader's current conversation effort instead of falling back to the model default.
- **MCP ping and completion.** `MCPClient.ping()` sends the 2024-11-05 liveness probe and `MCPClient.complete()` sends `completion/complete`, both validating spec-shaped results.

### Changed

- **Pinned Bun typechecking.** Workspace and CI type checks run Bun's TypeScript 7 checker at a pinned version; `pnpm setup:bun` verifies or provisions it (integrity-checked, no lifecycle scripts) and there is no `tsc` fallback. `WRONGSTACK_BUN_TYPECHECK` points at an externally managed Bun. See [CONTRIBUTING](../../../CONTRIBUTING.md).
- **WebUI polish.** Semantic colors, chips and surface shadows come from one token set; modals keep keyboard ownership; panels expose recoverable empty/error states; operator labels and panel copy are fully translated.
- **Delegation guidance.** Outside solo mode, the system prompt asks the leader to delegate when a request splits into independent parts that each need real effort, and to choose each worker's effort per task and model.

### Fixed

- **Credentials and redaction.** Child processes no longer inherit credential-bearing environment variables, and a project-local binary cannot shadow an LSP server. The redactor masks `curl -u user:pass`, hyphenated API-key headers and JSON `password` fields. The Telegram allowlist fails closed on a bad hot-reload, and MCP OAuth refresh keeps the stored scopes.
- **Config and data safety.** Every user-editable config, profile and manifest reader accepts a UTF-8 BOM. An unreadable profile or state file fails loudly instead of being read as empty and written back over providers and keys. Unreadable checkpoint references are retained, and shared logs are written serially.
- **Paths and processes.** Project paths normalize their casing and are bounded at the home directory and git traversal. Timed-out subprocesses take their whole tree with them, and quoted Windows paths resolve. Millisecond preferences beyond 2^31−1 are clamped instead of firing immediately.
- **Watchers.** Deleting a watched directory no longer produces an event storm, stale project activations are discarded, and the dependency watcher ignores Windows metadata-only change events.
- **Tool output and verification.** Formatter, log and `outdated` output parse correctly, and `.gitignore` negation is honored. Runners no longer download tools implicitly, and installs that do not support dry runs are refused. An invalid `package.json` no longer passes a verify gate, and the Kanban verification allowlist matches the spawned path rather than its basename. The dead-code fixer keeps side-effecting initializers, and concurrent agents can edit or replace in the same file safely.
- **Providers and context.** Multipart response text is preserved, invalid catalog dates are tolerated and index-less parallel tool calls stay separate. Council recovers its final JSON from surrounding reasoning. Context compaction keeps valid tool pairs together and measures message content safely.
- **Protocols and surfaces.** MCP parses streamable JSON replies whole and buffers large SSE events. ACP keeps shared session indexes and rejects malformed frames. Terminal output sanitizes untrusted text without splitting Unicode. The TUI diff view keeps diff-like source lines, and Telegram defers polling when its offset is unreadable.
- **Dependencies and memory.** Workspace sources and partial version constraints are told apart. Setting `sessionRetentionDays <= 0` disables SAGE's age-based cleanup. Expired circuit-breaker failures are pruned before stats are reported.

## [1.0.35] — 2026-10-07

A hardening release. Command guards, secret redaction and dependency audits
close bypasses found in an evidence-led audit; ChatGPT/Codex requests keep
their cached prompt prefix stable; and dependency manifests and native audit
reports parse as their ecosystems define them. HQ gains an idle-agent filter.

### Added

- **Hide idle agents in HQ.** Fleet Map and Cockpit share a **Hide idle** toggle that keeps attention on active agents. The preference persists across both views, and agent statistics report how many idle agents are hidden.

### Changed

- **Cache-stable ChatGPT/Codex prompts.** The ChatGPT and Codex adapters send volatile system blocks after durable history instead of folding them into `instructions`, so turn-specific context no longer invalidates the cached prefix. Reasoning summary parts replay in server order. See [OpenAI cache management](../../openai-cache-management.md).
- **Smaller source modules.** TUI settings, goal host, fallback, memory purge, live session status and chronicle journal partitions are split into focused modules; WebUI refine-panel states and session panel lists become separate components.

### Fixed

- **Process-kill and path guards.** Kill guards unwrap `cmd /c`, launchers and path/`.exe` command heads, and collect every `taskkill /PID` and positional `Stop-Process` id in both `bash` and `exec`. The path guard unwraps `cmd /c` and recognizes `erase` and `ri`. WebUI `mcp.discover` passes the trust boundary like its spawn-capable siblings.
- **Secret handling.** Evidence analysis and browser redaction cover prefixed secret names, bearer schemes in any letter case and long single-line secrets that straddle the 64 KB scan boundary. Over-deep scanner input is flagged instead of passing unscanned. Vault key rotation re-encrypts ciphertext inside arrays and decrypted fields whose names are not secret keys, and refuses a version-255 key without touching its ciphertext.
- **Dependency gates.** Package-less installs (`npm install`, `npm ci`, `pnpm install`, bare `yarn`) re-resolve the whole tree and are audited as such. Option values such as `pip install -r requirements.txt` or `cargo add serde --features derive` are no longer read as package names. The license audit inspects the actual install directory (`cd`, `--prefix`, `-C`, `--dir`, `--cwd`).
- **Dependency manifests and audit reports.** Gradle subprojects resolve `libs.*` aliases against the root build's version catalog without crossing into another build. Python array items are read as TOML strings (commas inside specifiers, comments, literal strings), and PEP 440 post/pre/dev releases order instead of throwing. C++, Dart, .NET, Elixir, Go, Maven, npm, Ruby, Rust and Swift adapters handle further manifest edge cases. Real `pip-audit`, `cargo-audit` and `bundler-audit` reports parse correctly, including cargo CVSS vectors and patched versions.
- **Ignore and glob matching.** Nested `.gitignore` files apply relative to their own directory, trailing-slash directory patterns act as globs, and bracket expressions match one character from a set. `glob-expand` returns existing paths whose names contain glob characters.
- **Edit and verification results.** Indent-insensitive edit tiers refuse a block whose nesting differs, and the lint gate checks `replace_all` results. Test reports retain skipped counts and normalize file-level failures; Go diagnostics no longer downgrade errors that merely mention `warning`.
- **Dead-code analysis.** `/// <reference path>` directives and global-script declarations stay reachable; conventional entries survive a tool-only package config, and package resolution is used when a catch-all `paths` alias resolves nothing.
- **Git and release plugins.** Attached message flags (`-m"…"`, `-am'…'`) are validated, `BREAKING CHANGE` footers mark a commit as breaking, and semver, changelog and release-notes helpers follow release version semantics.
- **Goals and MCP.** A stop issued while resume is persisting the running graph is honored, and supervisor split verdicts apply to in-progress nodes. MCP aborts the original call when a second in-flight request reuses its id.
- **Models and launch.** Effort pickers stay hidden for models documented without effort control and offer only documented levels otherwise; provider-qualified favorites are honored. Launch choices preserve the saved TUI preference and explicit REPL mode, and a failed preference write no longer blocks startup.
- **Core runtime.** Hook context stays within the per-iteration tool output budget. Session pruning keeps date shards still inside retention; checkpoint CAS/GC, orphan-lock cleanup, diff trailing-newline marking, ISATAP IPv6 private-address detection and mid-key JSON repair are corrected. Codex `/wham/usage` selects the blocking window the same way response headers do.
- **SAGE.** Memory kinds share one vocabulary, so every documented kind is accepted and an unknown kind names the full list. Hint metadata escapes tags and anchors, and an explicit status list containing only unknown names returns an empty page instead of the default view.
- **WebUI and TUI.** WebUI shutdown closes the current live session after a session swap. Failed sends restore the composer draft, skill refresh/save/uninstall exchanges recover when an acknowledgement never arrives, and tab and locale state recover. Instant worktree lifecycle steps stay visible in the TUI timeline.

## [1.0.34] — 2026-10-06

Project-owned goal runs, explicit continuation controls and a TypeScript
dead-code workflow extend autonomous work. MCP negotiation, prompt refinement
and the HQ cockpit become easier to inspect. Dependency audits, lifecycle
fixes, smaller source modules and a reorganized documentation set round out
the release.

### Added

- **Project goal catalog and isolated execution.** `/goals`, `/goals <id>` and WebUI **My Goals** expose goal ids, owning sessions, task/phase progress, blockers, branches and verification. New git-backed goals receive their own managed checkout and branch; phase changes integrate into that goal branch, which is retained for operator review. Other terminals' goals remain observable without transferring control. No-task progress and unexecuted verification stay unknown instead of appearing complete. See [project goals](../../architecture/project-goals.md).
- **Session YOLO+.** `/yolo plus` and `--yolo-plus` remove confirmation prompts for the current conversation, including its subagents. WebUI tabs keep independent policy. User-authored refusal rules and tool-declared `deny` still refuse calls; `--restricted` locks YOLO+ off, and repository/cloud config cannot enable it. Turning YOLO off also leaves YOLO+. See [approval levels](../../slash/yolo.md).
- **Required next steps and continuation limits.** `/nextsteps required [limit]`, `optional` and `limit <n>` control whether a finished turn supplies another action or an explicit completion marker, and how many automatic turns may run before input is needed. Required mode and unlimited continuation are the defaults; open todos take priority and repeated suggestions still stop the loop. CLI/TUI settings and WebUI per-tab execution settings share the controls. See [next steps](../../slash/nextsteps.md).
- **TypeScript dead-code analysis and cleanup.** `dead-code-scan` analyzes project-wide module reachability, symbol references, entries and dependency use, with stable finding ids, confidence, reasons and a diff preview. `dead-code-fix` rechecks selected findings, applies supported edits, typechecks affected packages by default and rolls back failed verification; backups support conflict-aware undo. The WebUI exposes findings, selection and cleanup. Published API and dynamic entrypoints still require operator judgment. See scan, preview, apply and restore.
- **Startup reasoning-effort selection.** The initial model picker gains a model-aware left/right effort strip. Only supported levels are offered; `default` preserves the configured effort, and changing the selected model resets the pending choice.
- **Replayable terminal wordmark.** The TUI startup banner assembles the existing WRONGSTACK artwork through a pixel formation. Clearing the conversation restarts the formation without changing the wordmark or leaving the previous history reachable above it.
- **HQ operator workflow.** Bookmarkable view URLs and browser history, a responsive keyboard-accessible navigation rail, operator context, pending-decision counts and cockpit attention shortcuts make fleet triage easier. Quick actions expose their command target. Missing telemetry stays unknown; Kanban text/status filters preserve board totals, ordering and WIP calculations. Mobile navigation includes approvals and events.

### Changed

- **Inspectable MCP interoperability.** The client rejects unsupported negotiated revisions without retrying an incompatible server indefinitely. CLI/WebUI management exposes negotiated protocol, capabilities and server instructions. Tool hints preserve read-only/destructive/open-world metadata as advisory information, while calls retain permission checks. Progress and log notifications are correlated with requests across stdio, SSE and Streamable HTTP. The declared revision remains `2024-11-05`; later transport/elicitation support does not claim full conformance to a newer revision. See [MCP conformance](../../mcp-protocol-conformance.md).
- **Shared refinement behavior.** Prompt and goal refinement resolve provider/model targets through the same rules, record effective target, usage and outcome, and share preview/recovery decisions across TUI and WebUI. Accept refined or English text, keep the original, edit, retry or cancel without a surface silently choosing a different action. Session history retains `enhance_usage` evidence. `/refiner` selects a dedicated provider/model; `/enhance` controls prompt refinement.
- **Documentation and catalogs.** Maintained guides are separated from dated audits, plans and designs. New onboarding, client API, package ownership, slash-command, shell-command and tool-workflow references document persistence and failure behavior. `pnpm docs:check` checks local links, source-derived catalogs, linked command coverage and plugin tool mappings. The website tool catalog contains 72 built-in tools.
- **Focused source modules.** Runtime, coordination, persistence, CLI boot, MCP, SAGE, tools, plugins, SDD, TUI, SimpleUI and WebUI implementation files are split into smaller modules. Unused helpers, barrels and interface components are removed; architecture snapshots and source-aware regression guards are refreshed.
- **Manual repository workflows.** CI, dependency audit and GitHub Pages deployment now run only through `workflow_dispatch`. A push or pull request does not start those workflows. The separate tag-triggered release workflow remains in place; maintainers must run validation and Pages deployment explicitly.

### Fixed

- **Goal lifecycle and ownership.** Pause stops admitting new tasks while active work settles; stop fences late phase/final-verification results. Stopping during final verification can resume that gate without replaying completed tasks. Setup, leases, phase integration, timed-out worker ownership and project maintenance cannot announce completion or admit overlapping work before the owner settles. The TUI retries transient goal-file reads even when the file stat is unchanged.
- **Fallback after cancellation.** A canceled request no longer starts another fallback-model selection or provider request.
- **SAGE anchor hygiene.** Symbol anchors are verified against the expected symbol type, rather than accepting a matching name in unrelated source text.
- **Dependency audit delivery.** Manifest changes produce dependency evidence across supported ecosystems, trigger the dependency-audit path and retain background reports through session teardown. Python canonical identities/non-registry dependencies and Gradle configuration aliases are handled consistently. A blank line inside pnpm's all-versions output no longer drops subsequent vulnerability records.
- **Dependency inventory parsing.** npm alias declarations, Dart quoted constraints and lockfile metadata, Go workspace/replacement handling, Composer dependency classification, Ruby constraints, Cargo metadata and Python requirements preserve their package identities and declared/resolved evidence.
- **Dead-code safety and resolution.** `import.meta` references, root-absolute entry globs, additional incoming edges, package/TypeScript resolution and dynamic/framework entry evidence retain reachable code. Cleanup preserves file content, avoids unsafe edits and supports verification/rollback instead of treating uncertainty as permission to delete.
- **Filesystem matching.** Brace alternatives remain whole in glob/tree/grep patterns, and Codebase Index ignore handling follows directory-pattern semantics. Windows agent-state protection normalizes trailing dots/spaces and alternate data-stream spellings before classifying sensitive paths.
- **TUI and activity evidence.** Bug-hunt progress, live agent rows, function-key panels and history viewport handling follow the rendered session state. PowerShell `pwsh` executions count as terminal activity. The fallback skill addendum is bounded by UTF-8 bytes rather than UTF-16 code units.
- **Build and verification contracts.** Removed server barrels no longer remain build entries; packed-artifact checks can resolve the tree-sitter grammar helpers, session-history switches handle refinement usage, and affected test/type/architecture inventories match the extracted modules.
- **Dependency overrides.** Workspace and lockfile overrides raise DOMPurify to `>=3.4.16`, sharp to `>=0.35.5`, and affected `source-map-js` versions to `1.2.2`. Electron's download path uses `global-agent@4.1.3`, removing the older logging dependency chain.

## [1.0.33] — 2026-10-05

A provider-account patch release. ChatGPT account catalogs now list every model
the account is entitled to, with reasoning levels and retirement notices, and
single-use OAuth refresh tokens rotate safely across concurrent processes.
Fixes cover fallback suggestions, Antigravity discovery, SDD run cleanup and
WebUI frames sent without a payload.

### Changed

- **ChatGPT account catalogs show every entitled model.** Every account catalog request, including the ChatGPT plan API's `/v1/models`, now advertises Codex client version `0.160.0`. The previous pin hid `gpt-6.1-sol`, `gpt-6-sol` and `gpt-6-luna`, and the plan API was queried without a version. `WRONGSTACK_CODEX_CLIENT_VERSION` overrides the version without a release. See [ChatGPT model catalog](../../chatgpt-model-catalog.md).
- **Account snapshots keep their own facts.** Account catalogs map reasoning levels and retirement notices, keep the curated display name, and no longer mark Codex models as non-reasoning. A same-id models.dev entry fills only the output ceiling and knowledge date the snapshot omits; context window, pricing and status are never copied. `openai-chatgpt` no longer inherits the public API catalog, which uses the API window and lists unrelated models; that catalog remains a per-model fallback only.
- **Model commands use the account snapshot.** `wstack models <provider>` and `wstack models caps` merge the account catalog, and CLI and WebUI discovery share one overlay. The plan runtime probe reads `max_context_window`, and discovery cache entries left by rotated refresh tokens are pruned.

### Fixed

- **OAuth refresh-token rotation.** Codex and Claude renew single-use refresh tokens inside the host's locked config transaction, so a second process adopts the rotated token instead of replaying a consumed one. A failed proactive refresh no longer fails a request whose current token is still valid. Refresh errors are classified provider errors without the raw response body, and ChatGPT plan renewal no longer re-verifies the ID token after the server rotates the pair.
- **Model visibility commands.** `wstack models hide`, `show` and `reset` no longer throw on the frozen live config after writing, and `reset <provider> <model>` removes that custom model instead of clearing the visible list.
- **Fallback suggestions.** Chain references are deduplicated after trimming, so a whitespace variant cannot add the same model twice.
- **Antigravity discovery.** A malformed or interrupted project-bootstrap response is a retryable discovery failure instead of being read as "no project".
- **SDD run cleanup.** A parallel run that returns from a dependency deadlock stops reporting itself as running, so worktree cleanup and rollback work instead of refusing an active run.
- **WebUI frames without a payload.** `session.delete`, `session.resume`, `session.focus` and `memory.sage.candidateResolve` frames sent without a payload receive a validation error instead of no response.

## [1.0.32] — 2026-10-05

Optional execution sandbox tiers and the general-purpose Scout identity extend
how WrongStack runs work. The coding loop gains result-aware repetition checks
and fresh post-edit diagnostics, while terminals, account discovery and retained
memory evidence improve. Cancellation and ownership fixes span the runtime.

### Added

- **Optional execution sandbox.** Exec-family tools (`bash`, `exec`, `git`) gain `read-only`, `workspace-write` and `full-access` tiers, Docker routing, a Windows helper backend and per-agent overrides. Approval expansion, denial events, `/sandbox --audit` and TUI/WebUI status make the selected policy visible. Sandbox mode is off by default; `policy-only` is advisory, and `full-access` does not route through containment. The Windows backend requires its helper path and rejects unsupported or unavailable configurations. Repository config cannot supply the backend, image or writable roots. See [sandbox configuration](../../configuration.md#toolssandbox--exec-family-sandbox-tiers).
- **General-purpose Scout identity.** `--system-scout` and `--system-prompt scout` expose a compact direct tool set, with the remaining enabled catalog discovered through `tool_search` and invoked through `tool_use`. Scout carries its identity into specialist workers and respects solo-session policy. Frequently used deferred tools can join the direct surface at the next session start. Launching outside a project suggests Scout for that launch or session without changing the saved profile default.
- **Scout activity report.** `/scout-stats [sessions]` compares prompt variants using recorded token usage, tool discovery, found-then-used calls and delegation. Older journals without a prompt variant remain unrecorded.
- **Post-edit LSP feedback.** With the LSP plugin and host hooks enabled, successful single and bulk edits return bounded diagnostics tied to file content, document version and server identity. Missing scope, stale results, silent servers and timeouts produce an explicit unverified notice. Diagnostic feedback does not replace tests or typechecks. See [coding-agent feedback](../../agent-feedback.md).
- **Specialists for general-purpose work.** Investigator, writer, translator and sysadmin roles extend the fleet beyond coding tasks.

### Changed

- **Result-aware repetition checks.** The loop detector compares canonical tool arguments and completed results, including errors and every call in a batch. Full-output fingerprints keep clipping and spool filenames from hiding unchanged work; changed output remains subject to run budgets.
- **Compact host terminals.** WebUI and SimpleUI deduplicate warnings, bound visible logs and worker rows, and expire logs and finished workers after 30 seconds. `WEBUI_VERBOSE=1` restores full console output. TUI startup records routine diagnostics at the configured log level while keeping errors and selection prompts visible.
- **Account model discovery.** ChatGPT plan API, Kimi, xAI and Meta renew expiring credentials before catalog requests and report discovery failures. Explicit curated ChatGPT overlay suggestions survive account snapshot refreshes; they do not establish account access, limits or pricing. Other account catalogs retain exact snapshot membership.
- **Required-skill guidance.** Bundled instructions define required skills for the lifetime of a task, including continuation and audit work.

### Fixed

- **Memory freshness.** Retained SAGE evidence is refreshed before provider requests so changed anchors and memory validity are reflected in injected context.
- **Canceled and closed work.** Late provider completions, image processing, research, Telegram queue sends and polling, MCP transports, ACP sessions and disposed browser clients no longer continue or publish work after cancellation, closure or shutdown.
- **Coordination and storage ownership.** Fleet presence retains the worker's session identity; failed subscription registration is restored; stale governance receipt owners, failed lock acquisition and path removal preserve ownership boundaries. Registry keys, plugin host state and shared secret graphs are handled without corrupting unrelated state.
- **Tools and input validation.** Numeric slash-command and diagnostic input, mailbox limits, streamed input, benchmark traces and JSON report failures are validated or reported. Gitignore rules preserve meaningful spaces and dependency parsing preserves `#` inside Cargo strings.
- **Accessible interfaces and navigation.** Focus rings, WebUI combobox and resize controls, mailbox interactions, sidebar/tab visibility, export fences and website navigation, hover intent and route handling are corrected.
- **LSP lifecycle.** Document tracking and bulk-write scope remain valid across version changes, server replacement and asynchronous diagnostic collection.
- **Release workflows.** Pages deployment validates versions, and release asset handling resolves both draft and published GitHub releases.

## [1.0.31] — 2026-10-03

ToolFlow brings compact tool orchestration to the existing execution gate, and
Session Story makes the selected session's recorded work visible. Persistent
Docker automation, isolated Code Assist runs and offline quality experiments
join the workflow, with lifecycle and policy fixes across the workspace.

### Added

- **WrongStack ToolFlow.** Compose repeated or dependent tool calls in sandboxed JavaScript, keeping each call's permission checks and session record. WebUI, TUI and SimpleUI show the run's purpose, call and failure counts, and measured output bytes. In the scripted-provider 50-read fixture, model-visible result text falls from 551,040 bytes in 50 blocks to 120 bytes in one block; both batched paths still use two provider requests. This measures fixture output, not live-model speed or billing.
- **Session Story and model dashboards.** A selected-tab timeline, activity charts, replay, team branches and recorded tool, file, memory and mail evidence make session and subagent work inspectable. Model comparisons show recorded reliability, latency, spend and work signals; missing evidence remains unknown.
- **Persistent automation.** Scheduled and signed GitHub jobs run in independent Docker source snapshots, with CLI, WebUI and SimpleUI controls, versioned templates, portable definitions, structured results and reviewable patches.
- **Code Assist and fleet mail.** The WebUI starts isolated assistance runs for files and symbols, and composes or replies to typed fleet mailbox messages.
- **Offline routing and quality experiments.** Benchmark and transcript commands compare deterministic grades, recorded usage, known cost and advisory review evidence without changing live routing.
- **Provider operations.** Native cloud profiles and read-only preflight diagnostics, plus a structured two-pane `/provider-quota` TUI browser.
- **Renewable account sign-in.** OAuth flows for xAI/Grok, Kimi Code, Meta and ChatGPT plan API are available across CLI, TUI and WebUI. Account-scoped model discovery and coordinated credential refresh keep saved profiles current across processes.
- **Session-owned artifacts.** Text, images, diffs and owned live browsers can be presented across WebUI and SimpleUI.

### Changed

- **WebUI navigation and display.** Session sidebar sections fold and reorder with saved layout preferences. Feature navigation, settings hydration and theme contrast are aligned, with a WCAG AA contrast readout.
- **Installers at wrongstack.com.** Standalone install scripts are served at `wrongstack.com/install.sh` and `wrongstack.com/install.ps1` alongside the GitHub release assets.

### Fixed

- **Companion and Council lifecycle.** Explore Companion triggers, queues, budgets and late-result publication are bounded; Brain Council decisions, live settings and lifecycle guards agree across surfaces.
- **Coordination and persistence.** Kanban assignment, completion and session mirrors retain their integrity; IPC ownership, prompt persistence, plugin guards and token accounting are hardened. Agent roster publication cannot resurrect a closing lease, and roster cache identity follows content.
- **Tools and diagnostics.** Package and native audit output is normalized, command execution and advisory policy are hardened, and only one circuit-breaker probe enters a half-open circuit.
- **Evidence and tests.** Goal completion markers are anchored, session-recap tool calls are counted once, and session sidebar tests use valid accessible-role query options.
- **Cache lifetime.** Responses with zero cache lifetime cannot be reused as stale responses.

## [1.0.30] — 2026-10-01

A provider-account release. Every provider sold on a plan or a prepaid balance
now reports what is left of it — in the statusline, the TUI sidebar and a WebUI
quota page — read from documented account endpoints that spend nothing. Z.AI /
BigModel and MiniMax get their own account planes, the ChatGPT (Codex) backend
gets the official client's truncation and error handling, and the WebUI opens in
a calmer layout. A long audit pass closes the release with several dozen
semantic fixes across the workspace.

### Added

- **Quota for every metered provider.** Kimi Code, OpenCode, OpenRouter and OmniRoute readings join Claude, ChatGPT, Copilot and Antigravity in the shared quota store; DeepSeek, Moonshot and SiliconFlow report their prepaid balance. A provider the built-in readers do not know can declare `quotaEndpoint` (URL plus JSON paths) — the key is only ever sent to the provider's own host. The TUI sidebar gets a quota section, and the WebUI gets a Provider Quota page plus a side-panel card that lists only the providers in use, refreshable on demand.
- **ChatGPT quota before the first turn.** `/openai-quota` reads `chatgpt.com/backend-api/wham/usage` (the official client's `/status` read, not a model call) through the active or any saved ChatGPT sign-in, and shows per-feature meters alongside the 5-hour and weekly windows.
- **Z.AI / BigModel GLM Coding Plan: `/zai-plan`.** Plan in force, 5-hour and weekly windows, the monthly MCP tool pool, per-model token usage with cache-hit rate, streak and service health. Code `1310` (weekly/monthly limit) is classified as quota exhaustion and waits for the real reset instead of a mis-parsed time zone. BigModel hosts now get the same wire contract as Z.AI.
- **MiniMax account plane.** Every `minimax*` catalog entry routes to the MiniMax provider by host, thinking is sent the way MiniMax documents it per model generation (M3 adaptive, M3.1-Flash effort levels), the unsupported 1-hour cache TTL is dropped, the token plan quota is read, a quota failure waits for the real window reset, and a `401` checks whether the key belongs to the other region.
- **Thinking signatures stay with their signer.** Thinking blocks are stamped with the host that signed them; a block from another signer (for example Z.AI's Anthropic endpoint) is not replayed to Anthropic, and an "Invalid signature" 400 drops the signed blocks and retries once.
- **Fallback suggestions.** Settings → Fallbacks proposes fallback profiles from the models.dev catalog of the providers you have configured — never disabled models, never an older generation when the provider ships a newer one.
- **Project agents prune stale knowledge.** Learned notes that cite a repo path which no longer exists are dropped from the buffer, the role document and addenda (archived, not lost), and the role document is bounded on save.

### Changed

- **The WebUI opens in a calm layout.** Settings → Display → "Workbench density" defaults to `calm`: system indicators fold into one health chip, display switches and session tools move into menus, the activity bar shows six panels plus a tools launcher, Agents opens the right-hand inspector, and message footers appear on hover. `full` keeps the previous screen exactly.
- **ChatGPT (Codex) follows the official client more closely.** Tool output is truncated by the model's published `truncation_policy` (head and tail kept, deterministic so the cached prefix stays stable), `usage_limit_reached` carries its reset time, a server-side model reroute is announced once, and the two failures whose raw text does not say what to do get a readable message.
- **YOLO risk gating** catches more destructive shapes: `+refspec` force pushes and combined short-flag clusters, `del /s` and `Remove-Item` switch-value forms, disk and partition wipes, separators glued to a word and command lines nested inside one argument.

### Fixed

- **Behind WrongProxy, host detection read the proxy.** MiniMax and Anthropic checks used the request URL's hostname, so behind the local proxy the MiniMax transport was never built and a real Anthropic API key was sent as `Bearer`. Host checks now resolve the upstream host.
- **Interrupted parallel tool calls on resume** produced a duplicated `tool_use`; their results now merge into one user turn.
- **Multi-byte text split across chunks** was corrupted in hook output, the MCP HTTP server body and the perf runner.
- **Locale-sensitive offsets.** Lower-casing that changes string length (`İ`) shifted match offsets in transcript search and in path-guard quoting checks; SQLite's ASCII-only `LOWER()` missed non-Latin SAGE fallbacks; LSP byte columns were read as UTF-16.
- **Plugins parsed tool output in the wrong format** for Biome 2 JSON (lint-gate), Mocha JSON (test-runner-gate) and file-less `tsc` errors (type-gate); template auto-escape escaped the template's own text, not just substituted values; plugin version ranges only honoured `^`, `~` and exact pins.
- **MCP OAuth sign-in failed on empty optional fields.** A token response with `"scope": ""` or a `null` `refresh_token`, `expires_in` or `token_type` was rejected as malformed; RFC 6749 makes these optional, so they now read as absent.
- **Redaction** missed secret names containing digits (`R2_`, `B2_`, `S3_…`) and `ACCESS_KEY` / `SECRET_KEY` in commands.
- **Smaller fixes:** checkpoints missed renamed files (`git diff` now runs with `--no-renames`); a dangling edge or cycle dropped tasks from a goal plan; SDD reported "all tasks completed" at 199/200; diff counters treated `+++`/`---` lines inside hunks as headers; non-Latin project-agent directives deduplicated as identical; a corrupt SAGE graph row or a failed Chronicle journal constructor no longer poisons later reads; HQ log state survives a partial read; Rust `cr"…"` literals and YAML/Ruby/CSS line matches index correctly in the codebase index.

## [1.0.29] — 2026-09-29

A SAGE release. Project memories now travel with the project: an enabled HQ
connection replicates project, file and symbol memories to every client that
carries the same project identity, and `wstack sage sync` does it without a chat
session. Claude Code, Codex, Cursor and Antigravity can read that memory and
propose to it through `wstack sage connect`. The WebUI Memory view searches SAGE
and the vector index through one ranked, paged backend. OpenAI-compatible
endpoints learn which reasoning echo field they accept, and a round of parser and
tool fixes closes the release.

### Added

- **SAGE memories sync across machines through HQ.** With HQ enabled, `project`, `file` and `symbol` memories (including updates and deletions) replicate to HQ and to every connected client with the same HQ project ID; the committed `.wrongstack/project.json` is the identity to share. User and session memories, review candidates, audit logs and local retrieval counters stay local. The CLI bridge polls a constant-size change clock on the project's SAGE owner every three seconds, so an unchanged store is not scanned again, and writes from MCP and other local hosts advance the same clock. SQLite tracks logical revisions and durable tombstones: concurrent offline edits resolve by revision, then deletion precedence, then a stable nonce — never wall-clock time — and a partial snapshot is never read as a deletion. Frames are chunked below 512 KiB, records are capped at 256 KiB, an invalid record warns without stopping the rest, and a receiver stalled for 10 seconds is dropped and reconciles on reconnect.
- **`wstack sage sync` runs that bridge without a chat session.** It uses the configured `Sage.storage.directory`, custom paths included. `--restart-service` restarts only the project's SAGE owner first (useful right after an upgrade); plain `sage sync` never restarts a running owner, and open CLI sessions are left alone.
- **External coding agents can use SAGE: `wstack sage connect`.** `wstack sage connect claude-code | codex | cursor | antigravity | all` writes the client's project MCP entry (`.mcp.json`, `.codex/config.toml`, `.cursor/mcp.json`, `.agents/mcp_config.json`) plus a skill or rule that tells the agent when to recall and how to propose. `connect print` emits the JSON/TOML for any other MCP client, and `wstack sage disconnect` removes only the entries it wrote. The server behind it, `wstack sage mcp --origin <client>`, is attach-only (it never starts a SAGE daemon and answers "No running WrongStack SAGE daemon" until WrongStack is open in the project), releases its socket after 30 s idle, serves the read tools plus `memory_candidates` narrowed to `list`/`propose` — proposals are stamped with the caller and become memory only through WrongStack review — and searches lexically, because semantic fusion lives in a WrongStack host. MCP servers can now send `InitializeResult.instructions`, and the SAGE server uses it to put a usage guide in front of the model.
- **One ranked search across SAGE and the vector index in the WebUI Memory view.** Both corpora are ranked score-descending with the entry id as a deterministic tiebreak and page through opaque cursors bound to the query, corpus, filters and ranking version; an invalid or mismatched cursor is refused instead of silently ending the list. A SAGE hit shows its ranking source and channel scores, a vector hit its cosine score and, when it mirrors a SAGE memory, a validated link to it. The WebUI search excludes session-scoped records (its access token carries no agent-session identity), a failed query embedding is an explicit "provider unavailable" error rather than zero results, and existing `searchSage`, `listSagePage` and raw vector-tool callers keep their behavior.
- **GPT-6.1 Sol** joins the ChatGPT (Codex) sign-in model list.

### Changed

- **Solo sessions can keep their read-only companions.** The session subagent policy has three states instead of two: `all`, `companions` (solo, except the resident Memory and Explore companions, which cannot change anything) and `none` (strict solo). The browser's session-scoped preferences carry the new setting the same way the server does.

### Fixed

- **Reasoning echo on OpenAI-compatible endpoints.** There is no shared field for sending a previous turn's reasoning back: DeepSeek and Kimi require `reasoning_content` in thinking mode, Cerebras rejects that name and takes `reasoning`, and a strict endpoint may accept neither. Known hosts now get their field up front, and any other endpoint that refuses the field it was sent teaches the adapter the next one (`reasoning_content` → `reasoning` → omit) for the session, at the cost of one failed request. `reasoning_effort` is sent as chosen and dropped only when the endpoint names it in a 400/422.
- **`replace` with a brace glob in a comma list failed.** `files: "*.{ts,md}"` was split on the comma inside the braces and failed with `file not found "md}"`; the list now keeps brace groups whole. The ripgrep fast path also skips `node_modules`, `dist` and `build` like the native walker does, so an un-gitignored build folder is no longer rewritten only on machines that have ripgrep, and a filter the matcher cannot express fails up front instead of reporting zero changes as success.
- **`edit` corrupted non-text files.** It rewrote the target from a UTF-8 decode, turning invalid sequences into U+FFFD; it now refuses binary files and PDFs the way `read` and `replace` already did.
- **Session references resolve the same way everywhere.** Delete, search and fork accept the same unique leaf or prefix as resume (and the `.jsonl` / `.jsonl.gz` suffix), an ambiguous reference throws instead of picking a session, a forked child records its parent's canonical id, overlapping idle-archive passes no longer clear each other, and a non-finite checkpoint age throws instead of deleting a checkpoint written moments ago.
- **TechStack read several ecosystems wrong.** `mix.lock` (colon map syntax) lost every locked Hex version; a PEP 508 extras bracket ended the TOML array early and dropped later Python dependencies; Swift `"1.0.0"..<"2.0.0"` and `"1.0.0"..."2.0.0"` requirements dropped the whole declaration; nested Maven `${property}` references stayed in the purl; NuGet floating (`13.*`) and range declarations became purl versions; and the snapshot diff collapsed several installed versions of one package into a single entry, hiding all but the last from OSV.
- **Smaller fixes:** the `taskkill` guard missed `/PID:1234` and `/IM:node.exe`; `file-watcher` doubled the file name on a single-file watch; the LLM context selector crashed on a non-array `kept`/`collapsed`; the vector mirror of a SAGE memory could attach to another memory with the same text; MCP clients sanitize non-finite timeouts and body caps; ACP session updates are checked against the session they name.

## [1.0.28] — 2026-09-29

Project Kit arrives: reusable, verified project scripts with schemas, revisions
and run history, and a Tool Coach that points the agent at a matching kit before
it writes another one-off script. SAGE gains an evidence-based feedback loop, a
read-only Memory Companion that checks injected memories against current source,
and conditions that say when a memory applies. Project daemons recover when two
releases fight over one metadata file, and a round of audit fixes covers ACP,
`/commit`, the git plugins and the WebUI server.

### Added

- **Project Kit — reusable executable capabilities per project.** A kit under `.wrongstack/project-kit/<name>/` pairs a guide, input and output schemas, a `.mjs` entry and 1–32 verification cases. `project_kit` lists, inspects and templates kits and shows their history; `project_kit_run` verifies and runs them. A revision hashes the whole bundle, a new or changed revision must pass verification before ordinary use, and each run snapshots its source under `.wrongstack/project-kit-runs/`. Runs go through the confirmation-gated execution path with inputs on stdin (never argv); a kit is arbitrary Node code, not a sandbox, and its declared effects grant nothing. Records keep the child's exit code and a bounded, redacted stderr tail. The WebUI has a **Project Kit** page (activity bar and command palette) listing kits, guides, schemas, verification state and the latest 100 runs; its actions prepare a chat draft rather than running anything. See [Project Kit](../../project-kit.md).
- **Tool Coach suggests a matching kit.** At the start of each user turn a local matcher (no extra model call) ranks kit names and descriptions against the task and offers at most three. After a tool batch that looks like a one-off script in a temp or scripts directory, or a long inline analysis script, it adds one reminder per turn when a relevant kit has not been inspected. It never blocks, undoes or runs anything. `features.toolCoach` controls it.
- **SAGE feedback after real use.** `memory_update` takes a feedback-only payload (`useful`, `outdated`, `incorrect`, `irrelevant`, `uncertain`) with the observed revision and evidence. Feedback leaves content, confidence, freshness and ranking unchanged; the last eight distinct judgments are kept. `outdated` and `incorrect` open a non-destructive investigation candidate in the review queue, and resolving an old proposal can no longer archive a record corrected since. See [SAGE feedback lifecycle](../../sage-feedback-lifecycle.md).
- **Memory Companion.** The fleet host runs a lazy, read-only companion on the `memory-curator` role that checks injected memories and stale path matches against at most four bounded, scrubbed project files and returns `supported / outdated / contradicted / unverifiable / irrelevant` with exact source quotes. The host re-checks the memory revision and source hashes before posting a same-session note; the companion cannot edit code, change memory, delegate or run commands, and it pauses at 82% context pressure. It replaces the old after-run `SessionMemoryCurator` writer; `features.memoryCurator: false` turns it off.
- **Memories can say when they apply.** `remember` takes an optional `validity` statement with up to four literal `source_contains` checks, evaluated against bounded project files as `satisfied`, `not_satisfied` or `unknown` — no commands, expressions or regexes. The WebUI editor, detail and injection panels show the conditions, their latest results and companion reviews for the matching revision.
- **Stale reasons, usefulness and "never inject" in the WebUI.** Memory detail shows why a record went stale and its use and injection counts; the delete dialog can also mark a memory never to be injected again. All seven locales carry the new strings.
- **The Claude sign-in explains what it is for.** The TUI and WebUI OAuth panels now say the Claude login adds an `anthropic-oauth` provider for extra usage, and that spending a Claude subscription goes through OmniRoute; localized in every language.

### Changed

- **The Brain's file-churn signal waits for 20 edits** to one file within 10 minutes (was 5), and edit count alone is no longer treated as proof of an edit/revert loop. The stall signal no longer fires while a tool is still running. Explicit `brain.monitor.fileChurnThreshold` and `fileChurnWindowMs` settings are kept.
- **Council answers that are not JSON are parsed instead of discarded.**

### Fixed

- **Two project daemons could lock every client out after an upgrade.** 1.0.27 changed the endpoint name, so an old and a new daemon could both run and write the same `server.json`; whichever wrote last owned the token and the other's clients were refused for good. A daemon now rewrites its metadata when a refused token shows it was replaced, and the Session Catalog, Kanban and codebase index clients retry once after re-reading it.
- **Project Kit runs lost their result about a quarter of the time.** The kit child exited from inside the IPC send callback, which fires when the message is queued, not read; it now closes the channel first and exits on a later turn.
- **ACP:** pending requests are rejected when the agent connection closes, concurrent prompts are serialized, binary WebSocket frames and UTF-8 split across HTTP chunks are handled, mode/config changes persist, and image prompts are validated.
- **`/commit` and `/push`.** `--dry-run` previews the index `/commit` would actually record (after `git add .`) and the heuristic message reads the staged change set; `--no-llm` no longer counted as `-n`, `--follow-tags` as `--force`, or `--no-verify` as a dry run; and `/push` passes one remote instead of every remote, so repositories with two remotes can push.
- **Git plugins.** branch-guard judges an operation on the branch it lands on; semver-bump commits only its own files and skips the tag when the commit fails; git-autocommit warns about its scope.
- **WebUI server:** the collab mirror scrubs secrets; terminal create/close races; worktree removal guards branch-only orphans, a live directory and case-folded paths; the SDD wizard runs one operation at a time and the SDD board reads durable run state; git info survives a detached or failed git.
- **Smaller fixes:** child output is decoded UTF-8-safely across chunks in bench, CLI and core; a pre-tool hook that skips a tool is honored by the executor; the requirement-intake store tolerates malformed records and unreadable files; the secret scrubber catches passwords in any `scheme://user:password@host`, lowercase `aws_secret_access_key` and Azure connection strings; on Windows, small `.wrongstack` directories get an inheritable owner-only ACL once instead of `icacls` on every write.

[Older entries](volume-013.md)
