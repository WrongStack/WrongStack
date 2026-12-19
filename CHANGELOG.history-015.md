# Changelog history — Volume 015: 1.7.2 to 1.2.1

[Current changelog](CHANGELOG.md) · [History index](docs/changelog-history.md)

## [1.7.2] — 2026-11-14

After an update, conversations no longer stay on the previous engine without
saying so: the desktop offers to restart the engine and move them onto the new
version. Terminal and browser-hosted TUIs pick portable glyphs, command pickers
fit small panes, and fleet, OAuth, ACP, timer and path-safety fixes close
races and containment gaps. This is the first release that 1.7.1 desktops can
install from the application.

### Added

- **Desktop engine restart.** When an updated application still uses a session
  host from an older build, a notice offers to move conversations onto the new
  engine. Restart requires confirmation, waits for graceful session shutdown,
  replaces the host and reloads application windows. On Unix, conversations
  that refuse to stop prevent replacement.
- **Browser terminal detection.** Recognize browser and webview terminal hosts,
  use portable glyphs and automatic graphics fallbacks, and retain explicit
  terminal, icon and graphics overrides.

### Changed

- **TUI command discovery.** Help, command and file pickers adapt to the available
  rows and columns, keep the focused result visible, expose measured keyboard
  controls in compact panes and preserve filenames in long paths. Help details
  scroll by wrapped display lines and reflow on resize.

### Fixed

- Serialize concurrent fleet spawn admission, budget-extension decisions and
  writes to the same file; disarm completed collaboration timeouts before
  asynchronous result processing.
- Cancel pending OAuth loopback retries on abort, normalize MCP redirect URIs
  consistently for registration and authorization, and reject malformed ACP
  request URLs without an unhandled exception.
- Keep mailbox receipts, quota labels, templates, command allowlists and scan
  report categories independent of inherited object properties. Preserve own
  `__proto__` data fields during HQ redaction.
- Clamp invalid LSP completion and location limits and wrap picker movement
  correctly for large negative offsets.
- Coalesce ACP leader model switches without dropping a newer session, discard
  superseded browser-watch starts, and reject dot-directory dead-code backup IDs.
- Keep long-running goal, MCP, endpoint, maintenance and notification timers
  within platform timeout limits, and cancel them cleanly on disposal.
- Ignore inherited lookup keys across client-facing labels, file references,
  activity maps and branch models; handle cyclic session-story ancestry safely.
- Validate client session responses before accepting them, serialize outbound
  requests before changing active subscriptions, and tolerate intake records
  disappearing during index recovery while surfacing corrupt JSON and invalid IDs.
- Preserve disabled empty project scripts and refresh ACP regression fixtures
  for shell quoting and stale-session cleanup.
- Recognize JetBrains, Coder and Cloud9 terminals, retain truecolor graphics in
  browser terminals and allow the width-safe icon profile to be selected explicitly.

### Security

- Preserve containment checks after zero-line patch hunks and normalize template
  output paths before applying protected-file rules.
- Bound repeated globstar patterns and validate process-watch regular expressions
  before matching; quote ACP delete and move paths with POSIX shell escaping.

## [1.7.1] — 2026-11-14

Desktop updates gain version-bound signatures and an in-app update notice.
This is the first release with the updater public key: upgrade older desktop
installations manually once, then later signed releases can install from the
application. Session replay, streaming, file recovery and lifecycle fixes make
long-running work safer.

### Added

- **Desktop update notices.** Packaged desktop builds check for a newer stable
  release at launch and every six hours. Appearance settings can disable checks
  or run one manually, and Later dismisses the offered version. The notice
  links to the release download when no signed update is available; Windows
  and macOS offer Install & restart for verified updater packages. Desktop CI
  signs packages with their version, and release publication verifies all four
  Windows/macOS targets before publishing `latest.json`.
  Restarting the application leaves the session host and conversations running.

### Fixed

- Session rewind resolves relative file paths against the project and refuses
  symlink or junction targets outside it. Replay-log compaction updates its
  cache only after the disk write succeeds, and a zero-entry budget retains
  no entries. Archived session catalog summaries now report cold storage.
- WebUI stream buffers are scoped to their session and cleared before context
  resets or replay, so old chunks cannot reappear in another conversation.
  Rewind rebuilds tool-message indexes, and file-cache resets fence late reads.
- Failed batch-delete rollback preserves files left in staging instead of
  deleting the remaining recovery copy. Analytics JSON decodes UTF-8 after
  collecting its byte chunks, and intake routes decode identifiers consistently.
- Empty-session cleanup preserves sessions when protection lookup fails and
  catches scheduled-sweep errors. A browser manager stays busy while opening a
  context, and terminal writes release the host session lock before blocked I/O.
- Fallback profile and provider management refuse prototype-related names;
  CLI export rejects a missing output path, and test teardown recognizes an
  already-exited server.
- Brain risk lookups ignore inherited object properties, and a delegated human
  decision honors the configured terminal policy, including deny-all.

## [1.7.0] — 2026-11-14

Conversations are easier to find and workspaces handle larger projects. Desktop
tabs take their names from your first prompt, Code Atlas loads large graphs in
consistent chunks, and the WebUI manages plugins from Settings. Chronicle
reuses its query counts, and VibeUI improves keyboard navigation, dialog focus
and narrow-screen layouts.

### Added

- **Desktop conversation names.** An unnamed agent conversation takes its
  title from the first meaningful prompt. Double-click a tab or press F2 to
  rename it. Long titles are bounded and ellipsized, with the full name in the
  tooltip; legacy unnamed conversations recover a title from their journals.
- **Plugin management in WebUI Settings → Context.** Add or remove a plugin,
  inspect configured plugins and browse official names through the engine's
  `/plugin` command. Changes back up and update the profile configuration;
  the command reports whether an engine restart is needed. Adding a name
  registers the plugin without running a package manager.
- **Large Code Atlas graph transfers.** The shared desktop/WebUI loader
  assembles immutable graph snapshots in bounded chunks, preserving nodes,
  edges and enrichment. It retries an expired snapshot once and gives
  scope-narrowing guidance for graphs above the transfer budget. Older engines
  still return ordinary graphs; update both engine and desktop for chunked
  transfer. See the [transport contract](docs/codemap-transfer.md).

### Changed

- **Chronicle refreshes reuse facet counts.** Counts are cached per database
  and query; subsequent requests scan only appended rows, including backdated
  events. Retention or compaction triggers a recount. Batch scans continue
  from the last key instead of repeatedly skipping earlier rows.
- VibeUI refines its welcome screen, composer, sidebar and narrow-screen
  layout. File mentions support arrow keys, Enter, Tab and Escape, and model
  search resets when reopened without interfering with composed text input.
- Desktop updates prune project-service journals belonging to builds with no
  running host, preserving the conversation store and live builds.

### Fixed

- Desktop automatic continuation counts down only while its suggestions are
  expanded and fully visible in a visible window. Reviewing a suggestion,
  typing or sending a message cancels that pending continuation.
- Desktop cache-hit percentages use prompt usage from the same response and
  stay within 100%. Session token labels switch to millions at the rounding
  boundary, and branch menus open above the desktop status bar with the
  shared surface colors.
