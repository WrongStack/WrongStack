# Changelog history — Volume 016: 1.7.19 to 1.7.3

[Current changelog](CHANGELOG.md) · [History index](docs/changelog-history.md)

## [1.7.19] — 2026-11-24

A direct ChatGPT sign-in shows its plan and app quota again, switching a
conversation to WrongForge or an ACP agent keeps the leader streaming, and a
round of core, tool, ACP, SAGE and Windows hardening fixes.

### Added

- Medium-tier sessions load the Kanban tool on demand.

### Fixed

- Providers: a direct ChatGPT sign-in (`openai-chatgpt`) with no saved
  `openai-codex` sign-in reads its plan and app limits through the Codex CLI's
  login on this machine (`$CODEX_HOME/auth.json`, default `~/.codex/auth.json`),
  read-only and never refreshed. The ChatGPT Usage link shows only when there
  is no reading. Resetting a provider to its vendor endpoint re-arms the vendor
  key.
- WebUI: switching a conversation to WrongForge or an ACP agent keeps the
  leader streaming.
- Windows: state directories are owner-only from the moment they are created,
  and an `icacls` call that stalls no longer blocks the write it protects.
- Tools: `exec` refuses abbreviated git long options that resolve to a blocked
  one, `read` no longer counts a phantom line after a trailing newline, and
  command output capture never splits a surrogate pair.
- Core: the sensitive-read gate sees through quoted shell wrappers, MCP tool
  names cannot collide through a `__`, an incomplete price no longer
  half-charges the running cost, an empty trailing turn keeps the pending tool
  call kept for recovery, and the ReDoS check, JSON repair, wire compaction,
  `envInt`/`envFloat`, `stripAnsi` and child environment scrubbing are tighter.
- ACP: file and terminal deadlines above 2^31-1 ms no longer fire at once, and
  session and tool-call titles never end in a lone surrogate.
- SAGE: command anchors skip leading env assignments, loopback userinfo counts
  as outbound, and injection replay does not credit a memory for a failed edit.
- Kanban, SDD and plans: legacy board migration accepts a UTF-8 BOM, and a
  malformed spec or plan file reads as absent or invalid instead of crashing.
- LSP: workspace edits refuse a file changed on disk, and a zero diagnostics
  limit is clamped.

## [1.7.18] — 2026-11-23

1.7.17 was prepared but never published; its fixes ship here. The desktop
installers are back on every platform: 1.7.16 had none, because the desktop
engine build still looked for the Tree-sitter grammars in `@wrongstack/tools`.
Quick sessions pin their tool surface and shell for the life of the
conversation, the remaining state files are owner-only on Windows, and a round
of provider, MCP, TUI and parser fixes.

### Added

- Quick: a session records its tool schema version and its direct shell (pwsh
  or bash), so a running conversation's tool surface never shifts; a fork keeps
  its source's choice. A tool can send a smaller declaration in Quick, and
  `tool_search` answers `kanban:<action>` with a single-operation schema.
- Binaries: `bun scripts/build-binaries.mjs --codebase-mcp` builds a standalone
  `wstack-codebase-index-mcp` executable.

### Fixed

- Desktop: the installers build again: the engine asset pack takes the
  grammars from `@wrongstack/codebase`, and the engine follows the shared
  standalone runtime.
- Windows: config backups, the plugin trust store, logs, session journals,
  registries and checkpoints, the memory backend, config history, provider
  status and other state files are hardened to owner-only after each write.
- ACP: `auto-edit` resolves symlinks before treating a path as inside the
  project, and a link whose target does not exist yet asks.
- Providers: Gemini schema type lists become `nullable` or `anyOf`, Mistral
  skips a reasoning level the model already refused, and a huge stream timeout
  no longer fires at once.
- MCP: the authorization callback matches an origin-only issuer, OAuth
  authorizes the URL the transport dials, a timed-out stdio request sends
  `notifications/cancelled`, and a child that dies mid `tools/list` fails the
  connect.
- TUI: rewind pairs checkpoints from the newest message, a message the queue
  rejects keeps its text in an error notice, `/kanban audit all` scans the
  project, and git status follows a `/project` switch.
- WebUI: searches fold Unicode case, a case-only rename works, code map
  communities no longer merge two `index.ts` hubs, and Kanban replies reach the
  board that asked.
- Code Intelligence: a gitignore BOM, `constructor`-named files, CRLF Makefiles
  and long-form compose `depends_on` are read correctly.
- Chronicle: a crash-torn journal tail starts the next event on a fresh line,
  and legacy import reports an unparseable line instead of aborting.
