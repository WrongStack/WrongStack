# Changelog history — Volume 012: 1.0.9 to 0.305.1

[Current changelog](CHANGELOG.md) · [History index](docs/changelog-history.md)

## [1.0.9] — 2026-09-13

### Added

- **`delegate` no longer blocks the leader.** The tool now runs its worker in
  the background by default and returns at once with
  `{status:'running', delegationId, taskId}`. When the worker settles, the
  result is delivered to the owning leader automatically as a
  `[DELEGATION RESULT]` block at its next iteration boundary — no polling, no
  mailbox round-trip. If the leader is idle, the host starts a new leader turn
  for it (auto-wake): held while no surface displays the session, never fired
  for outcomes the user caused (fleet stop), and bounded by a rate limit and a
  cap on consecutive woken turns. Esc/Stop on the leader does not cancel a
  running background delegation. ACP sessions never start a turn on their own:
  the client gets a "background delegation finished; send any message to
  continue" notice and the result is injected on the next `session/prompt`.
  `wait: true` restores the old blocking call and result shape for short work
  whose verdict gates the next step, and `await_tasks` on a delegated task
  still consumes the result in-band. Two trusted-config switches (user profile
  or `config.local.json` only — `fleet` is stripped from in-project config):
  `fleet.delegate.autoWake` (default `true`) and `fleet.delegate.defaultWait`
  (default `false`; set `true` to roll back to blocking). If you disabled
  `delegate` through `tools.disabledTools` because it froze the leader, you can
  re-enable it with `/tool enable delegate`.

### Changed

- **`pnpm release:fast` skips the two gates CI already covers.** The new
  `release-fast` gate profile swaps the coverage gate for a plain `pnpm test`
  run — the same suite, without V8 instrumentation or threshold accounting —
  and drops the network `audit` gate. Both are re-asserted by CI on the same
  commit. `pnpm release` still runs the full 18-gate matrix.
- **A version bump no longer invalidates the release gate cache.** Every release
  begins with a version-only bump across all workspace manifests, and the cache
  fingerprint hashed those manifests verbatim — so the one run that most needs
  a cache hit could never get one. `package.json` files now contribute to the
  fingerprint with their top-level `version` blanked out. Gates that read
  versions are absent from the cacheable set and still re-run unconditionally.

### Fixed

- **Cancelling an ACP prompt is reliable at every phase.** An abort during
  session creation, a running prompt, or a concurrent transport failure now
  leaves the client reusable and sends the matching cancellation when a remote
  session exists.
- **Session history operations no longer race active writers or leave them
  closed.** Clearing a session reopens its append handle and evicts stale
  cached data; rename refuses a session that is in use; background-delegation
  bookkeeping is durably flushed.
- **SDD state is safer under partial filesystem failures.** Snapshot and
  command input are validated, index updates are serialized, failed queue
  acknowledgement cannot replay a batch, and resolved worktrees are released
  on both successful and failed task paths.
- **Small TUI terminals keep picker controls visible.** Autonomy, design, and
  resume pickers all honor the measured vertical budget instead of overflowing
  beneath the input and status bars.
- **Undoing a WebUI turn also prunes its execution records**, preventing stale
  tool state from accumulating after repeated turn rewinds.
- **npm 10 can install and update WrongStack without an Arborist replacement
  loop.** The published providers package no longer depends on
  `ai-gateway-provider`, whose optional OpenRouter 2.x adapter requires AI SDK
  6 while WrongStack requires AI SDK 7. Cloudflare gateway routing now uses the
  compatible AI SDK 7 providers directly, and the release matrix installs the
  packed package with npm 10.9.8 to prevent the invalid peer graph returning.