- VibeUI dialogs restore focus to their opener or the composer, and empty
  conversations stay at the top instead of scrolling past the welcome screen.
- File-reference search applies its collection budget to matching paths, so
  files beyond the first unfiltered batch remain discoverable within the
  directory-walk budget.
- Idle-timeout extensions update the idle budget instead of the total timeout.
- Auto-review teardown clears pending timers; disposed plugin watchers and
  shadow managers cannot schedule new work; Telegram unregisters its
  notification channel; and an HQ bind failure cleans up background services.
- Windows source builds and related build helpers can launch a `bun.cmd`
  shim instead of failing before the child process starts.

## [1.6.3] — 2026-11-14

Projects keep their decisions. Agents can propose an architecture decision and
only your review makes it binding, so later sessions and ACP agents work inside
choices you already made. Design gains fourteen new kits with real material:
font classes, photo treatment and an open-licensed photo library. Session tree
rewinds respect branches, and plugin reload validates before it replaces
anything.

### Added

- **Architecture decisions.** Each project keeps a revisioned registry of
  decisions. Agents propose one with the `architecture_decisions` tool; you
  accept, reject or retire the exact revision you read, with a reason, from the
  ADRs panel in the WebUI workspace dock or with `/adr` in the TUI, WebUI and
  desktop. Accepted decisions reach agents and ACP sessions as context, can
  declare compliance checks, and export or import as JSON.
- **Fourteen new design kits:** almanac, atelier, cobalt, darkroom, dusk,
  formwork, furrow, kiln, overprint, riso, terrazzo, vellum, wayfind and
  werkstatt. Every kit now records its material, axes, posture and photo
  treatment.
- **An open-licensed photo library for designs.** Design picks Wikimedia
  Commons photographs (CC0, public domain, CC BY, CC BY-SA) that fit the brief
  and the kit, and writes the credits into the page.
- **Design evaluation.** Canonical briefs and a six-axis rubric combine the
  token check, the rendered layout inspection and a two-viewport visual review
  into one score.

### Changed

- Design verify and inspect rules cover the new kit material, and the design
  tool, `/design`, the WebUI gallery and the desktop Design Studio show it.
- The VibeUI frame reducer is split into one reducer per frame type.

### Fixed

- In a branched session, rewind, redo and truncate cut only the active branch,
  refuse a cut that would remove other branches before any file is reverted,
  and keep fork snapshots through the next compaction.
- Plugin reload checks the new module first, waits for running tool calls and
  restores the previous plugin if activation fails. Trust hashing includes
  local dependencies reached through relative imports.
- The code index client keeps its watch lease through refusals and outages and
  polls at the interval the daemon asks for.
- A repository `adversary.md` can only add watched tools and block rules, and
  agents can no longer rewrite or delete it.
- Chimera re-review carries the fresh fix diffs instead of stale pre-fix
  context.
- The mailbox client waits for a live but slow owner instead of starting a
  rival server (EBUSY on Windows).
- WebUI: newer keystrokes abort a stale completion, Git discard restores per
  path, and leaving a tab no longer aborts the resume of another session.
- Desktop: a replaced project runtime rewinds its stream, and file tree reads
  never overwrite newer state.

## [1.6.2] — 2026-11-13

The desktop app stops making you wait. A conversation opens or resumes on an
engine that has already booted, settings and the last project start while the
window comes up, and stopping a conversation closes its journals instead of
killing the engine. Chronicle opens without reading its whole journal, and a
round of screen fixes brings the desktop closer to the WebUI.

### Changed

- **Conversations open on a booted engine.** Thirty seconds after a
  conversation opens, the desktop session host boots one spare engine for that
  working directory. The next conversation there — new, resumed or forked —
  takes it instead of waiting for a whole engine boot. An unclaimed spare stops
  by itself after 20 minutes, and a spare the host no longer needs is asked to
  stop gracefully.
- **Stopping a conversation ends its journals.** The host asks the engine to
  shut down through a stop file and stops it hard only if it is still running
  after 12 seconds. Every journal gets its `session_end`, so a stopped
  conversation no longer looks crashed on the next launch. Meanwhile the
  conversation shows as stopping.
- **Settings and the last project are ready sooner.** At launch the project the
  saved layout returns to and the settings engine start in the background, and
  a starting page appears as soon as its engine is ready.
- **Chronicle opens without reading its whole journal.** The unfiltered view
  reads its page through the `occurred_at` index and counts the rest instead of
  decoding every event.
- **Analytics in the desktop** shows the project's live sessions and their
  agents instead of the project engine's own, always empty, usage and event
  sections.
- **An empty conversation opens at its top**, and offers DESIGN.md synthesis in
  one line, as Design Studio does.

### Fixed

- The shared shutdown also closes the session the root agent booted with after
  a resume moved the leader role to another session.
- Session history lists hide journals that were never written.
- Plan quota is named and marked in the rail while its settings engine starts.
- VibeUI quotes `/tree` branch names and ids so names with spaces survive the
  command tokenizer.

## [1.6.1] — 2026-11-13

The desktop app catches up with the WebUI. A project journal stops growing by
gigabytes, a project opens without replaying its whole history, and an engine
boots without starting a process for every language server and linter. The
conversation screen gets the WebUI's quieter message actions, one tab strip and
a tidier composer.

### Changed

- **Desktop journals stay small.** Repeated `sessions.status_update` and Kanban
  supervisor snapshots are throttled and deduplicated before they reach the
  journal. A project or profile journal is read from its last 32 MiB, with a
  small seed file keeping the session start, model and provider state that a
  windowed read would otherwise lose.
- **Faster engine boot.** On Windows a language server or linter command is
  found by scanning `PATH` instead of starting `where.exe` for each one, and
  the lint gate probes its linter only when it first runs. On the
  maintainer's machine an engine became ready in 6.5–10 s instead of 14–44 s.
- **Files opens from the last listing.** While no file change has been seen,
  opening Files again reuses the project tree it read last and only refreshes
  the Git status.
- **Desktop conversation screen.** Message actions are quiet icons that appear
  on hover, bold text keeps its size, the composer fold is a corner tab,
  conversation and view tabs share one strip, Files and Changes are listed
  once, the composer's controls keep one row while there is room, and a Mission
  Control card is one row.
- **Desktop recovery.** A pending answer is recovered after a restart,
  interrupted runs are marked as such, and report navigation is retained.
- **Session tree.** `/tree fold` takes `--note` and `--keep-open`, a non-root
  branch offers "Fold insights into <parent>", and the WebUI offers "Branch
  from here" on finished answers as well as prompts.
- **Chimera review.** Docs- and comment-only auto-reviews are pre-screened
  without model tokens, review snapshots survive restarts, and review bundles
  carry line diffs, callers of changed exports and paired test status.
- **TypeScript plugins** fall back to loading their local module closure under
  Node, and the TUI clears Kitty graphics on `/clear` and on exit.
- **Design tools** keep each run's inspect and compare snapshots.

### Fixed

- PDF page ranges are clamped to the page count before the per-read cap is
  checked.