- Security scanner: findings keep their category, null model entries no longer
  crash skill generation, and secret patterns match quoted keys.

## [1.7.17] — 2026-11-23

The desktop installers are back. 1.7.16 shipped its standalone binaries but no
desktop installers: the desktop engine build still looked for the Tree-sitter
grammars in `@wrongstack/tools` after they moved to `@wrongstack/codebase`.
Desktop users move from 1.7.15 straight to 1.7.17 and get everything in 1.7.16.

### Fixed

- Desktop: the engine asset pack takes the Tree-sitter grammars from
  `@wrongstack/codebase`, so the installers build on every platform again.
- ACP: `auto-edit` resolves symlinks before treating a path as inside the
  project, and a link whose target does not exist yet asks instead of being
  approved.
- Release checks: the WASM package smoke packs `@wrongstack/codebase`, and the
  LSP server's stale-connection guard has a deterministic test.

## [1.7.16] — 2026-11-22

Editors and orchestrators that drive WrongStack over ACP can now choose how much
it does unasked: four session modes, a start flag, and permission prompts whose
"always" answers say what they cover. MCP servers' own `initialize` instructions
reach the model. Code Intelligence moves into its own `@wrongstack/codebase`
package, each MCP server becomes its own Quick tool group, and a round of guard
and robustness fixes closes more ways around the safety gates.

### Added

- ACP: sessions offer the modes `default`, `plan` (read-only), `auto-edit`
  (edits project files unasked) and `yolo` (acts unasked, like `wstack --yolo`)
  through `session/set_mode`, with a `current_mode_update` on every change.
  `auto-edit` and `yolo` follow the project policy `--yolo` runs under, so deny
  rules, `autonomy.yoloConfirm` and the locked destructive kinds still ask.
- ACP: `wstack acp serve --yolo` and `--mode <id>` choose the mode new sessions
  start in.