- **The WebUI terminal opens on macOS regardless of package manager.**
  node-pty 1.1.0 ships `prebuilds/darwin-*/spawn-helper` without the exec bit
  (microsoft/node-pty#919), so npm, pnpm and bun installs all failed every pty
  spawn with `posix_spawnp failed`. WrongStack now restores the bit when it
  loads node-pty — a postinstall script would be skipped by bun's untrusted
  lifecycle policy and by `--ignore-scripts`. If the install directory is
  read-only, the terminal error prints the exact `chmod +x` command to run.
- **Rotated-out HQ credentials no longer linger until restart.** Reloading the
  login-attempt store clears its in-memory entries before applying the
  persisted snapshot.
- **README no longer documents a `--no-features` flag.** The flag was never
  implemented in any package; the offline claims that rested on it were removed
  and the comparison table now describes running against local models instead.

## [1.0.8] — 2026-09-12

### Fixed

- **Adaptive concurrency now sees rate limits at all.** It listened for event
  names the runtime never emits, so a 429 never reached it. Detection keys on
  `provider.attempt.failed` — deliberately the only trigger, because
  `provider.retry` and `provider.error` fire for the same attempt and counting
  all three halved concurrency three times per 429. Recovery keys on
  `provider.attempt.completed`.
- **Search no longer leaks build output.** The recursive walkers skip ignored
  directory entries, but that never protected the walk root itself, so naming
  `dist` (or a file under it) explicitly returned matches from it.
- **Pasting text that mentions bracketed-paste markers is no longer corrupted.**
  The TUI stripped every `[200~` / `[201~` occurrence globally, deleting the
  literal spellings inside pasted docs, logs, and tests; the closer is now the
  last match and the opener only the first. The partial-ANSI filter was also
  unanchored, which swallowed ordinary fragments shaped like `[hello]` or
  `[file:a.ts]`.
- **`/lsp restart` no longer reports success and then leaves the server
  failed.** A restart replaces the child process before the previous one's exit
  event arrives; the stale event closed the new connection and overwrote its
  state.
- **LSP results survive non-`file:` URIs.** Servers that answer with `jdt:` or
  `vscode-remote:` targets threw inside path conversion and aborted the entire
  result; those locations are now reported verbatim. The diagnostics freshness
  set is bounded alongside its cache.
- **A skipped task no longer strands its dependency graph.** `skip` was the one
  terminal transition that could leave a dependent permanently blocked by an
  already-failed dependency without emitting `deadlock`.
- **`git clean` force detection covers combined short flags** in any order
  (`-df`, `-xdf`), not only clusters beginning with `f`.
- **An empty IPC socket path is reported as what it is.** It previously
  surfaced as a length problem, sending the operator off to shorten `TMPDIR`,
  which cannot help.
- **Project-root containment no longer rejects paths by prefix.** A path whose
  first segment merely begins with `..` was treated as escaping the root.
- **The SQLite driver is resolved once** instead of on every database open.
- **An empty `USERNAME` environment variable no longer shadows `USER`.**

## [1.0.7] — 2026-09-11

### Fixed

- **Interrupted publishes can be resumed.** The workspace publish script covers
  the partial-release path, so a run that fails partway no longer requires
  republishing packages that already landed.
- **A director test flake was closed** by draining pending manifest writes
  before cleanup tears the temporary directory down.

## [1.0.6] — 2026-09-11

### Added

- **`/resume` opens the session picker directly.** The command is aliased onto
  `/sessions` so the picker is reachable from either name.

### Changed

- **CLI cold start is roughly 75% faster (−313 ms).** The session shell is
  loaded through granular subpaths instead of one broad import.
- **Tool errors carry usable diagnostics.** JSON schema validation was tightened
  and error detail no longer restates the error category.
- **The TUI runtime was decomposed.** `runTui`, the key handler, and the slash
  command hook were split into focused units behind frozen export-surface,
  registration-order, and key-replay tests that pin the previous behavior.
- **The audit workflow gained an advisory-suppression gate.**

### Fixed

- **The TUI sidebar scrollbar rail is persistent**, ending a bottom-right
  flicker.

### Security

- **Two open-mode credential paths were closed** (WS-SEC-06, WS-SEC-10).
- **Rotating the HQ password now requires a real authentication factor**, not
  just `auth.admin`.
- **The desktop trust boundary receives the real actor**, so its gates can
  actually deny.
- **Every project-supplied prompt fence routes through a single helper**,
  removing the duplicate definitions that could drift apart.

## [1.0.5] — 2026-09-10

### Added

- **The TUI sidebar reaches bottom-panel quality.** All 13 sidebar twins gain
  direct scrolling and a scrollbar, the sidebar stays pinned while a routed
  panel needs it, and the inspect overlay body scrolls too.
- **WebUI activity-bar icons are drag-reorderable**, and the order persists.
- **The LSP plugin validates its arguments.** `parseArgs` covers every option
  and lazy-start faults are handled instead of surfacing as silent failures.

### Changed

- **Activity-bar main-view icons are ordered by delivery pipeline.**
- **The LSP plugin's `/stop` is namespaced-only**, so it cannot shadow a core
  command.

## [1.0.4] — 2026-09-09

### Added

- **Atlas adds ranked codebase context.** Repo-map and context tools rank the
  most relevant parts of a repository, while `/codebase-map` makes that view
  available from the CLI.
- **LSP integration supports TypeScript 7 and arbitrary stdio servers.** Native
  TypeScript language-server operation, custom commands and file extensions,
  semantic agent tools, and dynamic tool availability are covered end to end.
- **Codex can execute over WebSockets.** Account-aware model discovery remains
  authoritative, while child threads keep independent request identities and
  share only the intended session cache partition.
- **ACP sessions can complete terminal-based authentication and attach MCP
  servers supplied by the client.** Authentication and MCP lifecycles now stay
  scoped to the ACP session that created them.
- **The desktop shell now uses React for project and session navigation.** It
  keeps one WebUI view alive, reclaims unused project servers, and ships through
  the desktop packaging pipeline with the WrongStack application icon.

### Changed

- **Profile switches hot-rebind provider configuration.** Watcher-owned state is
  preserved while settings from the abandoned profile are removed.
- **Owner-profile defaults and section-aware settings management are now the
  standard configuration path.** Operators can reset confirmed sections and
  transfer settings with `wstack config-export` and `wstack config-import`.
- **`tokenSavingMode` now defaults to `auto`.** Agent guidance and LSP
  documentation were expanded to match the runtime behavior.
- **The release pipeline no longer builds or advertises a Windows portable ZIP.**
  End-to-end Playwright coverage moved from a dedicated CI job to the explicit
  `check:e2e` gate.

### Fixed

- **Interactive boot exposes the canonical Director toolset without duplicate
  registrations or stale tool references.** Lazy-catalog tools are wired
  through their real gateway.
- **Session and board storage remain bounded.** Session-store retention prevents
  unbounded growth, and archived Kanban boards gain a second retention stage.
- **MCP transport is more robust.** Protocol versions are negotiated correctly,
  JSON-RPC request IDs stay within JavaScript's safe integer range, and unused
  configuration was removed.
- **Provider, desktop, and daemon lifecycle faults are visible and recoverable.**
  Codex WebSocket listeners are type-safe, desktop packaging includes the full
  application, and an unexpected codebase-index daemon exit is reported.

### Security

- **Destructive YOLO approval is configured per action kind and owned by the
  user.** Documentation no longer describes YOLO as blanket auto-approval.
- **CLI WebSocket handshakes are verified before a session is accepted.**
- **Runtime safety and quota primitives were extended across CLI and UI
  surfaces,** including observable slash-command refusal notices.

## [1.0.0] — 2026-09-05

> **WrongStack 1.0.0 — The stable, production-ready release.** This milestone
> ships after months of incremental improvements: a hardened kernel with Chronicle
> event journals, Brain councils with multi-round deliberation, an SSA-based loop
> breaker, 73 managed plugins, 29 bundled skills, first-class ACP fleet control,
> and a full six-interface deployment surface. From here, every change follows
> semver.

### Added

- **WrongStack graduates to 1.0.0.** The kernel is stable, the tool contract is
  sealed, the runtime gate (audit, build, contracts, typecheck, tests) passes
  reliably, and the publish pipeline is automated. This is the first release
  intended for production use.
- **`wstack bench run` works out of the box.** The bundled six-task Node `core`
  suite is the new default, graded by real tests. `--suite smoke` remains a
  three-task wiring check. (`packages/bench`, `wstack bench run`)
- **Benchmark reports expose variance and failures.** `--repeats N` adds Pass@N,
  All-pass, and per-task flakiness alongside Pass@1. Results stream to
  `results.jsonl`, the report names grader and agent failure details, and
  `wstack bench compare` refuses to silently compare incompatible harnesses.
- **Brain councils deliberate twice before a decision.** The first round is
  independent; the optional second round presents other ballots as untrusted
  quoted data, lets seats revise only on substantive evidence, and records how
  many votes changed. Set `/brain council rounds 1` for a single-round panel.
- **Chronicle gains a configurable volume policy.** `chronicle.detail` can fold
  routine high-volume telemetry into bounded counters while always keeping
  failures, denials, and cancellations as raw evidence. Retention limits cover
  days, events, and disk usage.
- **GPT-6 Astra available under the ChatGPT sign-in provider.** Leads the Codex
  picker as the recommended model. Supports text and image input, 1.05M context /
  128k output window.

### Changed

- **Chronicle journals use less disk without weakening verification.** Event
  payloads are losslessly compressed when beneficial, legacy rows remain
  readable, and incremental vacuum returns pages after purges or event-limit
  trims instead of keeping the database at its historical high-water mark.
- **Brain decisions carry more operator context** across CLI, TUI, SimpleUI, and
  HQ, with full council deliberation and voting metadata surfaced in slash
  command output.
- **Context window pressure reporting is now three-stage.** The CLI shows
  `warn / soft / hard` thresholds separately instead of a single percentage.
- **CLI flag table now documents** `--no-mouse`, `--eternal`, and `--skip-index`;
  `/hq` and `/supervisor` are now covered in the slash-command table.
- **README HQ coverage added** — documents the cross-machine HQ surface,
  auto-discovery, token scopes, telemetry streams, persisted event/snapshot/
  timeseries storage, alerting, and guarded command routing.
- **README plugin section updated to the 73-plugin catalog** — replaces the
  stale table with the current catalog-backed list; calls out retired plugins
  (`web-search`, `json-path`) with their built-in tool replacements.
- **README observability count corrected** from 53 typed events to 97 typed
  events, matching the current kernel `EventMap`.
- **README bundled-skill count corrected** to 29 and now includes the
  `plugin-author` bundled skill.

## [0.320.1] — 2026-09-04

### Added

- **`gpt-6-astra` is available under the ChatGPT sign-in (`openai-codex`) provider.**
  GPT-6 Astra leads the Codex picker as the recommended model and is present in
  both the curated overlay and Core's offline `CODEX_MODELS` floor. It supports
  text and image input, the same wire reasoning efforts as the 5.6 line, and a
  declared 1.05M context / 128k output window; the live `/codex/models` probe
  remains the runtime authority. `gpt-5.6-sol` is no longer tagged current.
  (`packages/core/src/models/codex-catalog.ts`, `packages/cli/data/providers.json`)
- **A useful benchmark now works out of the box.** `wstack bench run` defaults to
  the bundled six-task Node `core` suite, graded by real tests. Use `--cell
  provider/model` (or a saved model) without cloning a dataset or writing a
  config. `--suite smoke` remains a three-task wiring check, not a quality
  score. (`packages/bench`, `wstack bench run`)
- **Benchmark reports expose variance and failures.** `--repeats N` adds
  Pass@N, All-pass, and per-task flakiness alongside Pass@1. Completed rows
  stream to `results.jsonl`, the report names grader and agent failure details,
  and `wstack bench compare` refuses to silently compare incompatible harnesses.
  (`packages/bench`, `wstack bench compare`)
- **Brain councils can deliberate twice before a decision.** The first round is
  independent; the optional default second round presents other ballots as
  untrusted quoted data, lets seats revise only on substantive evidence, and
  records how many votes changed. Set `/brain council rounds 1` for a
  single-round panel. (`/brain council`)
- **Chronicle gains a configurable volume policy.** `chronicle.detail` can
  fold routine high-volume telemetry into bounded counters while always keeping
  failures, denials, and cancellations as raw evidence. Retention limits cover
  days, events, and disk usage. (`packages/core/chronicle`)

### Changed

- **Chronicle journals use less disk without weakening verification.** Event
  payloads are losslessly compressed when beneficial, legacy rows remain
  readable, and incremental vacuum returns pages after purges or event-limit
  trims instead of keeping the database at its historical high-water mark.
  (`packages/core/chronicle`)
- **Brain decisions carry more operator context across the CLI, TUI, SimpleUI,
  and HQ.** The shared decision flow now exposes deliberation and telemetry
  data to the surfaces that render and inspect a council outcome.

### Fixed

- **Benchmark comparisons now include the operator's effective harness policy.**
  The sandbox hashes behavior-affecting settings it actually reads, while
  excluding credentials and the chosen provider/model. Different skills,
  token-saving, or system-prompt settings can no longer masquerade as a model
  difference. (`packages/bench/src/isolation.ts`)
- **Incomplete runs no longer flatter a model's cost or exit successfully.**
  Timed-out and crashed rows are labelled as lower-bound usage rather than
  ordinary zero-cost work; a matrix where every attempt crashes exits non-zero.
  (`wstack bench run`)

## [0.320.0] — 2026-09-04

### Added

- **The statusline picker owns the full rail contract.** `/statusline` now decides which chips render, on which of the four rails, and at what density; the bar consumes that layout through a single shorten-before-drop fitter (`layoutRail()`), so a narrow terminal concedes detail rather than dropping chips. A pinned-density chip never degrades — it can only be dropped. The rails regrouped by volatility into L1 identity, L2 vitals, L3 safety & work, and L4 async, matching the grouping already used by `core/statusline`, and the click map consumes the same layout as the renderer so mouse hit-testing cannot drift from what is drawn. (`54a0aadfe`)
- **Session storage policy is wired into session-store construction.** `DefaultSessionStore` takes a hot/cold `storage` policy resolved from `resolveSessionLoggingConfig(config)`, so the setting affects real construction rather than only the type definitions. With `sessionLogging.storage.autoArchive` enabled, the container also kicks off an idempotent background `archiveIdle({ backfill: true })` on first construction — it walks the existing sessions directory so upgrading a long-lived project compresses its backlog on the next restart instead of waiting out `archiveAfterDays` again. The call is fire-and-forget and a rejection is only logged: a session store must never refuse to construct because archive-idle could not reach disk. (`c3049dec2`)
- **The TUI theme registry grew from 50 to 64 presets.** Fourteen palettes were missing from the picker: `oceanic-next`, `one-half-dark`, `ayu-mirage`, `seti`, `paraiso-dark`, `darcula`, `slack-dark`, `vitesse-black`, `atom-dark`, and `github-dark-high-contrast`, plus four original themes aimed at gaps no port covered — `contrast-max` (pure black, AAA-targeted text and borders), `colorblind-safe` (blue/orange coding with no red-vs-green reliance), `sandstone` (warm stone neutrals), and `everforest-hard`. Every preset is selectable through `/theme`, the CLI picker, and the boot theme adapter, and is validated by the same per-preset contrast gate. (`a08d78c63`)

### Fixed

- **`/help <slash>` and `/help <slash> <deep>` reach the shared help renderer.** `slash-deep-help.ts` shipped with five exports and ~40 tests to keep the in-REPL and `wstack <sub> --help` surfaces from drifting — and no production caller. So `/help mcp` showed only `/mcp`'s short inline string, and `/help mcp add` answered `Unknown command: /mcp add`. `/help <slash>` now appends the focused block after the inline help (the inline field teaches the slash form a REPL user actually types, so it is kept rather than replaced), and a two-token query renders the deep block. (`help.ts`)
- **A dead duplicate of the WebUI trust-boundary authorizer was removed.** `packages/cli/src/webui-server/privileged-actions.ts` exported its own `authorizeCliWebUIAction` plus a `createCliProcessRoutes` factory, both referenced only by their own test; every real host wires process routes through `webui-server`'s `authorizeWebUIAction` instead. The copy had already fallen behind the original — it dropped `sessionId` from both the trust request's `actor` and its `scope` — so wiring it up later would have silently weakened session attribution on `process.kill`. (`privileged-actions.ts`)

- **`/flow` is reachable.** The text-first cross-board Kanban view shipped fully implemented and tested, but `createWorkbenchSlashCommand` was never mounted into any registry — it sat in `architecture/test-only-exports.json`, where green coverage proved the function worked while no user could invoke the command. It is now registered alongside `/kanban` in the TUI's core command mount. (`docs/slash/README.md`)
- **Twelve registered slash commands were missing from the slash-command overview.** `docs/slash/README.md` presents its tables as derived from the registration sites, but `/theme`, `/tier`, `/effort`, `/profile`, `/sidebar`, `/intake`, `/provider-status`, `/connections`, `/flow`, `/solo`, and `/cron` appeared in none of them, and had no per-command page either. All are listed now, and the overview once again covers every registered command name.

- **The plugin feature matrix stopped advertising tool names that do not exist.** `docs/feature-matrix.md` is the only place that maps a plugin to the tool ids an operator actually types, and it is hand-written — so it had drifted into 19 of 64 rows naming tools the plugin never declares (`error_lens_status` for the real `error_lens_history`, `test_generate` for `generate_unit_tests`, and 17 more, each of which fails at the call site), three plugins claiming to mutate files while writing none, and `gitignore-guard` missing from the matrix entirely. All 65 rows now match the source, and a new `pnpm check:feature-matrix` gate in CI verifies every row's directory and tool ids against `packages/plugins/src` so the matrix cannot drift silently again.

- **A Telegram poller restarted after `stop()` no longer runs as a zombie.** `stop()` aborts the injected `AbortController` to cancel the in-flight long poll, but the controller was readonly and `start()` reused it — so every `getUpdates` after a restart carried an already-aborted signal, rejected silently, and delivered no updates until the process itself restarted, while the loop kept spinning with `active === true`. `start()` now swaps in a fresh controller when the previous signal was aborted. (`0c34c8515`)
- **OpenAI Codex no longer loses usage telemetry on terminal-only streams.** `parseOpenAIResponsesStream` dropped usage from any `response.completed`/`incomplete` envelope that arrived without the start-producing events, because the terminal `if (started)` guard never fired for a backend that goes straight to a terminal envelope. A usage-bearing terminal now synthesizes the paired `message_start` so the usage-bearing `message_stop` is delivered; usage-less terminals stay silent. (`695d63a27`)
- **The TUI model, mode, auth, autonomy, theme, and skills pickers respond to keys again.** The statusline rewrite in `54a0aadfe` deleted stage 1 of the `usePickerKeys` dispatch table — the `tryAuthModelPickerKeys` call and its import — leaving the 353-line handler compiled but unreferenced, so every one of those pickers silently ignored input. The stage is restored verbatim. (`559090ad7`)
- **Fourteen themes no longer render Catppuccin Mocha's body text on their own palettes.** `tokyo-night`, `nord`, `cyberpunk`, `dracula`, `gruvbox-dark`, `solarized-dark`, `one-dark`, `monokai`, `rose-pine`, `kanagawa`, `ayu-dark`, `everforest`, `night-owl`, and `synthwave` spread `...baseTheme` without overriding `textPrimary`, `textSecondary`, or `textMuted`, so each displayed Mocha's lavender foreground and comment gray on its own base — a cool blue-gray body on warm Gruvbox, and so on. All three now carry each palette's real text tones, and every colour key is written explicitly per preset so the inheritance cannot silently recur. (`a08d78c63`)
- **Faint theme tokens were lifted to readable contrast.** Ten presets rendered code comments below 3:1 against their own surface; `borderSubtle` was byte-identical to `surfaceRaised` in ten presets, so card dividers and tree prefixes vanished on a raised panel; `synthwave` and `blood-moon` panel borders sat at 1.12:1 and 1.24:1 against their base; and five presets had a `surfaceRaised` so close to `surface` that raised panels had no visible elevation. (`a08d78c63`)
- **Transcript roles and status colors stopped sharing a channel.** `assistant == tool == accent` in five presets made tool output indistinguishable from prose, and `blood-moon` painted the prompt, the assistant label, and errors in one red. The three role colours are now distinct per preset, and no preset uses its failure colour as its prompt colour. (`a08d78c63`)
- **Syntax highlighting matches the palettes it claims to port.** Monokai, Dracula, Synthwave, Ayu Dark, and GitHub Dark render strings in their upstream colours (yellow/orange/tan, not theme-green) via explicit `syntax` overrides, joining the existing `dark-plus` override. (`a08d78c63`)

### Changed

- **Three more superseded duplicates were removed from the CLI and core.** `wiring/cli-heap-watchdog.ts` duplicated `wiring/heap-watchdog-setup.ts`, which is the one `cli-main.ts` actually calls — the CLI heap watchdog was never unprotected, it just had two implementations and tested both side by side in the same `it.each`. `session-writer-flush.ts`'s `flushBufferSync` was the naive exit flush that `SessionWriteBuffer.flushSync` superseded (its sibling `isClosedHandleError` stays; it has five real callers). `DefaultProviderRunner` documented itself as "bound to `TOKENS.ProviderRunner` by the CLI at boot" and never was: the agent loop treats an unbound token as "no DI runner", and the single place that installs a default — the replay wiring — reimplements the same one-line body inline. The remaining test coverage was rewritten against the live implementations rather than dropped, and `architecture/test-only-exports.json` had its twelve now-resolved entries pruned.

- **Three superseded TUI components and a block of dead lazy imports were removed.** `StatuslineDetailPanel` (302 lines) documented its own entry point as "the F12 picker's detail option" — an option that was never built; the `/statusline` picker now reports measured per-line fill instead. `LiveActivityStrip` was replaced by the async rail's per-subagent `fleet_agents` chips, and `MemoryContextWidget` by the context panel plus the statusline memory chip. Each was reachable only from its own tests, which is coverage proving the code works rather than that anything calls it. Separately, `App.tsx` carried 21 unreferenced `const _X = lazy(...)` declarations left over after the per-view lazy imports moved into `view-registry.ts`; the three overlay-panel handles that App.tsx does render (`CronJobsPanel`, `ProcessMonitor`, `QueuePanel`) stay. Three comments that named the removed components were corrected.

- **`computeRailSpans` was removed from the statusline rail module.** The statusline v3 rewrite moved the status bar's click-map onto `layoutRail` directly, leaving `computeRailSpans` as an unreachable four-field projection kept alive only by its own tests — while two comments still described it as the thing production used. The tests now apply that projection locally, and the comments name `layoutRail`. Reading `computeRailSpans` from the hot render path would have cost a second layout pass per rail, so the shim was dropped rather than re-wired.

- **TUI theme palettes moved into per-family modules.** Palette data now lives in `packages/tui/src/theme-presets/<family>.ts` (21 family modules plus `base.ts` and `options.ts`) and is composed by a thin `theme-presets.ts` index. The architecture hotspot guardrail caps that file at 1424 lines and the single inline `themePresets` Record could not absorb more presets. The public `./theme-presets.js` path and the `theme.ts` facade are unchanged; adding a theme is now core id → family module → picker row → CLI `THEME_META`, all still compile-enforced. A spread-composition guard in the index now rejects duplicate preset ids across modules — a mistake the old single-object literal caught at compile time and spreading cannot. (`a08d78c63`)
- **The theme preset suite enforces the palette contract it previously lacked.** Per-preset assertions now cover AA body text on both surfaces, the `textPrimary > textSecondary > textMuted` emphasis hierarchy, `borderSubtle < borderDefault < borderActive` ordering, distinct `user`/`assistant`/`tool` role colours, and that no non-Catppuccin preset carries a Catppuccin text token (513 → 845 tests). `docs/tui-themes.md` was regenerated from the live palette and documents the new floors. (`a08d78c63`)

## [0.319.2] — 2026-09-03

### Security

- **Provider configuration no longer accepts link-local or cloud-metadata endpoints.**
  The endpoint validator resolves hostnames and rejects `0.0.0.0/8`,
  `169.254.0.0/16`, IPv6 link-local/unspecified forms, and embedded IPv4
  metadata addresses. Updating an endpoint also retains an explicit empty
  credential-variable list when appropriate, so a catalog default cannot
  silently reattach an old key to a new destination. (`2b069a7bd`)
- **YOLO approval detects credential names throughout nested tool input.**
  The bounded scan recognizes environment-variable arrays, strings, and
  MCP-style maps under common aliases, and sends calls that name a well-known
  credential back for human approval. (`2b069a7bd`)
- **Patch permissions expose and enforce actual diff destinations.** The tool
  reports stripped target paths to the permission layer, understands Git
  rename/copy headers, and fails closed when a non-empty patch has no parsable
  target. (`2b069a7bd`)

### Fixed

- **Google explicit-cache setup avoids repeated rejected requests.** Failed or
  incomplete cache-creation responses are remembered briefly, so subsequent
  turns use the normal request path instead of retrying the same cache setup.
  (`2b069a7bd`)

### Changed

- **All public package and website version metadata now align to `0.319.2`.**
  (`2b069a7bd`)

## [0.317.1] — 2026-08-31

### Fixed

- **Session Catalog transaction failures preserve their primary SQLite error.** If SQLite has already closed a failed transaction, a best-effort rollback no longer replaces the underlying disk or database error with `cannot rollback - no transaction is active`.
- **Plugin declaration builds accept the existing alternate tool-input field names without invalid TypeScript narrowing.**

## [0.317.0] — 2026-08-30

### Added

- **MCP-alias tool calls now render diffs through the canonical edit/write pipeline.** Aliased MCP tool entries reuse the standard edit/write canonicalization so patch previews stay consistent with first-class tools, and pathless patch entries fall back to a generic `Update(changes)` label. (`44c3750f8`, `b316c2140`)
- **TUI tool output rendering was expanded and pinned by tests.** The tool-output surface covers more tool families, including Windows-path handling for grep output. (`7d621afbf`, `dca97cac2`)

### Fixed

- **The mailbox SSE stream can no longer stall or leak on a wedged credential check.** Mid-stream credential revalidation is raced against a 10-second timeout and the serialized delivery queue is capped at 256 pending operations; either limit closes the stream instead of letting queued event payloads accumulate while keepalives go silent forever. (`f7e306a73`)
- **The session-note hub no longer retains torn-down agents' event buses.** Contributing inboxes are reference-counted per session and the cached first-wins bus is released when the last inbox unregisters, so the process-wide singleton cannot pin a dead agent's listeners. (`f7e306a73`)
- **Release scripts split extract targets on the first colon.** (`54a969b76`)

### Changed

- **Release evidence was refreshed for 0.317.0.** Architecture report pairs, hotspot ratchets, and core-API snapshots now match the committed workspace shape. (`8ccd26450`, `a92f76477`, `f9ee6d393`, `7d8303826`)

## [0.316.3] — 2026-08-30

### Fixed

- **Patch release metadata now targets a fresh npm package graph.** The root, 34 package manifests, both apps, website package files, README highlights, `META.version`, JSON-LD metadata, and both changelog surfaces now describe `0.316.3`.

## [0.316.2] — 2026-08-30

### Fixed

- **Patch release metadata now targets a fresh npm package graph.** The root, 34 package manifests, both apps, website package files, README highlights, `META.version`, JSON-LD metadata, and both changelog surfaces now describe `0.316.2`.
- **The update path is prepared for republishing after registry/cache resolution failures.** `wrongstack update` could fail while installing the `0.316.1` CLI dependency set if npm resolved the CLI before every matching `@wrongstack/*` package version was available.

## [0.316.1] — 2026-08-30

### Added

- **Model cost tiers provide deterministic routing by expense level.** The new `modelTiers` config binds a fallback profile, spend budget, and runtime settings under named levels such as `budget`, `standard`, and `premium`; `/tier`, the TUI resource menu, and the WebUI Settings panel all edit the same table, while Kanban dispatch and subagent spawning resolve explicit model, fallback profile, tier, and session-leader choices in order. (`cdb5ec0ff`)
- **Leaders can propose or apply guarded tier switches.** Leader self-switching supports `off`, `propose`, and `auto` modes with dwell windows, max-tier ceilings, context-fit checks, and break-even savings guards so a cheaper model switch must pay for its prompt-cache warmup and cannot strand the current context. (`cdb5ec0ff`)
- **Session diagnostics expose scrubbed recovery state across CLI and browser surfaces.** `sessions doctor`, WebUI resume handlers, SimpleUI session views, TUI resume pickers, and shared secret scrubbing now surface session metadata without leaking raw secrets. (`f68855e76`)

### Changed

- **Internal barrel exports were narrowed across the workspace.** Core, WebUI, CLI, TUI, WebUI server, Tools, SAGE, Governance, ACP, SDD, primitives, WebUI protocol, WrongTrace, plug-lsp, and bench packages de-export internal-only symbols and refresh architecture evidence so public API snapshots track the smaller supported surface. (`3068168e5`, `878b698ad`, `90a85c22b`, `047f49ffe`, `dacbdf712`, `c59707eec`, `38633ee57`, `71690d6b8`, `4b686a447`, `bb5edb7c6`, `a60b8ab97`, `fe1d5e609`, `65d28f313`, `047952eea`, `97721ea02`, `29ab5a3e7`, `d14ef35ba`, `3cb23eebf`)
- **TUI drag selection now copies complete chat-history content blocks.** Selection geometry was simplified around content-block boundaries, keeping wrapped-line copy behavior intentional and covered by focused drag-selection tests. (`a91261601`)
- **Release evidence and CI ratchets were refreshed for 0.316.1.** The version bump, typecheck baselines, architecture reports, and stale-exception cleanup timeout now match the current workspace shape. (`f65bd058c`, `605c9fa6a`, `548f6b4ef`, `cf8205d9c`)

### Fixed

- **`/doctor` no longer reports WrongStack's own settings as unknown keys.** The doctor's `KNOWN_TOP_LEVEL_KEYS` whitelist had drifted behind `Config`, so fields actively written by `/theme`, `/fallback gate`, prompt variants, model tiers, Chronicle, and cloud sync could be flagged for deletion. `ConfigKeyCoverage` now fails the build in both directions, and the phantom top-level `agents` allowance is gone. (`f68855e76`)
- **The in-project config drift guard now checks every `Config` field.** `KNOWN_CONFIG_TOP_LEVEL_KEYS` is compile-checked against `keyof Config`; `themePreset`, `chronicle`, `fallbackGateSeconds`, and `modelTiers` are explicitly allowed, while repo-committed `systemPrompt` is explicitly denied because the `lite` prompt variant omits the tool-output trust boundary. (`f68855e76`)
- **Autonomous goal startup no longer leaks work after stop or timeout.** `executeTask` now receives an `AbortSignal`, WebUI goal handling propagates cancellation, and `PhaseOrchestrator.start()` avoids installing a monitor interval after a mid-start stop. (`9c431fe50`, `6e8a90409`)
- **Concurrent registry and SDD cleanup paths are more resilient on Windows CI.** Persistent process-registry writes use unique temporary filenames, and SDD board projector cleanup tolerates in-flight temp-file deletion. (`01e0286c0`, `f12bb9d52`)
- **WebUI file-handler contracts cover tree ordering and payload shape.** Focused tests now pin file-tree sorting and response shape expectations around the server file handlers. (`2210d416b`)
- **All public release surfaces align to `0.316.1`.** The root, 34 package manifests, both apps, website package files, README highlights, `META.version`, JSON-LD metadata, and both changelog surfaces now describe the same release.

## [0.316.0] — 2026-08-28

Consolidates the intermediate `0.314.0` version bump into one documented
release.

### Added

- **Provider waiting-room events now have a durable audit trail.** Model block/open events are written to JSONL, exposed through the provider-status command path, and broadcast with real-time error context so operators can see why a route is blocked or reopened. (`23de1b801`, `23fd22342`, `99a5fdbb9`)
- **Stats-driven tool auto-thinning (`tools.autoThin`).** Off by default. Opt in with `/settings autothin on` (or directly in your profile config). The pipeline observes every tool invocation via the EventBus, folds the counts into a per-tool, per-day Chronicle rollup (`tool_daily`), and — only on an explicit `/tool autothin apply` or with `applyOnBoot: true` — disables the tools that match `minInvocations` and `idleDays`. Decisions are tagged `reason: 'auto-thinned'` in `ToolsConfig.disabledToolMeta` so they survive restarts; `/tool autothin undo` re-enables only the auto-thinned subset (operator-authored disables are preserved). The in-process event-bridge Map is the fallback when Chronicle is unavailable. New: `ToolsConfig.autoThin`, `ToolsConfig.disabledToolMeta`, `AutoThinConfig`, `DisabledToolMeta`, `ToolRegistry.thinUnderused()`, `ToolRegistry.enableAutoThinned()`, `ToolRegistry.applyDisabledMeta()`, `ToolUsageSource` (hybrid Chronicle/in-process resolver), `/tool autothin {status|candidates|apply|undo|config}`, `/settings autothin on|off`, `/settings autothin-idle <days>`, `/settings autothin-min <count>`, `/settings autothin-boot on|off`. See `docs/auto-thinning.md`. (`33285dde2`)
- **WebUI session startup can recover itself.** Browser sessions now auto-resume and retry after `session_not_ready`, with lane-guard warnings emitted once instead of repeatedly interrupting the operator. (`14e70bb09`)

### Changed

- **Provider cooldowns separate quota exhaustion from ordinary temporary blocks.** Quota failures escalate deliberately, ordinary blocks expire sooner, and the waiting room stops over-quarantining routes that should be retried. (`4d1579ba1`, `37767a0ce`)
- **WebUI orchestration state is scoped per active session.** Todos, tasks, plan state, tab-slot recycling, orchestration stores, and session fixtures now preserve ownership across multi-tab workflows. (`f3d5a9c90`, `a3b1328d4`, `25ef39037`, `6fd692bbf`, `c8ff4aa83`, `6964de260`, `9f4ff2e1e`, `9adeac00e`)
- **ActivityBar navigation is denser and session-oriented.** Worktrees moved under Changes, Office Map moved under Roster, and retired officemap literals were removed from tests and architecture evidence. (`04f4d6494`, `42e5dde5d`)
- **TUI statusline chips are grouped into four semantic rails.** The workspace reorder is covered by refreshed fixtures so field positions remain intentional. (`426738354`, `30e686cd6`)
- **All public release surfaces align to `0.316.0`.** The root, 34 package manifests, both apps, website package files, README highlights, `META.version`, JSON-LD metadata, and both changelog surfaces now describe the same release.

### Fixed

- **Pruned agent registry rows rebuild from HTTP heartbeats.** Heartbeats can restore missing rows with registration guards instead of leaving provider status stale. (`7ea907627`, `22371a7b1`)
- **Mailbox serve startup output keeps stdout and stderr separated.** `TerminalRenderer.writeStderr()` routes banners correctly and tests cover the stream split. (`7b156dd67`, `2c2697cde`, `3c79dae34`)
- **Mailbox MCP credentials require an explicit project id.** Credential issuance now fails closed when the project boundary is missing. (`9d421d46a`)

## [0.313.1] — 2026-08-25

### Added

- **The TUI now ships with 50 compile-checked theme presets.** Fourteen new palettes — Matrix Green, Amber CRT, Cyber Noir, Cobalt Monochrome, Blood Moon, Cobalt2, Shades of Purple, Flexoki Dark, LaserWave, Andromeda, GitHub Dark Dimmed, Hyper Snazzy, Tokyo Night Moon, and Gruvbox Dark Hard — are available through the same persisted `/theme` picker and boot-time adapter as the existing themes. (`a0cf228d1`)
- **`/lite`, `/full`, and `/sidebar` provide persistent TUI layout control.** `/lite` switches to a minimum statusline and full-width history, `/full` restores the detailed rail and sidebar, and `/sidebar` can toggle, show, hide, or report the right rail independently. Changes apply immediately and persist through the normal settings path. (`a0cf228d1`)
- **Model switches are synchronized across browser surfaces.** The server protocol now broadcasts `provider.model_switched`; WebUI updates its active provider/model state and conversation, while SimpleUI exposes the switch in its activity state. (`a0cf228d1`)

### Changed

- **Provider retries now give transient failures a realistic recovery window.** The fallback schedule moves from 1s → 2s → 4s to 4s → 8s → 16s with bounded jitter, while an explicit provider `Retry-After` remains authoritative. (`a0cf228d1`)
- **Core and Tools builds share cross-subpath runtime identity.** esbuild splitting keeps error classes and process-wide registries from being duplicated into every published subpath bundle, so built installs preserve `ProviderError` classification, fallback decisions, and singleton ownership just like source execution. Duck-typed error guards remain as a defensive compatibility boundary. (`a0cf228d1`)
- **All public release surfaces align to `0.313.1`.** The root, 34 package manifests, both apps, website package files, README highlights, `META.version`, JSON-LD metadata, and both changelog surfaces now describe the same release.

### Fixed

- **The provider waiting room is enforced at the wire boundary.** Every leader and subagent call now skips quarantined provider/model pairs before opening a socket, records terminal failures and successes exactly once, preserves provider error metadata across bundle boundaries, and rotates fallback chains for network-shaped failures instead of repeatedly selecting a known-bad route. (`a0cf228d1`)
- **WrongProxy connection failures fail open without racing the retry.** A refused proxy connection disables the live proxy route, waits for the bounded provider rebuild chain to settle, and then retries through the direct provider endpoint without requiring a restart. (`a0cf228d1`)
- **Identical user input is deduplicated only as a short accidental burst.** The agent suppresses byte-identical submissions for 1.5 seconds to catch terminal re-entry and client resubmit loops, but deliberate repeats after the window — and retries after failed, aborted, or thrown runs — execute normally. (`d32220358`, `7c2e966c0`)

## [0.313.0] — 2026-08-25

Consolidates the intermediate `0.311.0` and `0.312.0` version bumps into one
documented release.

### Added

- **WrongProxy and WrongTrace now form one optional local integration across CLI, TUI, WebUI, and subagents.** Provider base URLs can be rerouted through the external daemon while `@wrongstack/wrongtrace` supplies a public, zero-hard-dependency adapter with JSON-RPC 2.0 IPC, MCP, and HTTP fallbacks. The daemon is discovered at `http://localhost:3444` by default, and every path remains fail-open when it is absent. (`bdac3d320`, `e5566e462`, `b21b3ed87`)
- **WrongTrace guardrails cover every host that can execute mutating tools.** CLI leaders, fleet workers, standalone WebUI sessions, and runtime light subagents share reference-counted file-lock hooks, typed decision telemetry, persisted gate counters, a bounded atlas/friction prompt digest, and completion telemetry without introducing a startup or availability dependency. (`fb9578afc`, `afe2257d6`, `ef6261e27`, `c2c6f8b11`, `8f52191f2`)
- **The TUI can select and copy transcript text by dragging in its default managed-mouse mode.** Release commits the selection to the clipboard, the rail shows the selected band, wrapped card rows recover their source text correctly, gutters are clamped, and scrolling cancels stale selections. A new `static` animation style also provides a motionless working indicator. (`363269bb1`, `0e8afde27`, `18fdccb97`, `52ed22da7`, `2e02feab2`, `9c0b617d2`)
- **Provider health is visible in WebUI Connections.** The panel consumes the live provider-health WebSocket state instead of maintaining a parallel snapshot path. (`131c016ac`, `7b99e42b4`)

### Changed

- **WrongProxy configuration applies to the live provider immediately.** Switching providers or changing proxy settings rebuilds routing from the previous effective baseline, so enabling, disabling, or editing the URL does not require a restart and does not stack rewrites. (`d80f81b17`, `fb0b6a034`, `4744f6094`, `fcfd4ea80`)
- **All release surfaces are aligned to `0.313.0`.** The root, 34 package manifests, both apps, website package files, README highlights, `META.version`, JSON-LD `softwareVersion`/`dateModified`, and both changelog surfaces now describe the same release.

### Security

- **`git_autocommit` is fenced to caller-owned paths.** Scoped commits use explicit pathspecs, preserve foreign staged files, reject concurrent drift, and no longer stage the whole shared tree when the index is empty unless `autoStage` is deliberately enabled. (`7b90b0f48`, `4d1f94d61`)

### Fixed

- **PowerShell tool transport uses the native encoded-command contract.** Wrapped scripts are sent as UTF-16LE Base64 through `-EncodedCommand`, avoiding BOM, stdin, and quoting failures seen with `-Command -`. (`37185db1`, `9af478a29`)
- **Transient webhook outages recover automatically.** The circuit breaker enters a timed half-open state after its cooldown instead of suppressing every future delivery until a manual reset. (`d9038d2a8`)
- **Persisted TUI queues survive startup hydration.** The mount-time empty state can no longer clear `queue.json`, and messages added while hydration is pending are flushed after the stored queue is restored. (`1ca2990be`, `2c410551e`)
- **Desktop and session state preserve the latest run.** Final-only assistant text is deduplicated per run rather than against older conversation history, final window geometry is saved before shutdown, mailbox badges honor session affinity, and `/context` no longer counts tool-result frames as user turns. (`2802bd55f`, `8dec7ac7d`, `4252d7bea`, `ec6a11637`)
- **Hard billing-limit responses rotate through fallback correctly.** Provider `403`/`429` responses that explicitly report exhausted quota are classified as `quota_exhausted` instead of generic authentication or rate-limit failures. (`de1f7e062`)

### Documentation

- **WrongTrace integration is documented end to end.** New [`docs/wrongtrace.md`](docs/wrongtrace.md) covers the optional external daemon, the IPC → MCP → HTTP routing matrix, the deliberate `lockFile` HTTP-only exception, the full REST surface, agent helpers, executor hooks, test-suite map, troubleshooting, and file map. The README, docs index, package table, website feature story, and sitemap all link to the same integration contract. (`fb0b6a034`, `07b89779a`, `f66e25866`)

## [0.310.1] — 2026-08-23

### Fixed

- **Anthropic usage accumulation keeps cache telemetry across `message_start` → `message_delta`.** `packages/providers/src/presets/anthropic.ts` previously rebuilt `state.usage` from scratch on `message_start` (resetting cache fields to a freshly-derived aggregate), then replaced it again on `message_delta` with only `output_tokens`, silently zeroing cache read/write figures that had already arrived. Worse, the TTL-split derivation (`cacheWrite5m + cacheWrite1h`) ran unconditionally on every event, so a partial-TTL gateway that reported the 5m bucket on `message_start` and the 1h bucket on `message_delta` had the later event overwrite the prior. A new `mergeAnthropicUsage()` helper unifies both paths: present fields overwrite, absent fields keep the previously-seen value, and a new `cacheWriteFromAggregate` provenance flag (set once any event supplies the explicit `cache_creation_input_tokens` aggregate) prevents the TTL-split sum from clobbering an authoritative aggregate when only a partial split is reported later. Absent buckets stay absent on the canonical `Usage` — the split-presence signal downstream consumers rely on is preserved instead of being fabric­ated to zero. Backed by a new 195-line `presets-anthropic-openai-google.test.ts` covering message_start, message_delta, partial-TTL, mixed-shape, and authoritative-aggregate-pinning scenarios.
- **TUI sidebar scroll clamp accounts for the new cache card.** `packages/tui/src/reducers/workspace-panels.ts` raised `computeMaxSidebarScroll`'s prompt-cache reservation by 11 rows so a sidebar with the full cache card (header + hit line + meter + provider-hit + read + write + 5m/1h TTL split + saved USD + coverage + margin) plus the system vitals card still scrolls to its last item instead of clipping the bottom row. `sidebar-scroll-keys.test.ts` and `sidebar-worklist-wrap.test.tsx` were updated to pin the new scroll maxima (110 → 121, 87 → 98, 95 → 106, 1 → 12).
- **Anthropic-compatible gateway usage on `message_delta` is now merged, not replaced.** Gateways that send the full `usage` object on the final event (not just `output_tokens`) used to lose everything but `output_tokens` because the handler wrote `state.usage = { ...state.usage, output: u.output_tokens }` — early cache telemetry was wiped. The merge now also reads `input_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`, and the `ephemeral_5m_input_tokens` / `ephemeral_1h_input_tokens` split when a non-canonical gateway reports them on the final event.

### Added

- **TUI prompt-cache card surfaces the 5m/1h TTL split and a saved-USD row.** `packages/tui/src/components/sidebar-content.tsx` now renders `write 5m` and `write 1h` rows under the cache card when both TTL buckets are present, plus a green `saved ~$N.NN` row whenever priced cache reads have actually saved money (zero rows when they haven't — no zero-fabrication). The primary cache chip in `packages/tui/src/components/status-bar-rails.tsx` also grew compact `r<read> w<write>` figures after the hit-ratio and a `~$saved` tail when `cache.savedUsd > 0`, with the `r`/`w` prefixes chosen to distinguish cache tokens from the ↑/↓ request tokens of the tokens chip. `StatusBarRailBuildParams.cache` gained `readTokens`, `writeTokens`, `savedUsd`, and the optional `cacheWrite5m` / `cacheWrite1h` TTL split.

### Changed

- **All release surfaces are aligned to `0.310.1`.** The root and 33 workspace manifests, both apps, the website `package.json` + `package-lock.json`, and `website/src/lib/utils.ts` `META.version` and JSON-LD `softwareVersion` now match the published manifests.

## [0.310.0] — 2026-08-23

### Changed

- **WebUI context-breakdown token figures now match the CLI/TUI estimator.** `webui-server/src/server/token-estimator.ts` delegates to `@wrongstack/core/utils`' calibrated basis (3.5 chars/token + EWM calibration) instead of a private 4-chars/token heuristic, so the number shown in the browser's context debug view is the same number compaction and the context bar decide on. User-visible shift: mixed-content conversations read ~14% higher than before (4/3.5 ≈ 1.143), and empty blocks now floor at 1 token — both intentional conservatism. The canonical ReDoS regex guard also moved to a new dependency-leaf `@wrongstack/primitives` package, unifying three drifted copies (core/tools/kanban) that existed only because kanban sits below both in the workspace DAG. (`07577d9f8`)
- **All release surfaces are aligned to `0.310.0`.** The root and workspace manifests, both apps, the README highlights, and the website metadata, JSON-LD, and release changelog now match the published manifests. The interim `0.309.1` and `0.309.2` bumps are folded into this documented release.

## [0.309.0] — 2026-08-20

### Added

- **Third-party plugins now have a supported SDK and end-to-end lifecycle.** The new `@wrongstack/plugin-sdk` package publishes the bounded runtime, safe JSON handling, credential-pattern checks, ReDoS guards, local binary controls, LLM helpers, and sandbox primitives previously internal to the official plugin bundle. Trust-aware discovery, installation, validation, loading, and external-plugin wiring make those extensions usable without bypassing WrongStack's existing plugin boundary. (`276cceca5`)
- **Explore Companion performs read-only background investigation for the leader.** State-triggered probes can inspect unread files, recover from zero-hit searches, follow todo changes, and return findings through the mailbox without blocking the main agent or consuming its spawn budget. (`968f825e2`)
- **Reasoning effort is controllable from both CLI and WebUI.** The new `/effort` command and model-aware settings selector share the core `ReasoningEffort` vocabulary, persist the chosen level, and expose only the options supported by the active model. (`336377631`, `4930f962b`, `4f4e137a9`)
- **Director workflows can run deterministic mutation testing.** `mutation_test` creates bounded mutation plans and assigns them to the dedicated Chaos Monkey role, with test execution, restoration, and reporting covered by unit and integration tests. (`691642c0d`)

### Changed

- **Background subagents receive a graceful-finish lifecycle.** Cleanup now asks eligible workers to finish and waits within a bounded window so Chimera and coordination results are not discarded at the session boundary. (`2ac39c555`, `19cf48a04`, `07e6de24e`)
- **Effort and thinking levels propagate consistently across provider families.** OpenAI, Google, Anthropic, compatible endpoints, and policy adapters use exhaustive mappings and preserve documented as well as explicitly unknown capability states instead of silently dropping effort. (`9ee04dd27`, `40a1a474b`, `1448c279b`)
- **All current public release surfaces are aligned to `0.309.0`.** The root, 31 packages, 2 apps, README highlights, website metadata, JSON-LD, and both changelog surfaces now report the same release line.

### Fixed

- **Mailbox and fleet status traffic is lower-noise and safer to render.** Send payloads are projected to prose, status mail is gated accordingly, and duplicate fleet pulses are coalesced before publication. (`1f80752ab`)
- **Kanban goal metrics respect direction.** Verification now distinguishes higher-is-better from lower-is-better targets, and the direction is preserved through task types, tool schemas, prompts, and WebUI dispatch. (`d66f424d3`, `772900287`)
- **Stopping a goal cancels its in-flight task.** The task executor now receives the goal's abort signal and returns an interrupted node to `pending` rather than letting work continue after stop or timeout. (`9c431fe50`, `a618cb805`)

## [0.308.6] — 2026-08-18

### Changed

- **All 24 bundled skills now follow the v2 structure.** Each skill in `packages/core/skills/` carries an explicit `## Out of scope` section (in-lane guardrail) and a `## Before returning` checklist (in-lane enforcement). The two sections answer "what is this skill NOT for" and "did the model stay in scope," addressing the failure mode where models drift past a skill's stated rules. Versions bumped accordingly: `1.0.0` → `1.1.0`, `1.1.0` → `1.2.0`, `1.2.0` → `1.3.0`, `2.0.0` → `2.1.0`. The four unversioned skills (`design-system`, `multi-agent`, `wrongstack-kanban`, `wrongstack-mailbox-mcp`) now carry a `version` field, and `docs/SKILL-TEMPLATE.md` codifies the standard structure for future skill authoring.
- **All release surfaces are aligned to `0.308.6`.** The root and workspace manifests, both apps, the README highlights, and the website metadata, JSON-LD, and release changelog now match the published manifests.

## [0.308.0] — 2026-08-15

### Added

- **Vector Memory adds local semantic recall alongside SAGE.** A dedicated `@wrongstack/vector-memory` package provides local ONNX embeddings, SQLite-backed storage, lifecycle wiring, runtime tools, and WebUI/SimpleUI panels without replacing the existing lexical memory path.
- **Prompt journal evidence is now inspectable and recoverable.** Runtime prompt captures can be exported through the WebUI, while bounded persistence and recovery keep useful prompt history available across session failures.

### Changed

- **Vibe Protocol orchestration and codebase proof are wired through the runtime.** The SDD, CLI, tool registry, and instruction surfaces now share the implementation path, with checked-in proof artifacts and targeted tests covering the integration.
- **All root, package, app, and website release surfaces are aligned to `0.308.0`.** The website metadata, JSON-LD, README highlights, and release changelog now match the published workspace manifests.

### Security

- **Plugin execution boundaries received another hardening pass.** Runtime sandboxing, ReDoS guards, path targeting, prompt-firewall handling, and security-sensitive plugin tests now cover more hostile inputs and failure paths.
- **The install-script allowlist explicitly documents `sharp`.** It is reviewed as the optional `@huggingface/transformers` image backend used by Vector Memory and remains covered by the lockfile freshness guard.

## [0.307.0] — 2026-08-15

### Added

- **The WebUI file manager is now a complete project workspace.** Files and folders can be created, deleted, renamed, and moved through the shared protocol; the tree refreshes from a live project watcher, supports bounded fuzzy search and size sorting, and shows Git decorations. Open tabs survive refresh as path-only stubs, reads reject binary or oversized files, and errors stay inline without destroying the surrounding tree. Monaco remains off the initial bundle until an editor is opened, while SimpleUI gains syntax highlighting, Tab indentation, and keyboard save. (`bb257a2f1`, `d6170dfe0`, `793480c17`)
- **Fallback routing can be diagnosed before an outage.** `/fallback doctor` reports effective depth, provider diversity, credential gaps, and unhealthy chains; `/fallback test [errorKind]` simulates the exact rotation order; and `/fallback gate` makes the hand-off countdown configurable or immediate. (`46179cf05`)
- **The SDD flow supports deliberate revision instead of one-way progression.** Spec, implementation, and task-review phases can be rewound safely, requirement changes invalidate stale downstream artifacts, the WebUI exposes interview progress and quick replies, and the generated task graph remains tied to the active SDD/Kanban lifecycle. (`b7547ea6a`)
- **TechStack analysis now reports policy risk as well as versions.** Dependency enrichment classifies license obligations, detects cross-workspace version misalignment, persists bounded finding caches, and produces SPDX 2.3 package records with the required declaration and supplier fields. (`b7547ea6a`, `067edefa2`)
- **Seven code-intelligence operations are first-class runtime capabilities.** Clarification, repository skeletons and maps, AST replacement, impact analysis, targeted tests, and AST security scans are now present in the capability manifest and system instructions with their intended usage patterns. (`66eee39ac`)

### Changed

- **Goal and delegate orchestration now fails closed and reports real lifecycle state.** Goal phases default to `stopOnFailure`, empty task plans are rejected, delegate-started telemetry is emitted only after a successful spawn, the launch preface no longer overwrites `TaskSpec.description`, and context-overflow recovery can defer the primary probe instead of spending work on a request that cannot fit. (`9e44e5f55`, `dd4a863ca`)
- **Idle live surfaces do substantially less repeated work.** Session/HQ snapshots, worktree, collaboration, and goal broadcasts use change fingerprints; SDD polling checks a cheap updated-at index before loading a board; and a bounded keep-alive still prevents healthy sessions from aging out of HQ. (`b1f850c01`)
- **Prompt and environment caches follow every input that changes rendered instructions.** Project overlay fingerprints, host/subagent audience, model context size, date rollover, mode, project root, and the instruction-directory override now invalidate the relevant cache instead of serving stale prompt layers. Capture windows are LRU-bounded for long-lived daemons. (`93b8fcec2`, `d57b74069`, `ba7719d14`, `360cedad1`, `861581f82`, `3e730afca`)

### Security

- **External Telegram text is fenced as untrusted evidence.** The mailbox bridge scrubs credentials, neutralizes embedded delimiters, and wraps inbound bodies so remote text cannot masquerade as agent instructions. (`f6a93201c`)
- **YOLO shell approval no longer bypasses the protected state-root boundary.** Redirection, `tee`, `cp`, and `mv` writes targeting trust, auth, local config, or key files are classified as destructive even when issued through a shell. (`7da73ef78`)
- **WebUI file launches validate the canonical target.** The project root and requested path are resolved before containment and metacharacter checks, including symlink targets, and the watcher is non-persistent so it cannot keep an otherwise idle server alive. (`a7fda02c2`, `4dfa2b90c`)
- **`wstack mcp serve --tools` can no longer silently widen exposure.** Both space-separated and equals forms preserve the requested whitelist, while a missing list fails with usage guidance instead of falling back to the default tool set. (`d3949984d`)

### Fixed

- **Session and provider recovery preserve usable state across failures.** Fallback diagnostics share the runtime chain semantics, session truncation and replay retain lifecycle markers, resumed writers finalize in the correct order, and review evidence accepts recoverable JSON fences without promoting disk-failed findings. (`46179cf05`, `85977b7e3`)
- **Mailbox unread counts respect session affinity.** Messages stamped for another session no longer inflate a leader's unread total when the same message would be rejected on read. (`8ff99d881`)
- **Failed WebUI sends mark the initiating bubble.** The request id now travels through `run.result`, so an error updates the stable user message rather than leaving it looking successfully submitted. (`dc16d5813`)
- **Chronicle migration metrics are idempotent and failure-safe.** Legacy JSONL partitions fold only at the recorded import boundary, pre-import aggregates rebuild once when needed, malformed events roll back within savepoints, quarantined families remain inspectable, and journal handles close on every refresh path. (`cd8f326db`, `c09d39e74`, `02c51cad8`)

## [0.306.4] — 2026-08-13

Aligned the release surfaces — root and per-package manifests, both apps, the website
`META.version` and JSON-LD `softwareVersion`/`dateModified`, the website changelog
entry, and the README — to a single version line. The substantive 0.306.3 work is
re-published unchanged under this version.

### Added

- **A card that cannot pass verification now parks instead of wedging the board.** The completion gate could refuse forever: `finalizeTaskCompletion` put a refused card back in `review` and the managed `transitionTask` threw, and neither counted anything — so the same card could be re-verified indefinitely, and on a managed board nothing downstream of it could start. Refusals are now counted on the card, and at the second one (`completionGate.maxVerificationAttempts`, default 2) it is parked with the refusal's own words attached. Only refusals the next call cannot fix spend the budget: a missing `transitionAction` or an exceeded WIP limit still just tells you what to pass. A waiting card is told its blocker is parked and will not clear itself, rather than reporting the same "not completed yet" as a dependency that is merely still running.
- **Agents now walk a cost ladder before writing new code.** Delete instead, does it need to exist, does the repo already do it, does the language, platform, or an installed dependency do it, is it one line — and only then the minimum that works. It carries an explicit limit: the ladder trims what the agent invented, never what the user asked for, and reuse claims need a named file, symbol, or package rather than recollection. Wired into the default, pro, and lite identities plus the subagent baseline, and enforced as a review dimension in the code-reviewer agent.

## [0.306.3] — 2026-08-13

Initial release of the parked-verification and cost-ladder surfacing (republished
under 0.306.4 to keep build, package, and website surfaces in lockstep).

### Added

- **A card that cannot pass verification now parks instead of wedging the board.** The completion gate could refuse forever: `finalizeTaskCompletion` put a refused card back in `review` and the managed `transitionTask` threw, and neither counted anything — so the same card could be re-verified indefinitely, and on a managed board nothing downstream of it could start. Refusals are now counted on the card, and at the second one (`completionGate.maxVerificationAttempts`, default 2) it is parked with the refusal's own words attached. Only refusals the next call cannot fix spend the budget: a missing `transitionAction` or an exceeded WIP limit still just tells you what to pass. A waiting card is told its blocker is parked and will not clear itself, rather than reporting the same "not completed yet" as a dependency that is merely still running.
- **Agents now walk a cost ladder before writing new code.** Delete instead, does it need to exist, does the repo already do it, does the language, platform, or an installed dependency do it, is it one line — and only then the minimum that works. It carries an explicit limit: the ladder trims what the agent invented, never what the user asked for, and reuse claims need a named file, symbol, or package rather than recollection. Wired into the default, pro, and lite identities plus the subagent baseline, and enforced as a review dimension in the code-reviewer agent.

## [0.306.2] — 2026-08-12

Consolidates the intermediate `0.306.1` package bump.

### Added

- **The TUI now opens runtime resources as native interactive menus.** Models, prompts, skills, memory results, sessions, worktrees, branches, themes, tools, cron jobs, and agents share a searchable picker contract with keyboard and mouse navigation instead of falling back to text-only lists. (`291559eff`, `b04b37796`)
- **Theme selection includes a live preview.** The picker renders representative status, transcript, diff, code, and panel colors before a preset is applied, while shared windowing keeps large pickers responsive. (`4802564da`)
- **SAGE relationships are queryable without leaking session-scoped memories.** Remembered items maintain explicit relationship edges, related-candidate traversal follows the graph, and tool, middleware, and MCP paths preserve the caller's session boundary. (`291559eff`)
- **Memory injected into prompts is fenced as evidence, not instructions.** Shared sanitization and tagged rendering keep stored project text from masquerading as higher-priority agent guidance. (`291559eff`)

### Security

- **Project daemons no longer hand their IPC token to other local accounts on Windows.** Every project server writes a metadata file carrying the per-process token that gates its IPC surface, with `mode: 0o600` — which Node honors on POSIX and ignores on Windows, where the file instead inherits the parent directory's ACLs. The endpoint excludes nobody on Windows either, so the token was readable by any local account. Mailbox, Chronicle, SAGE, Kanban, and Codebase Index now strip inherited ACEs and grant the owner alone; Session Catalog already did. Verified by reading the resulting ACL on a live daemon, not by inspection. (`4802564da`, `c7b1b39a8`)
- **`audience: "leaders"` mail can no longer be read by naming another agent.** The store's leaders-only gate keys off the query's `unreadBy` identity, and `isMailboxLeader` accepts any identity whose base segment is `leader` — so a body-supplied `unreadBy: "leader@…"` made the store answer as a leader. A worker credential holding only `mail.read.self` could read leader-only mail. `unreadBy` is now derived from the authenticated actor; only the legacy bearer-token operator may read on another actor's behalf. (`4802564da`)
- **Credential rotation no longer extends a lifetime or revives a revoked credential.** Rotation defaulted the new TTL to the per-kind maximum, so a deliberately short-lived token silently became a 7-day one on first rotation; it now carries the predecessor's lifetime forward (still clamped, so it can only narrow). Rotating a revoked credential minted a fresh active one for the same principal and logged it as routine — revocation now blocks rotation, and undoing it must be an explicit re-issue. (`4802564da`)
- **Untrusted mailbox boundaries now bound the work a single request can ask for.** Query `limit` was validated only as "a positive integer", and batch acknowledgement had no length cap at all — `ackMany` applies a whole batch inside one `BEGIN IMMEDIATE`, so one request could hold the project's only write lock past every other surface's `busy_timeout`. Both are capped at 500 across the HTTP bridge, the boundary codecs, and the MCP adapter, from one shared constant. The MCP schema's `maximum` bounded nothing at runtime (MCP does not validate `inputSchema`) and is now enforced in code. (`4802564da`)
- **A mailbox message can no longer task a subagent.** The tech-stack consumer acted on an `assign` addressed to it from any sender — and the mailbox is a shared bus. The body chose a file path and was pasted verbatim into the task of a freshly spawned agent holding `read`, `fetch`, and `mailbox`. It now accepts only the dep-watcher family, validates the path on every extraction branch (no absolute paths, no parent escapes, recognised manifests only), and fences the notification body as data rather than instructions. (`4802564da`)

### Fixed

- **SimpleUI no longer throws away the newest mail.** The server sends query results newest-first, so capping with a trailing slice kept the oldest entries and dropped exactly the new mail the panel exists to show — measured at 30 messages lost on a 130-message payload, which the `unreadOnly` path can reach. The WebUI store had already fixed this; SimpleUI carried the unfixed copy. (`4802564da`)
- **`to: "@session"` over the mailbox HTTP bridge answers 400 instead of 500.** The alias needs a session id to expand, and without one `normalizeRecipient` threw a bare `TypeError` that the router classified as an internal error, leaking the message. It is now expanded for credential actors that carry a session and refused with a usable validation error otherwise. (`4802564da`)
- **Kanban and Codebase Index daemons no longer leave a window with no metadata file.** Both wrote a temp file and renamed it, falling back to `rm(target)` and retrying — and on Windows that fallback is the common path, because the rename fails whenever a reader holds the destination. A client reading between the `rm` and the retry concludes there is no daemon and spawns a second one. Both now use `atomicWrite`, which never unlinks the destination. (`c7b1b39a8`)
- **The package-outdated watcher's documented sender gate is now applied.** `techStackAgentId` was declared and documented but never read — it appeared exactly once in the codebase, in its own type — so any sender could drive high-priority notifications, including broadcasts to every agent. Both mailbox consumers now match the sender as an agent family, so a worker spawned as `tech-stack-<manifest>` still passes while an unrelated peer does not. (`4802564da`)
- **Native terminal selection is recoverable without giving up managed history.** `/mouse native` now releases mouse tracking for ordinary click-drag copy, while paging keys continue to navigate WrongStack's bounded transcript; `/mouse on` or `/mouse off` restores application ownership. (`291559eff`)

### Changed

- **Mailbox read paths are served from indexes instead of materializing the store.** `unreadCount` ran on every pre-tool hook and re-read every message plus the whole receipt table to return an integer (measured 19.1 ms → 4.4 ms over 3,000 messages); the HTTP bridge answered "is this message mine?" on every `ack` by listing the actor's entire mailbox (30 ms → 0.48 ms, 5,000 rows → 3) and now asks by message id; and each agent heartbeat cost a full roster round-trip per attached surface, which only registration now pays. (`4802564da`)
- **Owner-only file hardening moved to `@wrongstack/persistence`.** It sat in `@wrongstack/core/security`, out of reach of `@wrongstack/kanban`, which depends only on persistence and cannot depend on core without closing a cycle. `@wrongstack/core/security` re-exports it, so no caller changed. (`c7b1b39a8`)
- **Git process execution now has a reusable service boundary.** Slash commands and TUI resource menus share one bounded, hidden-window runner instead of importing command-layer code across the architecture boundary. (`b04b37796`)

## [0.306.0] — 2026-08-12

### Added

- **Interactive launches now make the system-prompt trade-off visible.** The startup flow offers Lite, Standard, and Pro variants with estimates derived from the same resolved instruction layers used at runtime, persists the choice, and keeps non-interactive and explicitly pinned launches prompt-free. (`d6e6401f0`)
- **Chimera findings now carry machine-checkable evidence.** Reviews can emit structured findings, cited paths and code anchors are checked against the live working tree before they can drive a cascade, and reports retain lifecycle and per-check evidence records for later audit. (`d6e6401f0`, `e7ebcc45e`)
- **`gitignore-guard` keeps generated artifacts out of commits.** The new first-party plugin watches writes and edits, suggests a matching ignore rule by default, can append it when configured, respects nested `.gitignore` files, and never writes outside the project root. (`bca834e37`)

### Changed

- **Kanban completion now trusts fresh verifier coverage without trusting stale evidence.** Verification reports record the criteria they actually passed; the Done gate requires complete id and description/type fingerprint parity with the current card, while `tickChecks` can settle manual criteria in the same transition through one shared preflight and mutation contract. (`a3d95e3d4`, `8f6ba1b31`)
- **Chimera reviews can use their own fallback ladder.** `extensions["wstack-chimera"].fallbackModels` and `fallbackProfile` are resolved ahead of the session chain, deduplicated by provider/model, and applied consistently to review and cascade execution. (`3b59b531b`, `e7ebcc45e`)
- **Project jargon ranks real concepts ahead of incidental identifiers.** Definition extraction is sentence-bounded, repeated mentions add a capped confidence bonus, and the SAGE mirror and model-facing glossary now share the same confidence/freshness ordering. (`7e2a8f92b`, `2ca29a484`)
- **The public plugin inventory is now 73 managed plugins:** 6 core plugins, 65 suite plugins, and 2 bridges.

### Fixed

- **`/settings` no longer overflows or leaves garbled rows on short terminals.** The TUI derives its visible window from the real viewport, input height, wrapping width, headers, and bottom chrome, caps the picker, and keeps filtered results centered while scrolling. (`eedabdc70`, `7ca824cf4`)
- **HQ help reaches the HQ dispatcher.** `wstack hq --help`, token help, and audit help are no longer intercepted by the global alias/short-circuit path, and the browser token gate points to the correct one-time-secret command. (`f05d63d3f`)
- **Review cascades no longer advance on phantom or mismatched proof.** Claimed command exits are compared with orchestrator-observed results, evidence status is persisted, and failed or missing proof stops the re-review ladder instead of being treated as a verified fix. (`d6e6401f0`, `e7ebcc45e`)

## [0.305.1] — 2026-08-11

### Added

- **The TUI now ships with 35 persistent theme presets.** `/theme` opens an interactive picker or accepts a preset id directly, and the selected palette is saved to the active profile. The expanded token system covers panels, borders, transcript roles, monitor overlays, syntax highlighting, and diff washes instead of recoloring only a handful of accents.
- **`wstack doctor --daemons` makes project services observable without waking them.** It reports Kanban, SAGE, Chronicle, Mailbox, Session Catalog, and Codebase Index endpoints as `live`, `stale`, or `stopped`, includes the owner PID when metadata is available, and `--clear-stale` removes only endpoints that a fresh probe still proves dead.
- **Project-daemon ownership and recovery now have one documented contract.** `docs/project-daemons.md` records bind-before-store election, private endpoint permissions, stale-socket reclamation, graceful feature degradation, diagnostics, and manual recovery.

### Changed

- **Per-project daemons now share one endpoint election primitive.** Kanban, SAGE, Chronicle, Mailbox, Session Catalog, and Codebase Index bind through `bindProjectEndpoint`: the bind elects the sole owner, Unix endpoint directories are private (`0700`), sockets are owner-only (`0600`), and a losing contender exits without opening a second writer.
- **HQ's operational surfaces received a broad visual and interaction pass.** Cockpit, Control, Fleet Map, Live Console, Mailbox, and Alerts now share the refreshed console shell and responsive styling, with focused view coverage for alert badges, control state, fleet/Kanban/mailbox panels, and the application shell.

### Fixed

- **A dead Unix daemon no longer leaves the project permanently wedged.** On `EADDRINUSE`, the shared binder probes the endpoint, preserves a live owner, and reclaims only an unresponsive stale socket before retrying with a bounded race-safe loop. Windows named pipes keep their platform-specific no-stale-file behavior.
- **An optional Kanban projection can no longer abort CLI startup.** Session hydration records the degradation, returns `null`, and emits one renderer-visible notice with the daemon diagnostic command; todos, plans, and tasks remain available even when board synchronization is down.
- **ACP terminal teardown is explicit and idempotent.** `TerminalServer.dispose()` releases child processes, detaches the host abort listener, supports `Symbol.dispose`, and rejects post-disposal terminal creation so stale references cannot spawn orphan processes.
- **Reconnects stop retaining dead sockets and session state.** Desktop agent-bridge and WebUI connection paths detach message handlers, clear reconnect timers, and fence late events by socket generation; ACP session shutdown now disposes its terminal server on every close path.

[Older entries](CHANGELOG.history-011.md)
