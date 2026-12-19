# Changelog history — Volume 007: 0.272.0 to 0.262.0

[Current changelog](CHANGELOG.md) · [History index](docs/changelog-history.md)

## [0.272.0] — 2026-06-24

> The **agent monitoring, process self-protection, and security-hardening** release.
> Consolidates the work after `0.269.0` (the `0.270`/`0.271` bumps were bump-only).
> Adds an `AgentMonitorService` with per-subagent timeline streams surfaced across HQ,
> the TUI, and the WebUI; a process self-protection layer (`/ps`, process guardian,
> kill-guard) that stops WrongStack from being killed by its own shell tools; a rapid
> triple-Ctrl+C force-exit in the TUI; and a dedicated HQ dashboard on `--hq` that no
> longer depends on the WebUI package. Closes a batch of security findings
> (untrusted in-project config, child-env credential leaks, vault passphrase KEK,
> WebSocket cookie auth, `mcp_control` risk tier) and verified issue fixes
> (#100, #20, #15, #14, #13, #91, #99, #86). All workspace packages and the marketing
> site are aligned to `0.272.0` in lockstep. Additive only — no breaking changes.

### Added

- **`packages/core` + HQ/TUI/WebUI — agent timeline monitoring.** New
  `AgentMonitorService` listens on the FleetBus and maintains a per-subagent virtual
  chat history (ring buffer + JSONL persistence), emitting `agent.timeline.message`
  and `agent.status_changed` events. Wired into `MultiAgentHost` and `cli-main` boot,
  bridged to HQ as `agent.message` / `agent.status` envelopes, and rendered in the HQ
  browser dashboard, the TUI chat history, and the WebUI `FleetMonitor` panel. New
  `/agents stream on|off|status|list|show <id>` slash command. Full reference in
  `docs/agent-monitoring.md`.

- **`packages/tools` — process self-protection layer.** New `/ps` command lists every
  running WrongStack instance; `process-guardian` provides PID-based self-protection;
  `process-registry-persistent` tracks processes across instances; and `bash-kill-guard`
  blocks `kill`/`pkill`/`killall`/`taskkill`/`tskill` (including shell-wrapped
  `bash -c "kill -9 PID"` and kill pipelines) from targeting protected WrongStack
  processes. Kill protection is wired into both the bash and exec execution streams.

- **`packages/tui/src/run-tui.ts` — rapid Ctrl+C force-exit.** Pressing Ctrl+C three
  times within a 2-second window exits immediately via `process.exit(130)`, bypassing
  the normal cleanup + Ink unmount path for a predictable fast kill when the TUI is
  idle or unresponsive. The counter resets after the window expires.

- **`packages/providers` — minimal/xhigh/max reasoning effort propagation (#14).**
  `OpenAICompatibleProvider.buildBody` now maps the broader internal effort levels
  onto OpenAI's accepted scale (`minimal → low`, `xhigh|max → high`) for generic
  OpenAI-compatible servers (MiniMax, DeepSeek, OpenRouter, …), which previously
  dropped these values silently. Never overrides a value the base builder or the
  `zai-glm` quirk already wrote, and respects `reasoning.enabled === false`.

### Changed

- **`packages/cli/src/hq-server.ts` + `boot/short-circuit-hq.ts` — `--hq` serves the
  dedicated HQ dashboard.** The HQ server root (`/`) now always serves the bundled
  `HQ_HTML` dashboard instead of the React WebUI, removing the hard dependency on
  `@wrongstack/webui` (HQ starts even when the package is absent). The dashboard loads
  initial state over HTTP `/api/snapshot` before connecting via WS so it renders
  immediately, and an interactive port prompt (`HQ server port [3499]:`) accepts Enter
  for the default or a custom port (explicit `--port` bypasses the prompt). Static
  assets (`/assets/*`, `/wrongstack.svg`) are now public and no longer 401 under
  browser-token mode; API and SPA routes stay protected.

- **`packages/core` HQ buffers + dashboard.** `MAX_EVENT_LOG` 500 → 5000,
  `FEED_MAX` 50 → 500, publisher `MAX_QUEUED_MESSAGES` 250 → 2000, and
  `COMMAND_POLL_INTERVAL_MS` 10s → 2s. The dashboard Flow panel uses a grid layout
  that prevents mailbox overlap (horizontal stacking, dynamic SVG size, overflow-x
  scroll) and the live feed now accepts all event types, not just `mailbox.event`.
  Background bash is unbound from the abort signal.

- **`packages/webui/server/index.ts` — handler extraction refactor (#31).** Extracted
  the `process.*` and `goal.get` handlers and collapsed nine worklist cases into a
  shared dispatcher, shrinking the monolithic server message switch.

### Fixed

- **`packages/core/src/config-loader.ts` — untrusted in-project config (WS-06,
  Critical).** `<project>/.wrongstack/config.json` was deep-merged above the user's
  global config with no filter, letting a cloned/malicious repo get RCE on launch
  (`mcpServers`/`hooks`/`plugins`/LSP `extensions[].servers[].command`) or exfiltrate
  the provider API key via a `baseUrl` override. `stripUnsafeInProjectFields()` now
  drops `provider`/`apiKey`/`baseUrl`/`providers`/`mcpServers`/`hooks`/`plugins`/`sync`/
  `yolo`/`extensions` from the in-project layer before merge, with an observable
  warning; benign project prefs still merge.

- **child-env connection-string credential leak (WS-01, Low).** Connection-string env
  vars (`DATABASE_URL`, `REDIS_URL`, `*_DSN`) embed credentials in their value but not
  their name, bypassing the child-env secret-name scrub. Any value containing
  `scheme://[user]:<password>@host` is now dropped before forwarding to bash/exec/MCP
  children.

- **vault passphrase KEK + WS auth + `mcp_control` (WS-03/04/05).** Opt-in
  `WRONGSTACK_VAULT_PASSPHRASE` wraps the vault data key (scrypt KEK + AES-256-GCM);
  browser WebSocket clients now authenticate only via the HttpOnly cookie (the legacy
  `?token=` URL path is rejected for them so the token can't leak into history /
  referrer / proxy logs — non-browser clients keep the URL path); and `mcp_control`
  is marked `riskTier:'destructive'` so its `npx -y <pkg>` fetch+execute behavior hits
  the YOLO `confirmDestructive` safety net.

- **`packages/tools` + `packages/core` — fetch opacity, glob DoS, trust re-prompt
  (#100, #20, #15).** `describeFetchError` unwraps undici's swallowed `.cause`
  (ENOTFOUND/ECONNREFUSED/TLS) instead of surfacing a bare "fetch failed"; a
  >1024-char trust pattern no longer makes `compileGlob` throw out of every permission
  check (`getCachedGlob` caches a never-matching regex on compile failure); and
  bracket-bearing "always"-trusted commands (`[ -f x ]`, `grep "[0-9]"`) re-match their
  trust entry again.

- **`packages/cli` — `wrongstack update` failure guidance (#13).** On a non-zero
  `npm install -g` exit, the command now prints npm's captured stderr (EACCES,
  unwritable prefix, non-npm global) and offers the equivalent pnpm/yarn/bun
  global-update commands, instead of only "Update failed with exit code N".

- **global install/update native-script friction.** `wrongstack update` now accepts
  `--pm npm|pnpm|yarn|bun`, detects common non-npm global installs, and runs the
  matching update command. `@wrongstack/webui` no longer requires `node-pty` during
  global installs; the integrated terminal loads it opportunistically and reports a
  clear terminal-level error when the optional native dependency is absent.

- **`packages/plug-lsp` — async tracker listener guard (#91).** The plugin's
  `tool.executed` listener now wraps its async `tracker.handleToolExecuted` call in a
  `.catch()` so an unexpected throw can't become a fatal unhandled rejection.

- **`packages/tools` — `killWin32Tree` async spawn error (#99).** The win32 `taskkill /T`
  tree-kill helper now attaches a no-op `'error'` listener so an async spawn launch
  failure (taskkill missing/blocked) is absorbed instead of crashing the process; the
  direct `child.kill()` fallback remains.

- **`packages/core` — `executeWithTimeout` pre-empt NaN.** The
  `TIMEOUT_PREEMPT_FRACTION` import was shadowed by the `preemptFraction` parameter
  name, making the default self-referential (`undefined` → `NaN`) so the pre-empt
  condition never fired and the hard deadline always ran. Imported as
  `_preemptFraction` and used as the parameter default.

- **cross-platform build runner (#86).** The workspace build runner now uses
  `$SHELL || /bin/sh` with `-c` on POSIX (Windows `ComSpec + /c` path unchanged),
  fixing the build failure on macOS/Linux.

- **`packages/acp` — OpenHands docs URL (#102).** Point the agent catalog `docs` field
  at the canonical `OpenHands/OpenHands` URL after the org rename, instead of relying
  on the `All-Hands-AI/OpenHands` 301 redirect.

- **TS2379 / `exactOptionalPropertyTypes`.** Resolved a strict-mode type error
  surfaced while landing the #100/#20/#15 fixes.

### Docs

- **`docs/agent-monitoring.md`** — complete reference for the subagent conversation
  tracking system.
- Updated package counts, kernel size, and the `examples/02-tools` tool count (33 → 36)
  across the documentation.

## [0.269.0] — 2026-06-22

> The **HQ command center runtime and discovery hardening** release. Adds runtime endpoint
> auto-discovery for HQ so clients find HQ on custom/auto-advanced ports, stale-pid
> protection so dead runtime endpoints are ignored, publisher reconnect hardening so a
> unreachable HQ can't block process exit, project metadata preserved in snapshots,
> and dashboard token forwarding so token-mode pages connect without manual reload.
> Also fixes BEHAVIOR_DEFAULTS so fresh configs include autonomy and feature fields
> instead of adapter hardcoded fallbacks. All workspace packages and the marketing
> site are aligned to `0.269.0` in lockstep. Additive only — no breaking changes.

### Added

- **`packages/core/src/hq/factory.ts` — runtime endpoint auto-discovery.** `startHqServer`
  now writes `dataDir/runtime.json` with the actual bound URL after port selection,
  and `resolveHqConfig` prefers that URL for same-machine auto-discovery when no
  explicit URL is set. Clients no longer miss HQ when `--port` is custom or when
  non-strict port auto-advance lands on a non-default port.
  (`packages/core/tests/hq/factory.test.ts`)

- **`packages/core/src/hq/factory.ts` — stale-pid runtime endpoint protection.**
  `readHqRuntimeFileSync` now ignores `runtime.json` URLs when the recorded pid is
  no longer alive, preventing clients from targeting a dead HQ port after exit.

- **`packages/cli/src/hq-server.ts` — HQ bind-failure cleanup.** `startHqServer`
  now closes the auth watcher, snapshot broadcaster, and WS server before rejecting
  when bind fails (e.g. strict-port and port busy).

- **`packages/cli/src/hq-server.ts` — idempotent close + snapshot timer cleanup.**
  `HqSnapshotBroadcaster` exposes `close()` to clear pending debounce timers, and
  `HqServerHandle.close()` is idempotent, clears snapshot timers, then removes the
  runtime marker.

- **`packages/cli/src/hq-server.ts` — runtime marker cleanup on close.**
  `close()` removes `runtime.json` if the marker matches the current URL+pid, so the
  marker does not persist stale after HQ exits.

- **`packages/cli/src/hq-server.ts` — Fleet flow panel in standalone HQ dashboard.**
  Visual panel rendering HQ → projects → mailboxes from live snapshots.

- **`packages/core/src/hq/factory.ts` — config-backed HQ remote URL and token settings.**
  HQ remote URL and token are now stored in `config.json` (`settings.hqUrl`, `settings.hqToken`)
  and surfaced through `/settings` and WebUI preferences. CLI/REPL/TUI/WebUI publishers
  thread the config-backed HQ config automatically. (`packages/core/src/hq/factory.ts`)

- **`packages/core/src/hq/redaction.ts` — `scrubAndTruncateHqPreview()` helper.**
  New public helper (added in 0.268.0, now documented): runs `DefaultSecretScrubber`
  over a free-text preview field and truncates it to 280 chars with a
  `…[truncated:N]` suffix.

### Changed

- **`packages/core/src/hq/factory.ts` — same-machine discovery default to 127.0.0.1.**
  Auto-discovery now binds to `127.0.0.1` by default instead of `localhost`, matching
  the HQ server default bind and avoiding IPv6/Windows localhost resolution issues.

- **`packages/core/src/hq/factory.ts` — open-mode runtime auto-discovery.**
  `resolveHqConfig` now auto-enables open mode if a live `runtime.json` URL exists
  even when `auth.json` has no client token, so REPL/TUI/WebUI connect
  automatically to open-mode HQ on custom/auto-advanced ports.

- **`packages/cli/src/hq-server.ts` — project metadata preserved in snapshots.**
  `ConnectedClient` now stores the `HqProjectIdentity` from `client.hello`, and
  `buildSnapshot`/`buildProjectDetail` use `projectName`, `projectRoot`,
  `machineId(s)`, and `gitBranch` instead of showing `projectId`/blank root.

### Performance

- **`packages/core/src/storage/session-store.ts` — session index read cache.**
  Added `mtime+size` cache for `DefaultSessionStore.readIndex` so repeated `list()`
  calls avoid re-reading/re-parsing `_index.jsonl` when unchanged; `append`,
  `tombstone`, `compact`, and `rebuild` invalidate the cache.
  (`packages/core/tests/storage/session-store-extra.test.ts`)

- **`packages/core/src/mailbox/mailbox.ts` — per-session mailbox read cache.**
  Added `mtime+size` bounded message cache to `DefaultMailbox` so `query`,
  `getAgentStatuses`, and `unreadCount` avoid repeated full JSONL read+parse when
  unchanged; writers refresh cache after `append`, `ack`, `clear`, and `purge`.

- **`packages/core/src/hq/mailbox-mapper.ts` — HQ snapshot debounce.** HQ snapshot
  broadcasts are now cached and debounced (250ms) instead of rebuilding/sending full
  snapshots on every client/mailbox event.

- **`packages/core/src/coordination/mailbox.ts` — compact heartbeat JSON.**
  Global mailbox agent/client registries now write compact JSON to reduce heartbeat
  write bytes.

- **`packages/tools/src/codebase-index/index-store.ts` — BM25 fallback optimization.**
  Fallback BM25 now uses an `id→candidate` map instead of repeated linear scans
  over all candidates.

### Fixed

- **`packages/core/src/config-loader.ts` — BEHAVIOR_DEFAULTS autonomy and feature
  fields.** Added missing `autonomy.autoProceedDelayMs: 45_000`,
  `features.tokenSavingMode: 'off'`, and `features.allowOutsideProjectRoot: true`
  to `BEHAVIOR_DEFAULTS` so fresh configs written to `config.json` include proper
  defaults instead of falling back to adapter hardcoded values.
  (`packages/core/src/config-loader.ts`, committed as `832ed7b5`)

- **`packages/cli/src/hq-server.ts` — dashboard token forwarding to WS and API.**
  Dashboard inline JS now forwards `?token=` to `/ws/browser` and
  `/api/projects/:id` so token-mode pages no longer stay stuck on Connecting.

- **`packages/core/src/hq/mailbox-mapper.ts` — snapshot on client register/heartbeat.**
  `GlobalMailbox` now publishes HQ mailbox snapshots on client register and
  heartbeat, so REPL/TUI/WebUI client activity refreshes HQ project/mailbox state
  even before messages/agent events arrive.

- **`packages/core/src/storage/session-store.ts` — Windows EPERM in truncateToCheckpoint.**
  `truncateToCheckpoint` now drains pending writes and closes the append handle before
  replacing the JSONL file, then reopens it afterward. Malformed JSONL lines are
  preserved during rewrite.

- **`packages/core/src/execution/tool-executor.ts` — publisher reconnect hardening.**
  `HqPublisher.connect()` now catches URL/socket factory failures and schedules
  reconnect instead of throwing into REPL/TUI/WebUI startup; reconnect and
  command-poll timers are `unref()`ed so an unreachable HQ cannot keep a process
  alive.

- **`packages/tui/src/components/status-bar.tsx` — token chip zero-token fallback.**
  Token display now falls back to `currentRequest` input/cache tokens when provider
  cumulative usage is still zero, preventing a useless "↑ 0 ↓ 0" chip. Added
  regression tests in `packages/tui/tests/status-bar.test.ts`.

- **`packages/tui/src/app.tsx` / `packages/tui/src/app-reducer.ts` — settings
  field mapping and auto-save fix.** Fixed `/settings` reducer field mapping so
  `Reasoning`, `Debug`, `Statusline`, and `Config` rows apply changes to their own
  settings. Added `configScope` dependency to settings auto-save so changing config
  scope persists immediately. (`packages/tui/tests/reducer.test.ts`)

- **`packages/cli/src/acp-server-agent.ts` — ACP server wired to a real agent.**
  `wstack acp` server now serves a real per-session `Agent` so ACP-capable clients
  (Zed/JetBrains/VS Code) get genuine WrongStack responses. Added
  `buildAcpServerAgentFactory`, wired `runACPServer` to `makeACPServerAgentTurn`.
  Added `--echo` escape hatch for provider-less smoke tests.
  (`packages/cli/src/acp-server-agent.ts`, `packages/cli/src/acp-server.ts`)

- **`packages/tools/src/codebase-index/indexer.ts` — incremental index skip optimization.**
  The indexer now skips reading and parsing unchanged files before checking metadata,
  avoiding redundant I/O when file content hasn't changed since the last index run.
  (`packages/tools/tests/codebase-index-indexer-mock.test.ts`)

- **`packages/tui/src/app.tsx` / `packages/tui/src/input.tsx` — word navigation
  and deletion.** TUI input now decodes `Ctrl+Left`/`Ctrl+Right` escape sequences
  for word-boundary cursor movement, and `Ctrl+Backspace`/`Alt+Backspace`/`Ctrl+Delete`
  for word-boundary deletion. Attachment chips (e.g. `[pasted #N]`) are treated as
  single atomic units via `tokenSpanAt` helper.

- **`packages/plugins/src/web-search/index.ts` — DuckDuckGo parser hardening.**
  Hardened to parse newer DuckDuckGo result markup, decode `/l/?uddg` redirect URLs,
  and return `ok: false` for blocked/unparseable markup instead of silently returning
  empty results. (`packages/plugins/tests/web-search-exec.test.ts`)

- **`packages/tui/src/components/worktree-monitor.tsx` — terminal-safe worktree
  monitor close key.** Added `Esc` as a safe alternative to `Ctrl+W` for closing
  the WorktreeMonitor overlay, avoiding terminal-level chord interference.
  (`packages/tui/tests/worktree-monitor.test.ts`)

### Changed — versions

- **All workspace packages aligned to 0.269.0**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`,
  `@wrongstack/acp`, and `@wrongstack/bench`. The marketing site (`website/`)
  is aligned in lockstep.

## [0.268.0] — 2026-06-21

> The **HQ command center hardening and release-check cleanup** release. Documents
> the HQ browser/client protocol, ships the Phase 1 `hq.welcome` handshake,
> enforces `parseHqFrame()` validation on the wire, expands mailbox drawer and
> live-feed jsdom coverage, and records the final `pnpm release:check` cleanup.
> Additive only; no breaking changes. All workspace packages and the marketing
> site are aligned to `0.268.0` in lockstep.

### Added — Documentation

- **`docs/subcommands/hq.md` — `wstack --hq` user command reference (new file, ~785 lines).**
  Full user-facing reference for the HQ command center: usage & flag table
  (`--hq`, `--host`, `--port`, `--strict-port`, `--open`), the dispatch
  order in `cli-main.ts`, HTTP routes (`/`, `/api/snapshot`,
  `/api/projects/:id`) with full `HqSnapshot` / `ProjectDetail` /
  per-record response shapes cross-checked against
  `packages/core/src/hq/protocol.ts`, WebSocket frame union tables
  (`HqBrowserMessage` / `HqClientMessage` / `HqServerMessage`) with
  complete `client.hello` / `client.event` envelope examples, the
  browser drawer + live mailbox event feed behavior, the
  `WRONGSTACK_HQ_*` env var table cross-checked against
  `packages/core/src/hq/factory.ts` + URL normalization table, and a
  server-side `parseHqFrame()` discriminated-dispatcher TypeScript
  example. Exit codes with file:line references into `cli-main.ts` and
  `hq-server.ts`.

- **`docs/README.md` — `SECURITY.md` indexed in two places.** Quick-links
  row ("Understand the security posture / report a vulnerability") and a
  Configuration & Operations row, both pointing to `../SECURITY.md`.

### Security

- **`SECURITY.md` — HQ command center threat model + Phase 2 auth roadmap.**
  New `### HQ command center (Phase 1)` subsection under "Controls in
  place" captures: what HQ carries (`HqClientIdentity`,
  `HqProjectIdentity`, mailbox summaries, tool metadata), defaults
  (loopback bind at `cli-main.ts:173`, `1008` close on protocol
  mismatch at `hq-server.ts:806-808`, 1 MiB `maxPayload` at
  `hq-server.ts:715`), and Phase 1 non-goals (no auth / CORS / origin /
  rate limit / TLS / audit / persistence). New "HQ command center is
  unauthenticated in Phase 1" entry under "Known limitations". New
  `## HQ Phase 2 auth roadmap` section documents the planned browser
  password (`scrypt` / `argon2` hash, HTTP-only cookie), client
  enrollment tokens (`~/.wrongstack/hq/auth.json`, random + hash-only,
  capability scope), frame & endpoint hygiene, persistence (`--data-dir`
  flag), and TLS / Cloudflare Tunnel guidance. `docs/subcommands/hq.md`
  and `docs/archive/plans/hq-command-center-2026-06.md` linked as authoritative
  sources.

Docs-only release — no code or behavior change. Phase 1 HQ security
posture is unchanged; the new docs make the existing limitations
discoverable instead of implicit.

- **`docs/archive/plans/hq-command-center-2026-06.md` — Mailbox event feed
  section.** Phase 4 acceptance criteria, Recommended MVP, and
  Success Criteria updated to reflect the live mailbox event feed's
  ring-buffer preservation: events for a project accumulate even
  while the drawer is closed, so re-opening the drawer immediately
  renders the buffered history. `docs/subcommands/hq.md` Drawer
  section + project switching note aligned to the same behavior.

- **`packages/cli/tests/hq-dashboard.test.ts` — `jsdom` drawer
  auto-refresh test (10th test in the suite).** Live-server-backed
  integration test that publishes a `mailbox.snapshot` envelope via a
  real WS client, mounts the dashboard with `?project=proj_refresh`
  so the drawer auto-opens, then publishes a second snapshot with
  different totals. Asserts that within ~250ms (the schedule
  debounce) the drawer mailbox table re-renders to reflect the new
  totals via the `/api/projects/:id` round-trip — i.e. the live
  auto-refresh path (`scheduleAutoRefresh` → `fetchProjectDetail` →
  `renderProjectDetail`) is exercised end-to-end under jsdom without
  a real browser.

- **`packages/cli/tests/hq-dashboard.test.ts` — `jsdom` URL hash
  deep-link drawer test (11th test in the suite).** Companion to the
  `?project=` query-form test: mounts the dashboard with
  `http://127.0.0.1:<port>/#proj_hash`, registers a WS client with
  `projectId: 'proj_hash'`, and asserts the drawer auto-opens
  (`drawer.classList.contains('open') === true`),
  `drawer-title.textContent === 'proj_hash'`, and the URL hash is
  preserved (`location.hash === '#proj_hash'`) after auto-open.
  Exercises the `getInitialProjectId()` helper in the inline
  dashboard JS (parses `location.hash.slice(1)` with
  `decodeURIComponent`) followed by `openProject(projectId)`. Both
  deep-link forms (`?project=` and `#<projectId>`) are now covered
  under jsdom — bookmarking, deployment script links, and
  copy-paste-able URLs from browser address bars all work without a
  real browser.

- **`packages/cli/tests/hq-dashboard.test.ts` — `jsdom` drawer live
  feed latency + timestamp render test (12th test in the suite).**
  Companion to the existing live-feed test: mounts the dashboard
  with `?project=proj_ts`, registers a WS client with
  `projectId: 'proj_ts'`, stamps `t0 = Date.now()` immediately before
  `publishMailboxEvent`, then polls `drawer-event-feed.textContent`
  in a 25ms-cycle with a hard 1000ms ceiling until the event summary
  string shows up. Asserts the publish-to-render latency is under
  1000ms, the action pill (`message.completed`) renders, and the
  event timestamp rendered by `fmtTime(evt.timestamp)` matches the
  locale-stable regex `\b\d+:\d{2}(:\d{2})?\b` (HH:MM:SS in
  en-US/tr-TR/de-DE/etc.). Validates the full chain end-to-end:
  publisher → server `parseHqEventPayload` + `scrubAndTruncateHqPreview`
  → `broadcastEvent` over WS → browser `handleHqEvent` →
  `renderEventFeed` → DOM update. Sub-second round-trip is the
  documented Phase 4 acceptance criterion; this test enforces it
  in jsdom.

- **`packages/cli/tests/hq-dashboard.test.ts` — `jsdom` event-feed
  ring-buffer cap test (13th test in the suite).** Enforces the
  `FEED_MAX = 50` constant in the inline dashboard JS
  (`hq-server.ts:371`) and the `if (list.length > FEED_MAX) list.length = FEED_MAX`
  cap logic (`hq-server.ts:619`). Mounts the dashboard with
  `?project=proj_cap`, publishes 51 unique `mailbox.event` envelopes
  with zero-padded summaries (`event-001` through `event-051`),
  then asserts the rendered feed contains `event-051` (newest,
  unshifted last) and `event-002` (oldest kept at slot 50), does
  **not** contain `event-001` (the dropped entry), and that
  `drawer-event-feed.querySelectorAll('.feed-row').length === 50`.
  Using `querySelectorAll` on `.feed-row` (rather than textContent
  whitespace counting) gives a precise row count that survives any
  whitespace / newline insertion in `renderEventFeed`. A regression
  that doubles the cap (or removes it entirely) would surface as
  `length === 51` instead of 50; a regression that drops the wrong
  end of the array would surface as `event-051` missing or
  `event-001` still present.


- **`packages/core/src/hq/protocol.ts` + `packages/cli/src/hq-server.ts` —
  `hq.welcome` server reply (Phase 1 handshake).** Added
  `type: 'hq.welcome'` discriminator to `HqWelcomePayload` so the
  `HqServerMessage = HqServerCommandBatchMessage | HqWelcomePayload`
  union parses cleanly on the wire. The server's `client.hello`
  branch now replies with `ws.send(JSON.stringify(welcome))` on the
  same socket — payload carries `protocolVersion`, `serverTime`
  (ISO-8601), `acceptedCapabilities` (Phase 1 echo-back of what the
  client advertised), and `redactionPolicy` (core's
  `DEFAULT_HQ_REDACTION_POLICY`: `{ rawContent: false,
  toolArgs: 'summary', paths: 'project-relative' }`). The reply
  is a true Phase 1 deliverable: clients can now confirm the server
  accepted their protocol version and learn the active redaction
  policy without polling `/api/snapshot`. New test
  `packages/cli/tests/hq-welcome.test.ts` mounts a real
  `/ws/client` connection, sends a full `HqClientHelloPayload`
  (including the previously-omitted `machineId` / `projectName` /
  `workspaceKind` required fields), polls up to 1500ms for the
  welcome frame, and asserts all four fields exactly.
  Field-order-agnostic `text.includes('hq.welcome')` substring match
  keeps the test stable against future field reordering. Companion
  docs update in `docs/subcommands/hq.md`: the
  "Server → client (Phase 2)" tablo notu is now
  `"Server → client"` (welcome is shipped); the `client.hello`
  behavior note spells out the four-field reply shape inline.
  `hq.command_batch` server emit, `client.command_poll` /
  `client.command_ack` queue handling, and capability negotiation
  remain Phase 2.

### Security

- **`packages/core/src/hq/protocol.ts` — `parseHqFrame()` discriminated
  dispatcher (real wire contract enforcement).** New
  `HqParseResult` discriminated union (`{ ok: true; frame } | { ok: false;
  reason }`), `KNOWN_HQ_CLIENT_FRAME_TYPES` set, and 7 `isHq*` field-shape
  guards (`hasStringType`, `isHqClientIdentity`, `isHqProjectIdentity`,
  `isHqClientHelloPayload`, `isHqEventEnvelope`, `isHqClientCommandPollMessage`,
  `isHqClientCommandAckMessage`) plus per-frame deep payload guards
  for the `client.event` envelope's `mailbox.snapshot` / `mailbox.event`
  shapes. `isHqMailboxSnapshotPayload` now also validates each
  `messages` and `agents` array element with the corresponding guard
  (previously only `Array.isArray` was checked — garbage array elements
  could pass validation). Server (`packages/cli/src/hq-server.ts`)
  replaces the previous `JSON.parse(...) as HqClientMessage` and
  `as HqClientHelloMessage` casts with a single `parseHqFrame()` call:
  invalid JSON → `ws.close(1003)` (RFC 6455 §7.4.1 unsupported data),
  unknown type or malformed shape → `ws.close(1008)` (policy violation),
  valid → discriminated switch with no runtime `as` cast. Pre-hello
  frames are still dropped silently without closing the connection.
  `mailbox.event` envelopes are also validated and dropped if
  malformed, and the optional `summary` field is scrubbed +
  truncated to 280 chars before being stored in the event log and
  broadcast to browsers.

- **`packages/core/src/hq/redaction.ts` — `scrubAndTruncateHqPreview()`
  helper.** New public helper that runs `DefaultSecretScrubber` over
  a free-text preview field and truncates it to a configurable max
  length (default 280 chars) with a `…[truncated:N]` suffix. Returns
  `undefined` for non-string or empty input. Re-exported via
  `@wrongstack/core/hq` for server-side callers that need to sanitize
  user-supplied preview text before logging or broadcasting.

## [0.267.0] — 2026-06-20

> The **subscription sign-in** release. The headline is **Sign in with a
> subscription** — OAuth login for **ChatGPT/Codex**, **Claude Pro/Max**, and
> **GitHub Copilot** as three new wire families that sit *alongside* the API-key
> providers without changing them. Plus a **per-model context-window fix** so
> those subscription families resolve their real window from the sibling catalog
> (Claude Opus 4.8 → 1M, gpt-5.5 → ~1.05M) instead of a flat family default, and
> an **Anthropic block-sanitization fix** for multi-turn tool conversations.
> Consolidates the `0.265`–`0.267` line. Additive only; no breaking changes. All
> 16 workspace packages and the marketing site are aligned to `0.267.0` in
> lockstep.

### Added

- **Sign in with a subscription (OAuth) — three new wire families.** A new
  credential layer authenticates against a vendor subscription instead of a
  metered API key, orthogonal to the existing ~110 API-key providers (nothing
  about the API-key `openai` / `anthropic` families changes):
  - **Sign in with ChatGPT** (`wstack auth login chatgpt`) → provider
    `openai-codex`. PKCE loopback flow against `auth.openai.com`, mirroring the
    Codex CLI; talks to the ChatGPT **Responses API** at
    `chatgpt.com/backend-api`. Seeds `gpt-5.5`, `gpt-5.4`, `gpt-5.4-mini`,
    `gpt-5.3-codex-spark`.
  - **Sign in with Claude** (`wstack auth login claude`) → provider
    `anthropic-oauth`. PKCE loopback against `claude.ai/oauth/authorize` (the
    Claude Code grant); Messages API at `api.anthropic.com` with Bearer auth +
    Claude Code beta/identity headers. Models fetched live from the account's
    `/v1/models`.
  - **Sign in with GitHub Copilot** (`wstack auth login copilot`) → provider
    `github-copilot`. GitHub **device flow**; mints short-lived Copilot tokens
    from the long-lived GitHub token and talks to the Copilot proxy over the
    OpenAI Chat Completions wire.
  - **Self-refreshing tokens.** Access tokens refresh near expiry and once on a
    `401`; rotated tokens persist back to `config.json` via a one-time
    `setOAuthTokenPersister` hook installed at boot. Tokens are AES-256-GCM
    encrypted at rest like every other secret.
  - **Surfaces.** Interactive `wstack auth` → *"s) Sign in with a subscription
    (ChatGPT / Claude / Copilot)"*, plus `wstack auth login <chatgpt|claude|copilot>`
    direct. OAuth providers appear in the TUI `/model` picker automatically once
    signed in.
  - **ToS caveat surfaced everywhere.** Each flow and the login help warn that
    using a subscription outside its official client is a Terms-of-Service gray
    area with account-ban risk; an API key remains the sanctioned path. Full
    reference: [`docs/oauth-signin.md`](docs/oauth-signin.md).
  (`packages/cli/src/auth-menu/{openai-codex-oauth,anthropic-oauth,github-copilot-oauth}.ts`,
  `packages/providers/src/{openai-codex,anthropic-oauth,github-copilot}.ts`,
  `packages/providers/src/tool-format/to-responses.ts`,
  `packages/cli/src/subcommands/handlers/auth.ts`)

### Fixed

- **Per-model context window for OAuth/subscription families.** `anthropic-oauth`,
  `openai-codex`, and `github-copilot` aren't published in the models.dev catalog
  under their own id, so the context window fell back to a flat family default
  (200k for `anthropic-oauth`) — showing Claude Opus 4.8 as 200k when it natively
  serves 1M, and gpt-5.5 as a guess when the catalog lists ~1.05M. Because these
  families serve the *same* models as a canonical catalog provider,
  `resolveRuntimeMaxContext` now maps them to their **sibling catalog**
  (`anthropic-oauth` → `anthropic`, `openai-codex` / `github-copilot` → `openai`)
  and resolves the published per-model window there, bypassing the
  baseUrl-divergence guard (the configured endpoint is an auth/proxy detail, not a
  context-shrinking gateway). Explicit per-provider/session overrides still win.
  No beta header or model-id suffix is involved — modern Claude (4.6+/4.8) serves
  1M natively and the `context-1m-2025-08-07` beta was retired on 2026-04-30.
  (`packages/cli/src/context-limit.ts`)

- **Anthropic block sanitization — `tool_result.name` / `providerMeta` stripped.**
  The Anthropic adapter passed canonical `ContentBlock`s to the wire verbatim, so
  fields that exist for other providers leaked through and the Messages API
  rejected them with `400 "Extra inputs are not permitted"` —
  `tool_result.name` (set by the ToolExecutor for Google's `functionResponse`)
  and `tool_use`/`thinking` `providerMeta`. Each block is now reduced to exactly
  the fields Anthropic accepts. Fixes multi-turn tool-using conversations on both
  the API-key `anthropic` and OAuth `anthropic-oauth` families; surfaced during
  live Claude OAuth testing. (`packages/providers/src/anthropic.ts`)

### Changed — versions

- **All workspace packages aligned to 0.267.0**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`,
  `@wrongstack/acp`, and `@wrongstack/bench`. The marketing site (`website/`)
  is aligned in lockstep.

## [0.264.0] — 2026-06-17

> Performance release addressing session/mailbox file-size scaling on the
> per-iteration hot path. Key changes: GlobalMailbox refactored with
> in-memory ring buffer + ack sidecar + batched persistence, replay-log-store
> switched to append-only writes with cached tail hash, and session flush
> de-awaited from the inner loop. Additive only — no breaking changes.

### Performance

- **GlobalMailbox refactored** (`global-mailbox.ts`). Full-file read+rewrite on
  every `query()`/`ack()` was O(n) in mailbox size and fired per alias per tool
  call — a major hot-path bottleneck. Replaced with an in-memory ring buffer
  that batches acknowledgements, flushes to an append-only ack sidecar on
  configurable intervals, and reloads on startup by replaying the ring. This
  eliminates the per-call full-file I/O while preserving durability guarantees.

- **replay-log-store switched to append-only** (`replay-log-store.ts`). Every
  record previously appended a full file rewrite (quadratic in session length).
  Now uses a ring buffer + `appendFile` with cached tail hash — amortised
  O(1) appends regardless of session size.

- **Session flush de-awaited from inner loop** (`agent-response.ts`). The
  post-`llm_response` `await ctx.session.flush()` blocked the iteration
  loop on a disk round-trip every turn. Flushed to background
  (`void ...flush().catch()`) so disk I/O no longer stalls iteration
  throughput. Awaited flushes at turn-start, checkpoint, and close remain
  unchanged.

### Added

- **`mailbox-types.ts` — typed mailbox interfaces.** Explicit types for
  mailbox query/ack contracts, ring buffer state, and flush semantics.

### Changed

- **mailbox-loop.ts, mailbox.ts — coordination layer tuned.** Alignment pass
  for the new GlobalMailbox architecture.

- **agent-loop.ts, context.ts — agent core adjustments.** Budget heartbeat
  and context tracking aligned with the new flush behaviour.

### Fixed

- **TUI app state hardening** (`app.tsx`, `app-reducer.ts`, `app-state.ts`).
  Reducer and state management refinements for cleaner TUI lifecycle handling.

## [0.262.0] — 2026-06-16

> Patch release consolidating the biome 2.5 lint gate, the missing
> `@wrongstack/core/tools` and `@wrongstack/webui/types` subpath
> exports, and the corresponding lint cleanups. The `0.260.0` →
> `0.262.0` window is a long-overdue catch-up; the cumulative change
> set is small (3 commits, ~80 lines of diff) and additive — no
> breaking changes. The `0.251.0` → `0.260.0` window is intentionally
> not back-filled in this entry: the 12 intermediate version bumps
> in that range were routine refactors, lint cleanups, and dependency
> updates that are already on `main`; consult the git log between
> `v0.250.1..ff8f06ac` if you need them.

### Added

- **PR #79 — Publish missing package entrypoints.** `@wrongstack/core`
  declares `./tools` and `@wrongstack/webui` declares `./types` in
  their published `exports` map, but the matching `dist/tools/index.{js,d.ts}`
  and `dist/types.{js,d.ts}` files were not emitted by the build.
  Consumers resolving these subpaths hit `ERR_MODULE_NOT_FOUND` (or
  the TypeScript equivalent) when they tried to import them. The fix
  adds the entries to the corresponding `tsup` entry lists so the
  tarball actually contains what the `exports` map promises. This
  affected `@wrongstack/core@0.256.1` and `@wrongstack/webui@0.256.1`
  on npm, so any consumer that pinned to those versions and tried
  to use these subpaths will need to upgrade.

### Fixed

- **Biome 2.5 migration.** `biome.json` was pinned to the `2.4.16`
  schema URL with the deprecated `recommended: true` syntax and a
  trailing comma after the last `overrides` entry. Biome `2.5.0`
  (the installed version) refused to load the config, which made
  `pnpm lint` exit `1` and broke the release gate in
  `.github/workflows/ci.yml`. The fix:
  - Bumps `$schema` to `2.5.0`.
  - Drops `recommended: true` (deprecated in 2.5; rule set is
    unchanged by name).
  - Removes the trailing comma.
  - Adds `css.parser.tailwindDirectives: true` so
    `website/src/index.css` parses `@theme inline` (Tailwind v4)
    without errors.
  - Excludes `**/*.html` from the lint scope (HTML inline scripts
    can't be silenced with `biome-ignore` because Biome treats
    the comment as a regular HTML comment).
  - Relaxes `style.noNonNullAssertion` to `off` (the rule is a
    code-style preference, not a correctness issue; `tsc` strict
    mode plus the `typescript-strict` skill's "use `?.` instead
    of `!`" rule already cover the safety case, and the test-file
    override was already turning it off in `*.test.ts*`).
  - Sets `suspicious.noControlCharactersInRegex` to `off` (needed
    for the ANSI-stripping regexes in `cli`, `tools`, and `core`).
  - Sets `suspicious.noArrayIndexKey` to `off` (the TUI codebase
    intentionally uses positional keys for fixed-height slots and
    strict-per-render lists where there is no semantic identity).
  - Adds `noNonNullAssertedOptionalChain: off` to the test-file
    override (test fixtures commonly use `x!` on values that flow
    through `?.`).
  - Fixes eight `×` errors that Biome 2.5 surfaces on a clean tree
    (3 × `useIterableCallbackReturn` rewritten as `for` loops, 4 ×
    `useNodejsImportProtocol` (`require('fs')` → `require('node:fs')`)
    in the dev analysis scripts, 2 × `useImportType` either marked
    inline with `type` or removed where the import was unused).

### Known issues

- `packages/tools/tests/fetch-lookup.test.ts > guardedLookup >
  forwards a DNS resolution failure` fails on Windows because
  Node's Windows DNS backend wraps the underlying error message
  differently. The test is correct on macOS and Linux (the
  relevant CI runners). The fix is platform-specific regex
  branching; tracked outside this release.

[Older entries](CHANGELOG.history-006.md)