- ACP: permission requests name what "always" covers ("Always allow file edits
  (write) in this session"); for a call the project policy still guards it
  covers that exact call only.
- ACP: `session/set_model`, and a clearer model and reasoning-effort picker.
- MCP: each server's `initialize` instructions are added to the system prompt,
  for the servers an ACP client passes in `mcpServers` and for `--mcp-config`
  servers in the terminal.
- Tools: each MCP server is its own Quick tool group (`mcp:<server>`); a
  server-specific Off wins, and an explicit parent Off disables every server.

### Changed

- Code Intelligence (parsers, index store, workers, project daemon and the
  tree-sitter grammars) moves into `@wrongstack/codebase`;
  `packages/tools/src/codebase-index` keeps re-export shims, so existing imports
  keep working.

### Fixed

- ACP: `wstack acp serve --help` prints the help instead of starting the
  server, a session saved in the old `code` mode loads in the first offered
  mode, and an always-allowed `bash` no longer runs a later destructive command
  unasked.
- Guards: kill guards resolve pipeline-fed kills (`Get-Process | Stop-Process`,
  `.Kill()`), CIM `Terminate` and `pkill`/`killall` on Windows; branch-guard
  checks the repository `-C`, `--git-dir` or `--work-tree` selects; dep-guard
  strips pip extras; license-audit-gate follows quoted `cd` targets; a `dir/*`
  deny covers the directory itself; `bash -e -c` keeps its destructive banner;
  PowerShell `rd` gets the recursive-delete checks.
- Redaction: joined quoted pieces and PowerShell `''` pairs stay one secret
  value, browser text redaction covers every `Authorization` scheme, and two
  hand-written error messages now go through redaction.
- Storage: the chronicle journal, HQ event log and replay sidecar are
  owner-only on Windows.
- Timers past 2^31-1 ms (fleet companions, the governance launcher, SAGE,
  WrongMemory, coordination and goal tasks) no longer fire at once.
- Text cuts in SAGE, delegation excerpts, SDD and conversation excerpts keep
  surrogate pairs whole.
- An append after a crash-torn line ends that line first (sessions, the
  dispatch log, the HQ event log); one unreadable prompt-journal day skips only
  itself.
- MCP: RFC 8414 issuer paths and endpoint queries survive discovery, and an
  over-long stdio line ends the stream cleanly.
- Desktop: settings open Quick setup only once the engine reports it is
  needed, the memory library takes only the reply to its own request, and the
  model catalog no longer logs a duplicate-key warning.
- `tree` defaults to the project root, index workers no longer keep a process
  alive, names like `constructor` no longer resolve to `Object.prototype`, TOML
  literal strings are read as strings, re-opening an LSP document no longer
  fences out a read in flight, and HQ refuses an alert budget past its cap.

## [1.7.15] — 2026-11-21

Claude 5 models get adaptive thinking, and sessions and projects can turn whole
tool groups on or off. Browser automation moves into its own
`@wrongstack/browser-tools` package. The desktop's settings become a searchable
workspace, and a project can be moved from a dialog. This release also fixes a
round of smaller robustness issues.

### Added

- Providers: Claude 5 models use adaptive thinking, and the prompt cache keeps
  1-hour entries ahead of 5-minute ones as the API requires.
- Tool groups: a session or project can enable or disable whole groups of tools,
  from `/tool`, the WebUI Tools settings and per-session introspection.
- Desktop: settings are a searchable workspace, the project page has an
  overview, and a project can be moved from a dialog as well as by drag or
  Alt+Up/Down.

### Changed

- Browser automation (the browser manager, its policy and network guard, and the
  `browser_*` tools) lives in `@wrongstack/browser-tools`; `@wrongstack/tools`
  re-exports it and no longer depends on Playwright directly.

### Fixed

- Security: `find -exec`, `-ok`, `-execdir` and `-okdir` stay blocked after `--`,
  and the kill guard recognizes taskkill's `/PID:<n>` spelling.
- ACP: reloading a live session with a changed `systemPrompt` applies it from the
  next turn.
- Files with very long names can be written and locked; the lock and
  stale-lock names no longer exceed the filename limit.
- Client: a fractional or very large `timeoutMs` no longer hides why a WebSocket
  handshake was refused.
- HTTP hooks cap the response body they read, the MCP HTTP server catches a
  request error after its socket closes, and leaving a Codex WebSocket stream
  early releases the connection.
- WebUI: a short empty-session cleanup interval no longer runs two sweeps at
  startup.
- Website: the npm lockfile matches `package.json` again, and a test keeps them
  in step.

## [1.7.14] — 2026-11-21

A safety and steadiness release. The safety guards catch more ways around them:
`git worktree remove --force`, abbreviated long options on delete, reset and
restore commands, package names spelled the way PyPI and crates.io fold them, and
Anthropic admin API keys. In the desktop, moving between project views keeps the
page and its open file, a reloaded conversation shows its questions once its
history is read, and a stop reaches the right engine through reconnects. SAGE
symbol anchors can check the symbol body they were written against.

### Added

- SAGE: a symbol anchor can record the symbol body it was written against, and
  the SAGE daemon checks it against the symbol's current span.
- ACP: boolean session config options, a session `systemPrompt`, and
  `tool_call.name`.

### Fixed

- Security: the YOLO gate and the destructive-command rules treat
  `git worktree remove --force` as discarding local work.
- Security: abbreviated long options (`rm --rec`, `Remove-Item -rec`,
  `git reset --har`, `git restore --wor`) no longer slip past the catastrophic
  delete gate or the path guard's delete, reset and restore checks.
- Security: dep-guard allow and deny entries match PyPI and crates.io package
  names the way those registries fold case, `-`, `_` and `.`.
- Security: Anthropic admin API keys (`sk-ant-admin…`) are detected by the secret
  scanner and prompt firewall and redacted by the scrubber.
- Desktop: moving between project views keeps the page and its open file instead
  of reopening it, and in-flight requests are no longer dropped.
- Desktop: a reloaded conversation shows its pending questions only once its
  history is read, so an answered question never comes back empty.
- Desktop: a stop reaches the right process through reconnects, a failed spare
  adoption and a terminal that is still opening; attached engines refuse new
  commands after a stop, process trees are stopped by verified identity, and a
  transcript write failure no longer closes the output pipe.
- Desktop: settings and model switches wait past the engine's config lock,
  Config Doctor gets its answer, a spare engine starts from the latest saved
  default, project engines stay owned until shutdown completes, and a terminal
  opens in the project path rather than its `\\?\` form.
- ACP: resume falls back to `session/load`, and a fork captures its config
  options.
- Edit: a file the agent only wrote itself can be edited, a suppressed re-read
  records the content it verified, and a no-op edit of an unread file does not
  count as a read.
- WebUI: settings save a config that starts with a UTF-8 BOM, an engine booted
  unconfigured takes the saved default, and shutdown ends the session so
  in-flight dependency audits finish.
- A WrongForge leader keeps an always-allow answer and refuses once the turn is
  aborted.
- Agent office: a worker that timed out shows as an error, not idle.
- SAGE health reads the doctor again when its panel remounts instead of showing
  a timeout, and the desktop model picker lists each catalog model once.
- Robustness: ACP sessions refuse creation and resume on a closed session, the
  dispatch log and Codex token replies tolerate malformed data, the bench sandbox
  reaper matches process names on a boundary, Chronicle keeps counter errors while
  draining, fleet steering and transport survive synchronous failures and quota
  holds last their full time, HQ recognises offline machine scopes and clears
  expired approval grants, an aborted MCP OAuth callback server closes, Kanban
  validates management leases, and the dependency watcher, tech-stack enrichment,
  worktree cleanup, background log tails, WrongMemory discovery and WrongTrace
  requests handle aborts, failed writes and concurrent handles.
- The Agent office keeps one session's fleet status off another session's agent
  with the same id.

## [1.7.13] — 2026-11-20

The desktop conversation reads as a short list of steps: one line per tool call
with its target, time and result, a plan card with progress, the live output of a
running command, the files a turn changed, and approvals as an inline banner with
Y/N shortcuts. Brain decisions, Chimera reports, council votes and provider
fallback share one card style, and the session panel opens from an icon rail. The
built-in install, audit and outdated tools run Bun for Bun projects, the
dependency vulnerability gate audits structured installs where they ran, and the
YOLO git gate catches abbreviated long options.

### Added

- Desktop chat steps: tool work shows as one line per step (Searched, Read,
  Edited, Ran) with its target, duration and result; the turn's latest todo call
  is a plan card with progress; a running command shows its output tail; finished
  turns list the files they changed with a Review changes button.
- Desktop approvals are an inline banner that names the whole command, with
  Allow once, Deny and Allow & remember, Y/N shortcuts, and arguments, scope and
  remembered denial behind Details.
- Desktop event cards for Brain decisions, Chimera reports, council votes (a vote
  bar and seat chips, the full report one click away) and the fallback picker (a
  countdown bar); notices, failed runs, the waiting room, queue and question
  strips match them. The status bar shows a run pill with elapsed time and the
  composer gets pill chips and a red Stop.
- The desktop session panel opens from an icon rail at the window edge that
  stays visible while the panel is collapsed.
- The desktop project view lists engines no live session owns on Windows, and
  each can be stopped after confirmation.
- Hook payloads carry an optional `workingDir` when it differs from `cwd`.

### Changed

- Bun 1.4.5 is the pinned workspace runtime; the engines minimum stays 1.4.3.

### Fixed

- Security: the YOLO git gate matches risky options by their shortest
  unambiguous prefix, so `git reset --har` or `git clean --forc` are caught.
- Security: the dependency vulnerability gate audits `language_package`
  installs, runs the audit at the lockfile of the directory the install used
  (tool cwd, `cd`/`pushd` and `--prefix`), and audits more trees, never fewer,
  when a script's control flow is unclear (#445, #446).
- Tools: install, audit and outdated detect Bun projects and run `bun add`,
  `bun audit --json` and `bun outdated` instead of npm (#447).
- The provider fallback gate clamps very long auto-switch times and cleans up
  when an emit throws.
- Chronicle decision events survive non-finite timestamps and sinks that throw.
- The project code map ignores branch loads that finish after a reset.
- TUI history reads whole lines when a positioned read returns fewer bytes.

## [1.7.12] — 2026-11-19

A safety and robustness release. The YOLO delete gate and the destructive-command
classifier recognise abbreviated `rm` long options, pastes in the TUI land in the
open field instead of firing shortcuts, and screens across the WebUI, VibeUI, the
project pages and the desktop drop replies that belong to an older query, request
or board. Server routes validate more payloads, telemetry scrubs paths, and the
desktop gains an Agent office shortcut in the top bar.

### Added

- A top-bar Agent office shortcut in the desktop.

### Fixed

- Security: the YOLO delete gate and the destructive-command classifier treat
  abbreviated `rm` long options (for example `--recur`) like the full spelling.
- TUI: a paste lands in the open field and never fires a shortcut.
- Late replies no longer replace newer state: the WebUI and VibeUI `@` file
  pickers show only the latest query's files (file list replies now name their
  query), an older git changes snapshot or diff no longer replaces a newer one,
  a replayed tool start does not displace the active tool, and the project
  pages' review queue, file memory lookup, collab panel, office and Kanban views
  keep their own state.
- Desktop: Atlas indexing recovers from a stale or failed job (index jobs are
  keyed by index directory and ordered), Kanban model lists retry after a bad
  reply, a restarted office feed owns its refresh timer, engine requests settle
  when sending throws, a project request appends to the latest draft, draft and
  model-draft conflicts survive a failed read, deleting a conversation removes
  all its drafts at once, and stop, remove and reconnect no longer race.
- Server routes validate their payloads: brain ask, memory candidates, prompts
  (whose journal is capped) and HQ commands.
- Chronicle scrubs the working directory, failed tool detail and changed file
  paths, bounds process event fields, closes a stream attempt only on its own
  events and reports a failed metrics write on its own.
- Fleet bridges tool events with the host session and bounded input, and the
  WrongForge client rejects malformed replies and honours aborts.
- Skill search and import validate flags and quotes, sync rejects bad
  repositories and reports a failed save, and hunt commands read `--rounds`
  anywhere in their arguments.
- `prune --dry-run` ages sessions by their last activity, plugin dev watch stays
  quiet after unwatch, the legacy goal copy is kept until the current one loads,
  OmniRoute quota meters resolve provider aliases, and plain Telegram tool output
  keeps its brackets.

## [1.7.11] — 2026-11-19

The TUI keeps its frame whole in browser terminals (VS Code, Codespaces,
code-server, ttyd and the WebUI terminal) and holds its layout in narrow panes.
The desktop shows what each tool call touched, groups run activity by iteration
with the time it ran, and counts tool calls for the whole session. ChatGPT
accounts list gpt-6.2-sol and gpt-6.2-astra. Screens across the desktop, the
project pages, HQ and VibeUI ignore replies that arrive after they moved on,
and server routes validate request bodies. 1.7.10 was never tagged; its changes
are part of this release.

### Added

- ChatGPT accounts list gpt-6.2-sol and gpt-6.2-astra. The account catalog
  shows them only to clients that advertise Codex 0.166.0 or newer, so the
  advertised client version moves to 0.170.0.
- Desktop run activity is grouped by iteration, and each group and message
  shows when it ran.
- Desktop session details count tool calls for the whole session, not only the
  part of the transcript that is loaded.
- Kanban supervisor snapshots mark an empty session mirror, so the desktop lets
  idle project services stop when a board has nothing left to supervise or was
  deleted.

### Changed

- The TUI turns autowrap off inside the alternate screen, so a row measured
  wider by the terminal than by the TUI is clipped instead of tearing every row
  below it. In terminals not known to draw emoji sequences the same way
  (`WRONGSTACK_TUI_GRAPHEMES=full|safe`, `safe` by default outside WezTerm,
  kitty, Ghostty, iTerm2, Windows Terminal and Warp) such sequences are written
  in a form both sides measure alike.
- The WebUI terminal panel measures characters with Unicode 11 widths, the
  widths the TUI and the PTY host use.
- A collapsed tool call in the desktop conversation shows its tool icon and
  what it acted on (the file, command or pattern); iteration boundaries are
  quiet separators.
- Dependencies move to their latest releases, among them React Flow 13,
  i18next 27 with react-i18next 18, Playwright 1.65.1, Biome 2.6.8, Vitest 5.1,
  ws 8.23, jsdom 31 and Tauri 2.12.5.

### Fixed

- TUI layout in narrow panes: wrapped list items keep their marker, a card
  shows one copy icon, and sidebar headers, the input rule and the status bar
  fit the width. Invalid reported terminal sizes fall back to defaults, and
  native terminals are no longer treated as legacy conhost.
- Replies that arrive after their screen closed, the conversation or board
  changed or a newer request started no longer overwrite state: desktop
  services, history, fleet, runtime and transcripts; project Kanban, SAGE
  memory edits, the session story, ranked search and setup; HQ views; and the
  VibeUI branch dialog.
- A desktop engine stops if its owner exits while it boots, project services
  follow the session host after a restart, and the file workspace drops stale
  reads. Desktop controls have accessible names, the page declares its
  language, and menus fit the window.
- ACP transports share one startup, never spawn an agent after they stop, and
  honour handshake deadlines longer than the 32-bit timer range.
- `close()` on the WebSocket client during catch-up ends the connection
  cleanly, and a run's unsubscribe removes only its own abort hook.
- Chronicle keeps its metrics accurate and releases resources when a step
  fails; the goal phase store saves the graph as it was when the save was
  queued.
- The MCP task-journal watcher ignores events from a replaced watcher,
  worktree holds are rechecked after the hold marker is read, and the Telegram
  poller advances its offset before a handler runs.
- Fleet checks every location an ACP permission request names and stops
  learning, memory and shadow work after teardown.
- Plugin config is edited under the file lock, leader gateways stop pending
  calls when they close, and the automation API and WebUI server routes
  validate request bodies and answer 413 when one is too large. The terminal
  route never starts a terminal for a closed socket.
- A relinked review finding syncs every report it belongs to; cloud config
  sync tears down cleanly, prompts keep their line breaks and skill flags
  parse correctly.

## [1.7.10] — 2026-11-17

Desktop engines start faster and no longer outlive their purpose. A boot that
waited for an unresponsive mailbox server now waits at most 1 s, project
services stop once no window has used them for 15 minutes, and an engine whose
session host died stops itself instead of running on with nobody to stop it.

### Added

- Desktop engines log one `webui.boot.timing` line per start with the time each
  boot step took, so a slow start names its step in the engine log.
  `startWebUI` takes an optional `reportBootTiming` callback; a terminal WebUI
  prints nothing extra.

### Changed

- Desktop project services stop gracefully after 15 minutes that no window
  used them, unless one of the project's Kanban boards is supervised (the board
  supervisor runs in them). The next visit starts them again; the session story
  and context panels now open their project services like the other project
  pages.

### Fixed

- A desktop engine boot no longer waits up to 10 s when the project's mailbox
  server does not answer: the online-agents list for the boot prompt is awaited
  for at most 1 s and the prompt is built without it after that.
- A desktop engine whose session host died (an update, a host restart, a crash)
  stops itself within seconds. Windows does not end a child with its parent, so
  such engines kept running, about 210 MB each, until a later launch swept them.
- Restoring a conversation from a bare `sess_…` id no longer fails with "replay
  was not verified": the engine accepts the dated id the server replays and
  reports it as ready.

## [1.7.9] — 2026-11-17

The desktop stays smooth while answers stream and while typing, reconnects a
stopped conversation through the spare engine already waiting in its folder,
and opens long conversations faster. It adds a session inspector beside the
leader transcript, projects that can be reordered and removed in the left menu,
and live screens in the WebUI's style. A BTW note reaches the leader as a user
instruction in the same session, and the TUI gains an icons setting. Fixes bound
MCP stdio frames, keep atomic temp names within filename limits, and close
stale-reply, lock, worktree and gateway races. 1.7.8 was never tagged; its
changes are part of this release.

### Added

- A desktop session inspector beside the leader transcript: an agent rail with
  each worker's transcript and the plan. Choosing a worker never retargets the
  composer or replaces the leader view; finished workers can be hidden and come
  back when they produce new output.
- Desktop projects can be reordered in the left menu by dragging their grip or
  with Alt+Up/Down, and removed from Desktop after confirmation. The order is
  kept across restarts and windows; removing a project keeps its files, session
  history and drafts, and adding the folder again restores it.
- BTW from the desktop composer reaches the leader as a user instruction in the
  same session instead of peer mail. It is injected at the next tool or model
  boundary, ambient notes cannot evict it, and a turn does not finish while one
  is pending (`btw.add` / `btw.get` protocol messages).
- TUI `icons = auto | nerd | ascii` (also `--icons` and `WSTACK_ICONS`) picks
  Nerd Font icons or plain glyphs of the same width for the status bar, input
  header and tool rows; `auto` uses Nerd icons only in terminals known to draw
  them.
- Desktop screens in the WebUI's style: the running turn is a live card (orb,
  elapsed time, the tool it runs or its last line of reasoning), a turn's
  activity summary shows status chips, Mission Control and the project
  overview open with KPI tiles, and the top bar shows a live-run chip and the
  application version. Motion animates only transform and opacity and stops
  under reduced motion.

### Changed

- Desktop conversations stay smooth while answers stream and while typing:
  completed blocks of a streaming answer keep their own Markdown parse and the
  block being written is plain text until it completes; Markdown re-parses only
  when its text changes; the composer repaints alone and the window catches up
  as an interruptible update; draft saves made during a save coalesce to the
  newest text (one native write per round trip instead of per keystroke).
- Reconnecting a stopped desktop conversation takes over the spare engine
  already booted in its working directory and resumes in it, instead of
  booting a whole engine; the conversation keeps its id, journal and graceful
  stop. Without a usable spare it boots its own engine as before.
  Opening a stopped conversation starts that spare at once, so the reconnect
  usually finds it ready; an unused spare stops itself after 20 minutes.
- Opening a desktop conversation no longer builds its collapsed run activity:
  a turn's tool calls and each call's input, output and overview are built when
  opened. A conversation measured in the app held 6,000 of these nodes while
  collapsed and took a 110 ms task to open.
- The SAGE memory list (desktop and WebUI) virtualizes from 40 memories instead
  of 100; a 100-memory list built about 1,500 nodes in a 50-70 ms task on open.
- Resuming a session answers as soon as the session is reopened, before the
  session-history broadcast; listing history through a just-started engine's
  session catalog no longer delays the desktop's reconnect.
- Desktop conversations open and resume faster: a journal page joins the
  streamed answer text it holds before reading it, so a long conversation no
  longer costs time growing with its length squared (800 turns: 0.8 s to 0.17 s).

### Fixed

- MCP stdio enforces its 4 MiB cap on each newline-delimited frame, not each
  chunk, and server names longer than 222 characters take the hashed manifest
  path so the temp filename stays under 255 bytes.
- Atomic writes hash an oversized basename prefix so the random temp suffix
  fits the filename limit, and retry delays above 2^31-1 ms no longer fire
  after 1 ms.
- Worktrees opened through a symlink or junction match their Git checkout, and
  a nested hold released out of order no longer removes a newer hold's marker.
- WrongTrace no longer releases a lock that another session claimed meanwhile.
- Fleet builds its director once under concurrent starts and drops a removed
  agent's pending status update.
- A WrongForge leader session closed during startup no longer starts or keeps a
  gateway, and an oversized gateway request gets a 413 reply.
- Plugin watch, HQ host, local LLM probe, git path decoding and `/commit`
  message timeouts settle their edge cases; registry tables are read by own key.
- Desktop, VibeUI, project surfaces and HQ ignore replies from a superseded
  request or session, always clear busy flags, and release their listeners and
  timers on unmount.
- The session API client refuses HTTP redirects; chronicle rejects a journal
  row whose stored event hash disagrees; SDD serializes session loads; goal
  skips checkpoints with malformed task statuses; requirement intake refuses
  record ids that alias store metadata; closing a Copilot login cancels its
  device-code wait.

## [1.7.7] — 2026-11-16

The desktop starts only the engines a restored workspace or settings need, and
provider discovery reuses a fresh cache for the current account instead of
discovering on every runtime start. Command redaction covers empty colon
values and single-quoted PowerShell values, token checks avoid object
conversion hooks, and piped stdin reports truncation exactly at its cap.

### Changed

- The desktop starts engines on demand: a restored project workspace starts
  that project's services and WrongStack or Appearance settings start the
  profile runtime, while Mission Control, the project list and activity start
  none. Cross-conversation up-arrow history loads only when project services
  are already running, and the launch language comes from the remembered
  display language until settings are opened.
- Backend provider discovery reuses a valid cache for the current account for
  up to five minutes instead of discovering on every runtime start; expired,
  malformed, future-dated or other-account entries still discover normally.

### Fixed

- Redact sensitive command arguments written with an empty colon value, and
  single-quoted PowerShell values, without swallowing the following public
  arguments.
- Sanitize errors and compare tokens without invoking object conversion
  hooks, and reject malformed Kanban token values as unauthorized.
- Read piped stdin exactly up to its cap: input ending on the cap is complete,
  one byte past it is reported as truncated.
- Avoid a second desktop draft clear racing the first, and resume autosave
  after a failed clear.
- Apply profile device-name rules to the bootstrap profile, keep environment
  port settings well formed, and clean up a bodyless handshake probe.

## [1.7.6] — 2026-11-16

TUI editing keys now go through Ink's own parser, so Home/End fire once and
editing holds up when a PTY or WebSocket splits escape sequences; paste stays
isolated in browser terminals. Locks, registries, caches, manifests and other
persisted files written with a byte order mark load, malformed JSON roots are
reported instead of crashing, and dependency audits parse Cargo workspaces,
wheel and sdist names, PEP 508 ranges and pubspec blocks.

### Fixed

- Read BOM-prefixed locks, registries, prompts, modes, model caches, plugin
  trust, sync and director state, queues, manifests, governance and endpoint
  metadata, Kanban history and plans; skip JSON `null`, primitives and
  non-object roots instead of crashing, and keep BOM-prefixed live locks.
- Report governance events stored as JSON `null` as store corruption, and fall
  back for out-of-range timestamps instead of throwing `RangeError`.
- Parse Cargo virtual workspace dependencies, wheel and sdist requirement
  names, pyproject PEP 508 ranges with commas, extras and markers, and
  pubspec dependencies at any indent, so dependency audits see real changes.
- Propagate the formatter's exit code when a format check fails.
- Validate VibeUI session tree branches and sequence numbers, and keep
  automation job credentials and environment names well formed on export.
- Leave TUI editing keys and Escape timing to Ink 8's parser, so Home/End no
  longer fire twice and editing does not depend on how a PTY or WebSocket
  splits escape sequences. Only F-key and SGR mouse reports are framed
  separately; paste bodies stay isolated and newline-only pastes no longer
  submit the draft. A headless Chromium/xterm.js suite and a real-PTY App
  scenario (`test:browser-terminal`) cover browser terminals.

## [1.7.5] — 2026-11-16

A hardening release. State, profiles, caches and manifests saved with a byte
order mark load again, and malformed JSON roots produce controlled errors.
Truncation, prompts and editor search keep Unicode boundaries and literal
replacement text, numeric options and durations are validated, and Windows
recovers from transient Microsoft Store PowerShell launch denials.

### Fixed

- Recover from transient Microsoft Store PowerShell launch denials that Bun
  reports as `EUNKNOWN`, using the existing bounded Windows retry budget.
- Read BOM-prefixed state, profiles, caches and toolchain manifests, and handle
  malformed JSON root values with controlled errors or documented fallbacks.
- Preserve literal replacement text and Unicode boundaries in prompts, evidence
  excerpts, output truncation and editor search ranges.
- Bound overflowing timers and validate numeric command options, durations,
  telemetry, quota windows and image counts.
- Keep stale authorization cancellation scoped to its own session, and report
  synchronous verifier launch failures as structured command results.
- Retain legal `..name` directories in flow traces and follow-up evidence while
  preserving outside-root and test-callee exclusions.

## [1.7.4] — 2026-11-15

A hardening release. Timeouts longer than about 24.8 days no longer fire after
1 ms, path guards follow symlinked folders and reject drive-relative and
traversing paths, user-named keys cannot reach object prototype members, and
malformed JSON or empty responses produce errors instead of crashes. ACP
releases sessions it refused, and lint gates recover from a failed probe.

### Fixed

- Clamp or chunk timer delays above the 32-bit `setTimeout` limit across the
  client, providers, coordination, Kanban, bench, WebUI, WrongTrace and Core,
  so long timeouts no longer fire after 1 ms.
- Resolve symlinked ancestors of paths that do not exist yet, and reject
  Windows drive-relative paths and traversing agent prompt ids, so path guards
  cannot be escaped through a missing leaf.
- Look up user-named sessions, skills, labels and suites without resolving
  `Object.prototype` members such as `toString` or `constructor`.
- Treat malformed JSON, a JSON `null` auth file and empty process lists or
  GitHub bodies as domain errors or documented fallbacks instead of crashes.
- Release ACP sessions created during a refused mode handshake or confirmed
  after the caller stopped waiting, without closing resumed sessions.
- Retry the linter probe after a failure and keep one failed gate-counter
  write from failing every later call.
- Reject tool runs whose abort signal fired before they started.

## [1.7.3] — 2026-11-15

After an update, nothing from the previous release keeps serving in the
background: a newer client asks Chronicle, Kanban, Session Catalog, SAGE and
mailbox daemons of an older release to stop and starts its own, and Windows
desktops retire engine hosts that earlier builds left running. Long timers stay
within platform limits, scoped grep globs keep their search root, and lookups
and paths reject inherited properties and escaping symlinks.

### Fixed

- Keep slash-containing grep globs relative to the requested search root and
  preserve grouped ACP configuration options when reloading saved sessions.
- Chunk long ACP, LSP, collaboration, verification, update and scan deadlines;
  keep long file-lock heartbeats within platform timer limits.
- Ignore inherited object properties in role, model, plugin, language and
  telemetry lookups, and stop recursive document-symbol cycles.
- Reject escaping checkpoint paths, vector-memory directory symlinks and static
  asset symlinks while retaining valid project-relative names.
- Replace Chronicle, Kanban, Session Catalog, SAGE and mailbox project daemons
  left by an older release: a newer client asks them to stop, starts its own
  and ends one that does not stop after three attempts. Daemons of the same or
  a newer release are reused; `WRONGSTACK_DAEMON_REPLACE_OLDER=0` turns this
  off.
- On Windows, retire unused release-build hosts and their orphaned engine
  processes while preserving development builds and other running desktops.
- Generate architecture evidence from the git index so unstaged changes in a
  shared checkout cannot alter the committed baselines and reports; verify
  unchanged Core API snapshots from the same index before refusing a commit.

[Older entries](CHANGELOG.history-015.md)