- Quoted `/tree` arguments unescape double backslashes.
- HQ keeps full machine identity keys when the roster is saved.
- Goal phase names and verify output no longer split UTF-16 surrogate pairs.
- The session catalog handshake ignores errors from a stale socket.
- Plugin semver ranges accept wildcards and `0.0.x`.
- Tool-input elision never grows the input it is shortening.
- A WrongIndex service that is shutting down counts as unavailable.
- The HTTP mailbox enforces its subject and body length limits on raw input.

## [1.6.0] — 2026-11-12

Conversations branch: `/tree` forks, switches and folds branches inside one
session, each with its own workspace snapshot. Plugins can draw panels and
status chips (`/panel`), the terminal previews images (`/image`), and the
context tools show where tokens and money go. The desktop app gets the Design
Studio flow, and the terminal UI keeps up with you: a typed character echoes in
about 15 ms instead of over 100 ms.

### Added

- **Session tree (`/tree`).** Branch a conversation from its head or from an
  earlier prompt, switch between branches (each restores its own
  content-addressed workspace snapshot unless you pass `--keep-files`), and
  fold a branch back as a bounded, secret-scrubbed summary. Branches live in
  the same session log and work in the CLI, TUI, ACP and WebUI.
- **Plugin panels and status chips (`/panel`).** Plugins register declarative
  panels and status-bar chips through `api.ui`; the TUI opens them in an
  overlay and headless surfaces print them as text or JSON. TypeScript plugins
  reload live, and an adversary-mode plugin is bundled.
- **Inline image preview (`/image`).** A workspace PNG, JPEG, GIF or WebP opens
  in the TUI through the terminal's graphics protocol; `--info` prints its
  type, size and dimensions.
- **Context X-Ray and price-aware compaction.** The context view breaks a
  request down by what fills it, Chronicle records the token cost of a
  session, and compaction can cap the context below a model's price cliff.
- **Design DNA.** A multi-page crawler and a DESIGN.md engine, with a WebUI
  launcher; on the desktop, Design Studio runs the flow end to end.
- **Desktop.** Design Studio, recovery from a failed render, font settings and
  a hardened host.
- **Chimera review.** More claim kinds, token usage per subagent, and a
  reviewer policy.
- **WrongIndex** publishes index metadata, guards its owner lock, and passes
  MCP `_meta` through.

### Changed

- **A faster terminal UI.** Measured on a 120x40 terminal with a 40-turn
  history and a ~250 tok/s stream: key echo p50 went from 115 ms to 16 ms idle
  and from 134 ms to 33 ms while streaming, the App re-rendered 27 times
  instead of 203 during a 10 s stream, the stream paints at 20 fps instead of
  10, and the bytes written fell from 1.08 MB to 164 KB. The live assistant
  tail, the streaming tool tail and the activity counters left the root
  reducer, so a stream flush redraws only what shows them. Ink's frame ceiling
  rose from 10 to 30 fps (15 under the frugal profile), and on Windows a frame
  writes only the rows that changed.
- **Ink keeps its tokenization caches across frames.** Ink built a new cache
  for every frame, so unchanged text (the sidebar, the status bar, the visible
  history) was tokenized again on each one. A patch makes the caches
  process-wide and bounded; CPU for the same streaming workload fell from
  4344 ms to 3229 ms on average. A test fails if the patch stops applying, and
  the row differ is checked against a real Windows pseudo console.
- **ACP SDK 2.5.0.** The upgrade is additive: `systemPrompt` on session
  new/load/resume and its capability types are now stable.
- **Sharper system prompts** for the quick, lite, standard, pro and scout
  variants.

### Fixed

- **`grep -n` output is no longer flagged as a Telegram bot token.** The
  secret scanner's rule took any digits, a colon and 20 or more characters,
  so a line such as `118:SOME_LONG_IDENTIFIER` was reported and redacted,
  interrupting automated runs and prompting a needless token revocation
  (#443). It now takes the real shape: a 6–12 digit bot ID, a colon and
  exactly 35 secret characters.
- **Hardening across packages:** truncation no longer splits a surrogate
  pair, config writes are locked, and several permission checks and parsers
  were tightened.

## [1.5.6] — 2026-11-10

Editors connected over ACP get WrongStack's slash commands, and an ACP or
WrongForge leader now receives only the conversation instead of WrongStack's
prompt scaffolding glued to your message. The session story charts what such a
leader really holds, approved ACP file access is bound to the file it was
approved for, a modern MCP server that starts slowly connects, and WrongForge
can lead desktop and WebUI conversations.

### Added

- **WrongForge leads desktop and WebUI conversations.** The WrongForge leader
  lived only in the CLI, so a profile whose provider was `wrongforge` made the
  desktop engine exit at boot with "needs an explicit family" and the model
  pickers never offered it. The engine behind desktop and WebUI now registers
  it beside the ACP leader, lists the models WrongForge serves, and lets an
  in-flight WrongForge task's cancellation finish on shutdown.

- **Slash commands in editors over ACP.** `wstack acp` announces WrongStack's
  slash commands to the editor (`available_commands_update`), so they appear in
  its `/` menu, and runs one when a prompt starts with it: `/git status` answers
  with the command's output, and a command that prepares a task runs it as the
  next turn. Every command that does more than read asks through the
  editor's permission prompt first, since a prompt can be model-written; the
  exchange stays in the conversation for replay and for the model's next turn.
  The fleet commands are not offered over ACP.

### Fixed

- **An ACP agent's approved file access cannot be redirected by a symlink
  swapped in afterwards.** A read outside the project now opens the approved
  target and is refused unless the path still resolves to itself and names
  the same file once it was read; a write re-checks its directory before the
  rename and reports a target that changed under it.
- **The session story shows an ACP leader's real context.** An ACP agent gets
  only the user's message and runs its own system prompt and tools, but the
  story charted the layout of the request WrongStack composed and never sent
  (system prompt, tool schemas, memory blocks, cache lanes) next to the agent's
  usage. On a route that keeps its own context the point now carries only what
  the agent reported: its context fill and window, and the turn's cache reads
  and writes.
- **An ACP or WrongForge leader no longer receives WrongStack's prompt
  scaffolding as part of your message.** The live-context tail (plan,
  glossary, completed-work ledger, mission anchor, continuity, memory
  evidence) and the request middleware's blocks rode the trailing user
  message, which these providers forward to the agent, so the agent read them
  as if you had typed them. Their requests now carry the conversation plus two
  deliberate additions: mail delivered to the leader and the next-steps gate
  that makes the agent offer suggestions. The system prompt and tool schemas
  are no longer composed into these requests, and the request middleware
  (memory recall, skill blocks, plugin middleware) does not run for them. The
  story draws such a turn as the agent's context fill rather than its
  turn-long spend, which sums every model call the agent made.
- **A modern MCP server that starts slowly over stdio connects.** When
  `server/discover` had no answer within a second the client gave up on it and
  sent the legacy `initialize`, so a modern-only server launched through `npx`
  or `uvx` failed with "initialize failed: Method not found" once its late
  discovery answer was thrown away. Discovery now keeps waiting while
  `initialize` goes out, and whichever handshake answers properly decides;
  legacy servers connect as quickly as before.
- **`pwsh` survives the other form of a transient Windows spawn denial.** A
  Store PowerShell launch that is briefly denied sometimes reports
  "spawn Unknown system error -1073283067" instead of EPERM, and the tool
  failed with "spawn failed" where a moment later the command would have run.
  It is now retried the same way.
- **Browser sign-in keeps its callback listener on a busy machine.** The
  listener asks the OS for any free port, and one failed attempt there sent
  ChatGPT, OpenRouter and Antigravity sign-in to manual code entry with "Could
  not start the callback listener". It now asks again a few times first.

## [1.5.5] — 2026-11-09

ACP file permissions follow the real target outside the project, ordinary edits
inside a linked project keep their original path, and the macOS installer build
reads the signed engine’s entitlements correctly. Installed ACP agents get
their own runtime settings and a visible identity on every surface.

### Added

- **Per-agent ACP runtime settings.** An installed ACP agent's own config
  options (model, mode, effort, …) are read over ACP and can be saved per
  agent and per session from the CLI, the WebUI, VibeUI, HQ and the desktop;
  a running ACP subagent applies them before its next turn.
- **ACP agents keep their identity on every surface.** Model and subagent
  pickers list installed agents under `acp` with a filter for coding agents,
  and worker cards, transcripts, the Office and topology views and the
  terminal monitors badge them as ACP agents.
- **Local compatibility launchers** for agents that send a whole shell line as
  `terminal/create.command`, MCP clients without modern discovery, and
  `pi-acp` on Windows (`scripts/acp-shell-compat.mjs`,
  `scripts/acp-mcp-legacy.mjs`, `scripts/pi-acp-rpc-launch.mjs`).

### Fixed

- **ACP file access outside the project is decided on the real target.** When
  an ACP agent's read or write leaves the project, through its spelling or a
  symlinked file or directory inside it, the permission policy is asked about
  the path it really leads to and the file server then opens exactly that
  path. A write through an in-project link to agent state no longer passes as
  an in-project write.
- **Ordinary ACP edits inside a linked project keep their original path.** Only
  paths that leave the project are replaced with their resolved target for
  permission checks. A symlinked project root, such as `/var` on macOS, or a
  Windows short path no longer makes an ordinary in-project write look like
  an outside-project write.
- **The macOS installer build reads engine entitlements before parsing them.**
  Python’s plist reader can seek its input, which a pipe does not support. The
  release check now reads the signed entitlement bytes first, so a correctly
  signed engine is not rejected as missing `allow-jit`. The entitlement and
  engine boot checks remain required.
- **Kanban refuses malformed input at its boundaries:** duplicate board
  requirements, metric and check identities, retention durations, contract
  task prefixes, requirement scopes and manual task-graph dependencies.

## [1.5.4] — 2026-11-09

WrongStack becomes an ACP agent any editor can install: it starts and offers a
login on a fresh machine, editors pick its model from their own model picker,
and its errors follow the ACP error codes. ACP agents WrongStack drives reach
files outside the project as its own tools do. The desktop and the WebUI run
eternal autonomy, `/permissions` and `/plugin`, and the macOS desktop engine
boots again.

### Added

- **Pick the model from the editor when WrongStack runs as an ACP agent.** Each `wstack acp` session now carries a `model` config option with `category: "model"`, which ACP clients that support session config options show as their model selector. It lists the same models as `/model` (providers with a usable credential, their catalog models, grouped by provider, minus the providers and models switched off in settings), with the session's model selected. A choice applies from the next prompt, built the way `/model` builds a provider; a model whose provider cannot be built fails that prompt with the reason instead of quietly running on the old one. The choice is saved with the session and survives `session/load` while the model is still offered, and it never changes the default model in your config. For embedders, `ProtocolHandlerOptions.sessionConfigOptions` adds options when a session opens, config values may be grouped, and `makeACPServerAgentTurn` takes `applyConfigOptions` to apply the selection before each turn.

- **Eternal autonomy runs in the desktop and the WebUI.** Choosing *Eternal* or *Eternal, parallel* in the desktop, `wstack webui` or `wstack --webui` used to save the preference and run nothing: only the CLI's REPL and TUI drove the eternal engine. Both WebUI hosts now run the loop for the conversation that switches, and every iteration goes through the same path as a typed message (run lock, transcript, journal), so a message typed meanwhile waits its turn. The switch is refused, with the reason, when the project has no goal, the goal is completed or another conversation already runs it; as in the CLI it turns on that conversation's YOLO. The conversation returns to `auto` when the goal is done and to `off` when its run is stopped. Hosts that drive the loop advertise `autonomy.eternal-loop`, which the desktop already required before offering the two modes.
- **`/permissions` and `/plugin` run in the desktop and the WebUI.** Both are now shared commands, so the desktop engine, `wstack webui` and `wstack --webui` run the same ones as the CLI. `/permissions` lists the permission rules in check order, explains why a call is decided as it is, and adds or removes allow and deny rules for the conversation that asks (they are saved with that session and never written to a config). `/plugin` installs, removes, enables, disables and lists plugins, shows the official ones, and sets per-plugin trust and model; it backs the profile config up before each write and applies the change to the running engine. Plugin code loads when the engine starts, so a change that needs it says to restart. The desktop composer lists both as engine commands.
- **Plugins and permission rules in the desktop.** Settings > Capabilities gains a plugin installer: register a plugin by its official alias or package name, remove one, and list the configured and the official plugins. It runs `/plugin`, so the profile config is backed up before each write, and it never runs a package manager. The composer's options menu gains *Permission rules*: the allow and deny rules of the open conversation, with a form to add one, removal by number and clearing. They are saved with that conversation and written to no config.

### Fixed

- **ACP agents can read and write files outside the project when WrongStack's own tools may.** An ACP agent driven by WrongStack (an `acp/claude-code` leader, a fleet worker, ensemble) sends its file reads and writes back to WrongStack, which refused every absolute path outside the project root with `path is outside the project root` (shown by the agent as an "IO Error"), even for its own settings or a temp file, and even though WrongStack's own `read` would open the same path. The ACP file server now follows the host's `features.allowOutsideProjectRoot` policy (open unless `tools.restrictToProjectRoot` is set), for the leader and for workers. Every read that leaves the project, by its path or through a symlink, is put to the session's permission rules as a read, so the credential and agent-state guards of WrongStack's own `read` apply (a fleet worker is refused `~/.ssh` or `~/.aws`, a leader asks); writes pass those rules as before. Outside access is only opened behind WrongStack's permission bridge, a config that cannot be read keeps the old project-only limit, and `wstack acp probe` / `bench` stay project-only.
- **The ACP agent no longer answers ordinary errors with the login code.** ACP reserves `-32000` for "authentication required", and clients, WrongStack's own ACP client among them, turn it into a login prompt. `wstack acp` also used it for an unknown session, a full session table, a session busy with a prompt and a request sent before `initialize`. Those now get the codes the ACP error reference names: `-32002` with `data.sessionId` for an unknown session, `-32600` before `initialize`, `-32601` for the unstable `providers/set` and `mcp/message` it does not advertise, and `-31001` / `-31002` (outside the reserved ranges) for the session limit and a busy session. Closing an unknown session now succeeds, as the spec defines closing to be idempotent; an empty `session/list` cursor is accepted; and a client MCP server that names one environment variable twice is skipped with the reason instead of starting with whichever value came last.
- **Editors can install WrongStack as an ACP agent and log in from the editor.** `wstack acp` exited 1 before answering `initialize` when no model provider was configured, so an editor launching it on a fresh machine (as an ACP registry install does) saw a dead process instead of a login prompt; and clients that did not announce `auth.terminal`, the ACP registry's own check among them, were offered no auth method at all. The agent now always starts and always advertises a `wrongstack-config` login; clients that support terminal login (`auth.terminal`, or the older `_meta["terminal-auth"]`) also get `wrongstack-auth`, which runs `wstack acp auth` in the editor's terminal. Until a provider exists, `authenticate` and every `session/new`, `load`, `resume` and `fork` answer `auth_required`; the saved configuration is re-read on each, so logging in takes effect without restarting the agent. `authenticate` no longer reports success unconditionally. Along the way `agentInfo.version` reports the release version instead of `dev` in the standalone binary, `initialize` no longer carries `modes` and `configOptions` (they belong to session responses), `current_mode_update` loses its non-standard `modeId` duplicate, and nothing is sent for a new or forked session before the response that gives the client its id.
- **Release downloads survive a passing CDN error.** `wstack update`, the background self-update, `wstack desktop install` and the other release downloads gave up on the first `504` from GitHub's release CDN, which large executables and their checksum files hit now and then (#438, #439). A download now retries a 5xx, 408 or 429 reply and a dropped connection three times with growing pauses (honouring `Retry-After` up to 30 seconds) within the same time limit; a 404, an oversized asset or the caller's own abort still ends it at once, and a final failure still reads `download <url> responded <status>`.
- **A spent daily limit closes the whole provider.** A 429 that said the daily token or request limit was reached (`daily token limit`, `tokens per day (TPD)`, `limit exceeded for today`) was read as a passing rate limit: only the model that answered was parked, so the fallback chain tried every other model of the same provider in turn, and the run was resumed as recoverable (#424). Those messages now count as an exhausted quota, which parks the provider for the quota cooldown (only that model when the message names it), and a run that ends on it is not resumed automatically. Per-minute and per-hour limits stay transient.
- **The macOS desktop engine boots.** Tauri signs the bundled engine with the hardened runtime, and without the `allow-jit` entitlement macOS refused JavaScriptCore its JIT memory; JSC then turns `SharedArrayBuffer` off and the engine died at start with `SharedArrayBuffer is not defined`, leaving every project on "WrongStack engine exited" (#440). The app is now signed with `src-tauri/Entitlements.plist` (Bun's entitlement set for compiled executables, without `allow-dyld-environment-variables`), and the macOS installer build checks the engine's entitlements and boots it from inside the app before it attaches the installer.

## [1.5.3] — 2026-11-08

The desktop catches up on the rest of what the CLI host does: every worker
gets its agent tab, the fleet gauge and a new-release notice appear, an ACP
agent can lead a conversation, and the engine records file authors, journal
categories and OTLP metrics as the CLI does. A configured exec sandbox is now
enforced in every host.

### Added

- **The desktop tells you when a newer WrongStack is out.** The desktop engine checks GitHub releases once a day (sharing the CLI's update cache) and a conversation shows, once, which version is available and how to get it: `wstack desktop update` or the installer from the releases page. `/tuneup` in the desktop reports it as well.
- **Fleet gauge in the desktop.** Beside a conversation's agent tabs the desktop shows how many workers run against the concurrency ceiling and how many spawns the fleet budget has left, as the WebUI's fleet summary does. The desktop engine now sends `fleet.concurrency_update`, from the same code the CLI-hosted WebUI uses.

### Fixed

- **Commit safety knows the desktop's edits.** The desktop engine records which agent wrote which file, as the CLI does, so commit safety can attribute a file the desktop's leader created or edited. Both hosts now share that recording.
- **The desktop's prompt journal records delegations and questions.** The desktop engine journaled only what the user typed; clarify questions, delegations and autonomous continues, which the CLI records, were missing. Both hosts now use one recorder.
- **OTLP metrics from the desktop and the standalone WebUI.** With `observability` metrics export on, the standalone engine started the exporter but gave it no metrics to send. It now feeds a bounded metrics sink from its events, as the CLI does; traces were already exported.
- **No phantom remove button for the ACP leader.** Provider settings in the desktop and the WebUI listed `acp` as a saved connection with "no key" and a Remove connection button that had nothing to remove. It is now marked as provided by the host, without key or remove controls.
- **Every subagent gets an agent tab in the desktop.** A conversation's tabs listed only the subagents that had streamed transcript messages, so workers the fleet roster knew from their lifecycle events never appeared beside the leader. Each one now has its tab, with its transcript or, failing that, its output so far.
- **`tools.sandbox` is enforced.** The exec sandbox policy in `config.tools.sandbox` was declared in the wrong config block and never handed to the sandbox, so a configured mode or tier changed nothing. The CLI and the WebUI/desktop engine now apply it when they register their tools.
- **ACP agents lead desktop conversations.** A profile whose provider is `acp` (for example after `/model acp/claude-code` in the CLI) made the desktop engine exit at boot. The engine now registers the ACP leader as the CLI does: `acp` appears in the model pickers, switching to it works, tool approvals reach the conversation's tab, and the agent sessions close when the engine shuts down.
- **Updating the desktop on Windows no longer stops at "wrongstack-engine.exe is in use".** The session host keeps running after the window closes, and it started its engines from the installed `wrongstack-engine.exe`, which Windows will not let an installer replace. Engines now run from a private copy beside the host's own, so an update replaces the bundled engine while sessions stay alive. For engines started by 1.5.2 and earlier hosts, the installer asks to close the installed engine as it does the application. Copies left by exited hosts, including those of earlier builds, are removed when a new host starts, instead of accumulating in the data folder.

## [1.5.2] — 2026-11-08

The desktop engine now does what the CLI host does. Desktop v2's pages were
complete, but the engine behind them skipped work only the CLI started:
history was never recorded, plugins and hooks never ran, and several tools
were missing. Both hosts now share that setup.

### Added

- **Desktop features from the WebUI.** A notification center behind the bell (history, type filter, unread, mark read, clear); a Tool calls card in Usage with per-tool calls, outcomes and timing for the conversation and totals across the project; replacing a saved API key in place; terminating all of a conversation's processes; a sandbox status chip; a refine countdown for review-on-submit (default 3 s) and the enhance delay as a profile setting.
- **Larger desktop text.** Text size goes up to 200%, and Ctrl/⌘ with +, − and 0 change and reset it.

### Changed

- **Installing WrongMemory makes it SAGE's memory service.** `wstack sage service install` now sets `Sage.service.mode` to `wrongmemory` in the active profile when the profile has not chosen a mode, so one WrongMemory daemon serves every project instead of a SAGE server per project. A mode the profile already sets, `local` included, is kept, and `--keep-mode` leaves the config alone. Projects are registered on first use; `wstack sage service use wrongmemory --yes` in a project still backs its store up and hands it over at once. The choice is made at install time rather than by detecting WrongMemory on every start, which would register any project (test runs included) with the machine's daemon.

### Fixed

- **Session Story in the desktop.** Desktop conversations are recorded in Chronicle, so Context window over time, Models, Tools and Files fill in. Conversations from earlier builds were never recorded and stay empty.
- **Plugins and hooks in the desktop.** The desktop engine loads the same plugins as the CLI (injection-shield, secret-scanner, dep-guard, error-lens, context-pins and the rest) with the same enable switches, and runs `config.hooks`, policy hooks included. The plugin toggles take effect after an engine restart.
- **Desktop tools and prompt.** `llm`, `council`, `image_generate`, `jev` and `jev_status` are registered in the desktop engine, and its system prompt carries the same autonomy, session plan, WrongTrace, Atlas and glossary sections as the CLI's. `tools.disabledTools` now applies to `llm`, `council` and `image_generate` in every host. Eternal autonomy is greyed out in the desktop with an explanation: only the CLI's REPL and TUI run the eternal loop.
- **Subagents, HQ and dependency audits in the desktop.** The desktop engine records worker transcripts, so agent tabs fill while workers run and come back when a conversation is reopened. It registers with HQ per conversation, so HQ and mobile can steer, interrupt, approve and spawn for desktop sessions (run-command stays refused). Editing a package manifest triggers the tech-stack audit, as in the CLI.
- **Release pipeline.** The desktop installer build retries when a bundler tool download from GitHub returns a 5xx, and the coverage lock's process probe is covered on every OS, so the Linux release gate measures the same lines as Windows.

## [1.5.1] — 2026-11-08

WrongStack Desktop gets a command-line way in: `wstack desktop` opens,
installs and updates it, and every release now carries the desktop
installers for all six platforms.

### Added

- **`wstack desktop`.** Opens the installed WrongStack Desktop, or this checkout's portable build, and refuses a copy whose engine is not beside the application, so the app and its engine are never launched apart. `wstack desktop install` and `wstack desktop update` download this platform's installer for the CLI's release (or `--version <x>`), verify it against `DESKTOP-SHA256SUMS`, and run it on Windows (`--silent` for an unattended install), open the disk image on macOS, or print the `sudo apt install` / `sudo dnf install` command on Linux. `wstack desktop path` prints the application and engine paths for shortcuts and scripts.

### Fixed

- **Desktop installers on the release.** The Linux installer check refused packages that carried the engine correctly (`dpkg-deb` lists `usr/bin/...` without `./`, and `grep -q` in a pipe tripped `pipefail`), which kept every desktop installer off the 1.5.0 release; the check now reads each listing whole and prints it. The release's `DESKTOP-SHA256SUMS` drops the binary-mode marker Windows runners write, which would have refused the attach step. The 1.5.0 installers were attached afterwards.
- **Linux test portability.** The `source-map-js` advisory guard follows the dependency that still installs it after jsdom 31 dropped `css-tree`, and the ancestor-casing check expects distinct project ids on a case-sensitive file system.

## [1.5.0] — 2026-11-07

Desktop v2 catches up with the WebUI: it renders the WebUI's own project
surfaces through a shared package, closes the remaining feature gaps and shows
every screen in the seven display languages the WebUI ships. The TUI's slash
commands now run on the engine, so the desktop composer and the WebUI chat can
run `/git`, `/commit`, `/spawn`, `/acp`, `/tuneup` and the skill and prompt
libraries. WrongMemory reaches Linux and macOS and binds a linked worktree to
its own checkout.

### Added

- **Desktop installers for every platform.** WrongStack Desktop ships as one download per platform with the engine bundled inside: a per-user Windows `setup.exe` (x64, arm64), a macOS `.dmg` (Apple silicon, Intel) and Linux `.deb` / `.rpm` packages (x64, arm64). `.github/workflows/desktop.yml` builds them natively on each OS and refuses an installer that does not carry the engine; the release attaches them with `DESKTOP-SHA256SUMS` and build-provenance attestations. Previously the desktop was a Windows-only folder of two executables that had to stay side by side. On macOS and Linux the app keeps its data in the platform's per-user data directory, and stopping a session also stops the tools its engine started.
- **Shared project surfaces.** `@wrongstack/project-surfaces` holds the WebUI's SAGE memory page, Kanban board, Code Atlas, agent office, Brain council cards, Session Story, context and analytics dashboards, engine diagnostics, plan quota and model test pages, first-run setup, collaboration bar and chimes. The WebUI and Desktop v2 render the same components, each through its own host adapter; desktop-only tools ride host slots on the Kanban board and the Code Atlas.
- **Engine command bridge.** `command.list` and `command.run` (the `command.bridge` capability) serve the TUI's slash commands from `@wrongstack/runtime/commands` on both engine hosts: `/sandbox`, `/prune`, `/scout-stats`, `/init`, `/git`, `/commit`, `/gitcheck`, `/push`, `/gitid`, `/security`, `/spawn`, `/delegate`, `/director`, `/supervisor`, `/acp`, `/ensemble`, `/tuneup`, and the builtin plugins' skill library, prompt library, `/perf` and `/sync` commands. The CLI files re-export the moved commands, so the TUI runs the same code. A command that changes or deletes data says what it will do and runs only after confirmation; `--dry-run` runs at once. A command's follow-up turn reaches the agent, and on an engine `/acp` and `/ensemble` run as fleet subagents. `/coordinator` and `/shadow` stay in the TUI.
- **Engine commands in the WebUI chat.** A slash command the WebUI does not route itself runs on the engine when the engine's catalog lists it, instead of going to the model. The slash picker and `/help` list the engine's commands after the WebUI's own.
- **Desktop v2 in the display language.** Every desktop screen follows the profile's display language (`uiLocale`, shared with the WebUI and CLI): English, Turkish, German, French, Italian, Spanish or Brazilian Portuguese. English is bundled and the other languages load on demand.
- **Desktop conversations.** Find in the conversation (Ctrl+F), message times with day separators, highlighted code, each turn's duration, one-click suggested next steps, copy, save and exit codes on tool output, image previews, each subagent's transcript in its own tab, a compact density, the YOLO level beside the continuation mode, the agent identity beside the model, the provider waiting room above the composer, Proof-Driven Hunts and the WebUI's slash commands and keyboard layer in the composer, and actions in the Ctrl+K palette. A failed run can be continued, and a stopped conversation reconnects on the same record and journal.
- **Desktop status bar and appearance.** The status bar shows the repository's state, memories in context, context window use, cache share, iteration and cost. Appearance chooses which chips show, the interface and code fonts, a text size from 90 to 125 % and code ligatures, and a chime when a run finishes (approval requests always chime).
- **Desktop project tools.** Pinned sessions in Mission control; worktrees as lanes or a branch graph, with their history; side-by-side image comparison and Monaco's editable diff in Changes, where applying binds to the version the diff showed; the jobs an agent scheduled; the SDD board's activity feed and running a saved task graph; the Brain's deterministic rules; a recorded session's summary; a file tree that reloads when files change on disk; kit creation from a conversation; deleting recorded sessions; and SAGE validity and companion reviews in the memory detail.
- **Desktop settings.** Native cloud routing (Bedrock, Vertex, Azure) on saved connections, MCP connections from the recommended servers, the engine settings only the WebUI could change, HQ, WrongProxy and Telegram integration, terminal display, per-plugin switches and one restart for every running background service.
- **WrongMemory on Linux and macOS.** `wstack sage service install` installs and verifies the Linux x64 and macOS arm64 builds as well as Windows, and finds WrongMemory under `$XDG_DATA_HOME/wrongmemory/bin` (else `~/.local/share/wrongmemory/bin`).
- **Linked worktrees on WrongMemory.** With WrongMemory 0.1.4 a linked worktree's connection is bound to its own checkout, so anchored recall and `memory_verify` judge the worktree's files instead of the main checkout's and leave the shared records alone. An older daemon keeps the previous behaviour.

### Removed

- **Unreferenced scripts.** `apply-agent-learning-cli-patch`, `generate-subcommand-manifest`, `generate-webui-captured-tokens`, `repair-agent-learning`, `check-file-size`, `purge-stale-mailbox-entries`, `sage-maintenance` and the design-eval harness are gone; several of them no longer ran.

### Fixed

- **SAGE and WrongMemory.** A store WrongMemory adopted stays with WrongMemory while its daemon is down: a durable adoption marker keeps the local server and the inline store from opening it as a second writer. A rename in a linked worktree no longer rewrites anchors shared with the other checkouts. Vector memory mirrors memories written in `wrongmemory` and `auto` mode, not only the first-boot sync. Ranked memory and vector search answer in the WebUI and the desktop (no host passed the memory store to the HTTP server).
- **WrongIndex.** Projects are registered with the session policy, so the service watches external editor edits exactly when the local server would (`indexing.watchExternal`).
- **Code index in a busy checkout.** A full run that wrote new Git stamps threw itself away when any file in the checkout changed meanwhile, so a project agents kept editing published no new index generation for hours and every run re-read the whole tree. Stamps are now checked per file and the run publishes. Deleting many files re-resolves their names once instead of once per file (8,000 files with 4,000 deleted: 48 s → 1.7 s); the per-file passes had kept the index server from answering anyone for minutes.
- **Code Atlas.** The first map load no longer restarts on every index update, so Atlas loads in a project agents are editing. A refreshing index, or one the WrongIndex service owns, is named instead of the advice to run `codebase-index`, and a crowded dependency layer wraps into columns instead of one unreadable strip.
- **Desktop v2 startup and engine link.** A project opened right after the window starts waits for its services instead of showing a red banner for the rest of the session, and a pending socket operation on Windows (os error 997) no longer drops the engine connection.
- **Project identity.** A `.git` file maps to its main checkout only when the worktree entry's `gitdir` names this checkout back, so a planted `.git` file or a symlink can no longer share another project's sessions, mail, presence and memory.
- **Kanban journal volume.** A board's supervisor status is broadcast when its audit finds something new and otherwise at most every five minutes. On a project with 164 boards the unchanged snapshots had been 92 % of the project journal that every new desktop window replays.
- **Model catalog overlay.** The curated overlay's `_removeProviders` and `_removeModels` directives no longer make the overlay look like an outage, so clients stop silently serving the base catalog only; `sync-models --validate` checks the shipped overlay in CI.
- **Permissions and sandbox.** Directory permission rules resolve symlink and junction aliases (case-folded on Windows); leader deny rules are the union of exact, alias and wildcard entries; the Kanban boundary covers deleted hunks, `strip:0` patches and `filePath` arguments; `NODE_OPTIONS` sanitizing strips attached and quoted preload flags.
- **Desktop v2.** A turn keeps every tool call, switching back to a conversation no longer replays its journal from the start, a session host started without an engine accepts one from a later launch, Monaco's language workers load from bundled files, and the focus shortcuts work in every display language. The serious WCAG 2.2 AA findings of the native accessibility pass (target size, accessible names, contrast, keyboard access to the Kanban board) are fixed, and the pass now fails on serious violations as well as critical ones.
- **WebUI.** The 768 px breakpoint counts as desktop, and the Kanban Agent panel keeps its buttons in view on a narrow board.
- **Evidence-audit rounds (F911–F976).** Fixes across session storage and the catalog, memory backends, mailbox and coordination, compaction, WebUI server file moves and collaboration replay, recovery and director-state locks, fallback and quota handling, model routing, performance measurement, OTLP shutdown, notifications, JSON-schema pattern safety, globs, Brain escalations, the task tracker, the extension registry, the ACP server and the HQ login lockout.

## [1.4.0] — 2026-11-02

Desktop v2 reaches release depth: conversations, files, Git review, Kanban,
Goal and SDD runs, MCP, automation and memory all work from the native app, and
a full native test matrix on the release build passes. HQ becomes a Next.js
dashboard for many machines, Goal runs gain token and cost budgets, and SAGE
memory and the codebase index can run on the WrongMemory and WrongIndex
services. The
notes below also carry the changes released in 1.3.0, which had no section of
its own.

### Highlights since 1.3.0

- **Desktop v2 at release depth.** Plain conversation and session screens with
  continuation modes, steering, rewind with edit and redo, refinement reviews
  that survive restarts, and an agent todo list; a code editor with find and
  replace, line comments and indentation; line-level Git staging, branch lanes
  and review-note threads; Kanban boards that run as Goal or SDD runs; MCP OAuth,
  tools as conversation steps and in-place media; automation run comparison;
  context modes, SAGE injection history and vector memory controls; Windows
  dictation; a high-contrast appearance; and windows that reopen where they were.
- **Desktop v2 reliability and speed.** Every view of a project shares one
  journal reader, requests time out only after the journal replay has caught
  up, YOLO switches off before other settings are saved, read-only Git never
  rewrites the index, and full-scope code atlas graphs are placed in linear time.
- **HQ dashboard.** A Next.js HQ for many machines and projects with machine
  health history, alert limits, labels, spend per label, phone projects and
  starting a session on a machine from the dashboard.
- **Goal budgets.** Goal runs stop at provider-token and USD cost limits priced
  from the model catalog, record every phase verification attempt, and report
  whether a run can be reverted.
- **Standalone engine parity.** The standalone WebUI engine gains worker
  delegation, a model fallback chain for every conversation agent, Goal and SDD
  mirroring into Kanban, and leader tier guards per conversation.
- **WrongMemory and WrongIndex services (opt-in).** `Sage.service` and
  `indexing.service` choose `local` (default), `auto` or the external service;
  `wstack sage service` installs WrongMemory, verifies its release checksums and
  hands a project's store over. A service-owned store or index is never written
  locally, and both settings are denied in repository config.
- **Tool contracts.** Tool aliases resolve to the canonical tool before hooks
  and policy, so an old-name denial survives a rename and an old-name grant never
  widens access; fleet-ending, mutation-testing, Kanban dispatch and
  `plugin_manager` tools ask for confirmation; `wstack tools catalog` and a
  generated catalog with schema budgets are gated in CI and release.
- **WebUI on a phone.** A phone-width workbench with a bottom activity bar and
  touch-sized controls, and a welcome screen that explains a disconnected server
  or a missing provider.
- **Bundled skills rewritten** for discovery and depth.
- **Automation safety.** Containers that received a credential are never kept,
  crashed runs remove their services and network, and the profile credential
  stays out of the conversation checkpoint.

The Electron desktop app gives way to a native Tauri desktop app, failed runs
resume on their own after transient provider errors, and a broad hardening
pass lands across the mailbox, Kanban, SDD, worktrees, SAGE and every
browser surface.

### Added

- **Native desktop app (Desktop v2).** `apps/desktop-v2` is a Tauri shell for multiple projects and persistent sessions with its own React interface; it does not load the WebUI frontend. A bundled engine reuses the WebUI server's backend services. `bun run desktop:v2` starts it in development and `bun run desktop:v2:build` produces a portable Windows build (application, engine and `SHA256SUMS`) under `apps/desktop-v2/dist-native/`.
- **Automatic resume after provider failures.** In `auto` autonomy, a run that fails on a transient provider error resumes up to three times with growing waits, using one policy shared by the TUI, REPL, WebUI and VibeUI. A hung stream is retried once and then moves to the fallback model; `provider.error` now reports the error kind's real retryability instead of always `false`.
- **Live output metering for tool-only model steps.** WrongForge leader turns emit `provider.output_progress`, so the token and speed meter keeps moving while the model works through tools instead of jumping at the end of the turn.
- **Kanban cards run in isolated workers from the standalone WebUI.** Explicit card dispatch uses the same isolated worker runtime and lease fencing as management dispatch and honours the card's role, capabilities and origin session.
- **Request correlation in the WebUI server.** Replies to file, skill, Kanban, MCP, preference, provider, git, Chronicle, tool-toggle and SAGE requests carry the caller's `requestId`; direct user submissions receive a correlated acknowledgement (`session.user-ack`), and `POST /api/codemap/index` / `GET /api/codemap/status` start and report CodeMap indexing.
- **Prompt journal for standalone WebUI sessions.** Raw and refined prompts are journaled like CLI-hosted sessions.
- **Early empty-session sweep.** Never-used sessions are removed 30 seconds after an interactive host starts instead of waiting for the hourly sweep.

### Changed

- **WrongForge overflow recovery.** When a WrongForge leader session overflows (or `/compact` fails with a server error), the leader moves to a fresh WrongForge session seeded with WrongStack's own size-capped conversation.
- **Tool enable/disable is saved.** Toggling a tool in the WebUI writes the active profile, so the choice survives a restart; a failed write rolls the toggle back.
- **Provider endpoints.** Kimi device sign-in uses `auth.kimi.com`, and Alibaba Token Plan keys use the Token Plan host; saved configs carrying the old default are moved on load.

### Removed

- **Electron Desktop app removed.** `apps/desktop`, its packaging/smoke scripts, the `desktop.yml` workflow and the Desktop release assets are gone. `wstack desktop`, `--desktop`, the `/desktop` slash command and launch-menu option 5 were removed; the menu now offers TUI/REPL, WebUI, VibeUI and HQ. The WebUI `?shell=desktop` compact mode and desktop host bridge were removed with it, along with the Electron-only dependency chain (`electron-builder`, `electron-winstaller` build approval and related overrides).
- **Unused WebUI session-child groundwork removed.** The never-wired `--webui-session-child` launch mode, its parent-shell instance-registry fields and the session attach discovery helper are gone.
- **`pnpm-lock.yaml` removed.** The repository is Bun-only; `bun.lock` is the sole lockfile.

### Fixed

- **Mailbox.** Version 1 SQLite mailboxes are migrated instead of failing every write, and a database-level ownership fence keeps daemons of different protocol versions from sharing one mailbox. Every surface uses one message vocabulary and send rule, and reads are scoped to the reading actor, so other actors' receipts and session-scoped mail no longer leak.
- **Kanban.** Unparseable leases fail closed and are revoked on recovery, stale chain members are dropped, moving a task cannot strand a required requirement, a failed decomposition returns to `proposed`, and `/kanban` matches boards and tasks only by exact id, title or an unambiguous id prefix.
- **SDD and worktrees.** Live Goal and SDD checkouts are held out of stale sweeps, task worktrees are released when spawn, assign or merge fails, completed tasks cannot be split or deleted, board snapshot names cannot collide with reserved names, worktree removal deletes only managed `wstack/ap/*` branches, and concurrent allocations are shared per owner.
- **SAGE.** Session-scoped candidates and memories are enforced against their owner session on every action and listing; path remapping follows repeated and directory renames; recall queries ignore the injected live-context block; vector sync validates its input.
- **ACP.** Sessions get a complete session writer, failed turns are reported, session MCP servers persist across load and fork, and terminals are released after a cancel.
- **Providers.** Streamed tool calls without an index are split correctly (including Mistral), capabilities are copied per provider instance, rotated OAuth tokens are adopted, and provider config is compared canonically.
- **Sessions.** Catalog rebuilds keep archived sessions' sizes, digest and archive time, and restoring an archived session updates the index.
- **Browser surfaces.** The WebUI resolves the leader per session, keeps queued document attachments, anchors fixed activity-bar panels and deduplicates stored tabs; VibeUI finalizes stale streaming entries; HQ keeps live transcript batches that arrive during a fetch.
- **Autonomy.** An `auto="true"` next step from an earlier turn can no longer be re-run by the YOLO + Auto loop, auto-proceed stops after non-retryable provider failures, and the TypeSafe judge is rebuilt when a per-feature switch changes.
- **Elsewhere.** Hardening across agent catalog, Chronicle, client, CodeMap MCP, coordination, governance, goals, HQ, LSP plugin, MCP, persistence, plugin SDK, primitives, requirement intake, runtime, security scanner, TechStack, Telegram and tools.

## [1.2.1] — 2026-10-25

VibeUI replaces SimpleUI, the WebUI activity bar becomes customizable, and
SAGE injects fewer, more relevant memories.

### Added

- **Customizable WebUI activity bar.** A pin/customize dialog chooses and orders activity-bar panels; the layout is saved.
- **SAGE lesson distillation.** Once a day, while the host is idle, progress logs and aged-out notes that share anchors are distilled by the memory-curator model into grounded lessons filed for review. The standalone WebUI server now runs consolidation and triage on that model too.
- **Offline injection evaluation.** `packages/sage/scripts/sage-eval.ts` replays recent sessions' real tool calls against a snapshot of the memory store and reports how many injected memories were used, with optional judged precision.

### Changed

- **SAGE injects less noise.** Directory- and package-level anchors no longer score like file hits, aged-out and scope-only notes are not injected, and passing verification stamps memories in place instead of rewriting them, so recency ranking and retention ageing stay accurate. Instruction-like consolidation lessons are held for review.

### Removed

- **SimpleUI retired and replaced by VibeUI.** The `@wrongstack/simpleui` package is gone; VibeUI (`wstack vibeui` / `--vibeui`, default port 3476) is the focused browser surface. `wstack simpleui` and `--simpleui` still parse but open VibeUI and print a notice that SimpleUI has been retired. The interactive launch menu is now TUI / REPL, WebUI, VibeUI, HQ and Desktop, with VibeUI as option 3.
- **`--full-auto` retired.** The SimpleUI-only shortcut for YOLO + autonomy in one run is accepted but ignored with a warning; use `--yolo` instead.
- **Background coordination context mode removed.** Only SimpleUI used it; mailbox messages are now always folded into the turn.

[Older entries](CHANGELOG.history-014.md)
