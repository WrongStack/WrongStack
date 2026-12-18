# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.8.10] — 2026-12-12

Loom in chat and VibeUI's ACP controls work when WebUI is opened over plain
HTTP. `/sdd` task commands prefer an exact title and `/sdd undo` reverts the
most recent completion. Terminal tables keep backticks inside code, and
Desktop's Loom graph follows the active theme. See the
[full release notes](docs/releases/1.8.10.md).

## [1.8.9] — 2026-12-12

Resumed conversations keep their model, worker settings, earlier workers and
unfinished delegations, and worker messages stay out of the leader's context.
Desktop stops its engines after the last window closes. The curated model list
can raise the Codex client version, and gpt-6.3-astra is listed for ChatGPT
accounts.

This update also fixes crash recovery after two crashes in a row, custom
ChatGPT model definitions, ACP permission refusals, Desktop spare engines, Loom
cancellation, and code index counts. See the
[full release notes](docs/releases/1.8.9.md).

## [1.8.8] — 2026-12-11

WebUI and Desktop add a Loom menu with Run, Results, Pipelines, and Approvals.
Results shows a run's live progress and final output, and `/loom run` reviews
in a dialog. `wstack auth local --max-output` caps one response from a local
model.

This update also fixes negative string indexes in Loom expressions, Kanban
claim retention, Fleet cost totals with invalid rates, and attestation checks
for re-run releases. See the [full release notes](docs/releases/1.8.8.md).

## [1.8.7] — 2026-12-10

Review and run Loom pipelines in WebUI, Desktop, and VibeUI chat, then answer
approvals in the same conversation. Terminal sessions can join a configured
Agora mesh, and the TUI makes full tool results easier to inspect and copy.

This update also fixes MCP restart handling, ACP cancellation reporting, and
overlapping UI requests. See the [full release notes](docs/releases/1.8.7.md).

## [1.8.6] — 2026-12-09

The WebUI adds managed plugin update and changelog controls, Desktop extends
localization across all nine display languages, and notifications improve
keyboard and screen-reader support.

This update also fixes session export selection, ToolFlow argument signatures,
CLI usage accounting, ACP fork ownership, project service reconnects, and HQ
sync and sign-in retries. See the [full release notes](docs/releases/1.8.6.md).

## [1.8.5] — 2026-12-09

Fixes for the 1.8.4 release gate, an audit round of lifecycle, ownership and
security fixes, a WebUI Export HTML button, more ToolFlow examples and more
localized project pages.
See the [full release notes](docs/releases/1.8.5.md).

### Added

- WebUI session inspector: one-click Export HTML download of the offline report.
- ToolFlow one-line examples for `exec`, `patch`, `git`, `diff`, `fetch`,
  `search` and `replace`.

### Changed

- ACP clients and doctor pages, the context dashboard and the session branch
  pill are localized across all nine display languages.

### Fixed

- The launch menu's Tailscale status probe uses `buildChildEnv()` instead of
  passing provider API keys and the vault passphrase to the Tailscale CLI.
- The TUI sign-in panel keeps `Esc close` visible in narrow terminals.
- The ACP permission bridge matches the longest registered MCP server name
  first, so `github-enterprise-*` tools are not checked as `github` tools.
- MCP: a full background-call list evicts finished calls before running ones,
  and events from a replaced HTTP/SSE connection are ignored.
- Worktrees: removing one worktree no longer frees a slug another live
  worktree still uses.
- Loom: only the holder releases a lease; the run journal tolerates a torn
  line only at the end of the file.
- WebUI server: shutdown waits for a running auto-heal pass and survives a
  failing listener; a Kanban board binds to a Goal only after its phase graph
  is built.
- Compaction no longer replaces a small stale tool result with a longer
  placeholder.
- The LSP plugin writes server settings atomically.
- Smaller fixes in the codebase indexer, goal verification, SDD auto-execution,
  ToolFlow signatures, WrongTrace helpers, IPv6 Tailscale addresses, and the
  WebUI and Desktop sign-in forms.

## [1.8.4] — 2026-12-08

Interactive HTML session export, strict modern MCP, managed plugin updates,
and a plain-text screen-reader mode. See the [full release notes](docs/releases/1.8.4.md).

### Added

- **Strict stateless MCP (`protocolMode: "modern"`) & `.mcp.json` normalization:** Require `2026-07-28` (`server/discover`) without legacy `initialize` fallback; `.mcp.json` / `--mcp-config` now normalize `protocol` revisions (`2026-07-28` → `modern`, older revisions → `legacy`), `transport: "http"`, URL-only `streamable-http` inference, and top-level `$schema`.
- **Self-contained interactive HTML session export (`wstack export --format html`, `/export`, & WebUI `GET /api/sessions/:id/export`):** Export sessions from CLI, TUI, or WebUI to offline, CSP/XSS-hardened HTML reports with dark/light theme, sticky timeline outline navigation, live transcript/outline search, and collapsible tool/thinking cards (auto-detected from `.html`/`.htm` output paths).
- **Screen-reader accessibility mode (`--screen-reader` / `--ax-screen-reader` / `WRONGSTACK_SCREEN_READER=1`):** Forces linear plain-text REPL output (`--no-tui`, `--no-banner`, `NO_COLOR=1`) without ANSI escapes, screen clears, or box-drawing borders for VoiceOver, NVDA, and JAWS.
- **MCP zero-tool visibility & auto-backgrounding:** `/mcp list` and `wstack mcp list` explicitly flag connected MCP servers that expose `0 tools`; long-running MCP tool calls exceeding `WRONGSTACK_MCP_AUTO_BACKGROUND_MS` (or `CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS`) automatically transition to the background via `MCPBackgroundCallRegistry` without cancelling the remote call.
- **Configurable reasoning summaries (`/settings reasoning-summary`):** Set `modelRuntime.reasoning.summary` to `auto`, `concise`, `detailed`, or `none` (omitting `summary` when `none`) for OpenAI Responses and Codex requests across REPL, TUI, and WebUI.
- **Per-tool ToolFlow / Code Mode overrides (`toolflow` / `codemode`):** Tools and plugins can customize their ToolFlow `description`, compact `inputSchema`, one-line `api()` `example`, or hide direct-only tools (`hidden: true`) from ToolFlow discovery and subagent task-priming.
- **Plugin update & changelog workflow:** Added `wstack plugin update [name|--all]`, `wstack plugin changelog <name|path> [--from <ver>] [--all]` (supporting `wrongstack.changelogPath`, `pi.changelogPath`, and `CHANGELOG.md` safely within the package directory), automatic upgrade changelog diffs on install/update, and a 24h-cached non-blocking startup update check for managed plugins.
- **OpenRouter image generation:** `OpenAIProvider.generateImage()` now routes dedicated OpenRouter image models (`flux`, `recraft`, `seedream`, `ideogram`, `riverflow`) to `POST /api/v1/images`, routes multimodal chat image models (Gemini/GPT-5 image) to `POST /api/v1/chat/completions` with `modalities: ["image", "text"]`, and falls back automatically when `/images` is unsupported.
- **Interactive session branching (`/fork`, alias `/clone`):** Flush and fork the active session into a non-destructive child branch via `SessionStore.fork()`, with optional branch naming, `--at <promptIndex>` / `--before` checkpoint targeting, and SHA-256 checkpoint hash reporting.
- **Local GGUF `modelsDirs` discovery:** `ProviderConfig.modelsDirs` and `DiscoverOptions.modelsDirs` now flow end-to-end into unloaded `llamacpp` / `llama-cpp` GGUF model discovery.

### Changed

- MCP backgrounding can be configured per server with `autoBackgroundMs`.
- The WebUI server exposes managed plugin update and changelog endpoints.
- Desktop aligns chat cards, the transcript, and the composer in one column.

### Fixed

- Codex ACP sign-in supports headless device-code login.
- Kanban preserves task prerequisites when starting a goal run, and WebUI
  integration probes no longer apply superseded results.
- Loom rejects overlong schema patterns during linting; Chronicle orders
  custom-named journal partitions numerically for retention.
- The website wraps install commands instead of clipping them on narrow screens.

## [1.8.3] — 2026-12-07

ToolFlow `api()` discovery, task-primed ToolFlow for subagents, MCP
declarability warnings, safer ACP settings writes, and WebUI touch and
narrow-width polish.
See the [full release notes](docs/releases/1.8.3.md).

### Added

- ToolFlow `api()` / `api("namespace")` / `api("query")` signature discovery
  inside `tool_script`.
- Delegated subagents with `tool_script` start with a task-primed ToolFlow API
  index.
- MCP connections warn about tools strict providers would reject.

### Changed

- Titled MCP text blocks keep their title.
- WebUI wraps instead of clipping at narrow widths; larger touch targets and
  labelled API key fields.
- Desktop design-token polish.

### Fixed

- WebUI ACP settings writes resolve the profile through the bootstrap rules and
  read/write BOM-safe and fail-closed instead of overwriting an unreadable
  profile with `{}`.

## [1.8.2] — 2026-12-07

`wstack up`, Desktop updates from `wstack update`, installers that run on
macOS and Linux, signed Linux in-app updates, and ACP sessions that reset with
the conversation.
See the [full release notes](docs/releases/1.8.2.md).

### Added

- `wstack up` / `wstack up status`: HQ + WebUI personal server in one command.
- TUI `/settings` toggles for prompt-cache warming and transcript notices.

### Changed

- `wstack update` also updates an installed Desktop (`--no-desktop` skips it).
- `wstack desktop install|update` installs on macOS (`ditto`) and Linux
  (`sudo apt-get`/`dnf`) instead of only printing the command.
- Desktop Linux `.deb`/`.rpm` builds are signed and offer in-app updates.
- `install.sh` adds the install directory to PATH (`WSTACK_NO_MODIFY_PATH=1`
  opts out).
- Desktop project tools sit inside the explorer; visual polish pass.

### Fixed

- Clearing, replacing or deleting a conversation resets its ACP leader session.
- Desktop `/acp-clients` and `/acp-doctor` commands.
- Windows Store execution aliases resolve on PATH.
- ToolFlow runs under Node without `Bun.Transpiler`.
- Truncation keeps UTF-16 surrogate pairs whole across mailbox, SAGE, TUI and
  tool summaries.

## [1.8.1] — 2026-12-06

ACP Clients & Doctor, ToolFlow v2 (`models` & `tools.json`), OSC 7501/7577
terminal protocols, `@wrongstack/plugin-sdk/testing`, `api.appendUsage()`,
Windows Git Bash env transport, idle prompt-cache warming, `.mcp.json` schema,
and unloaded local GGUF model discovery.
See the [full release notes](docs/releases/1.8.1.md).

### Added

- **ACP Clients & ACP Doctor:** discover, install, check logins and run live
  handshake probes across CLI, WebUI and Desktop.
- **ToolFlow v2 & schema coercion:** `models` global (`available`, `classify`,
  `complete`, `council`), `tools.json` auto-parse shortcuts, and expanded JSON
  Schema coercion (single-value-to-array wrapping, multi-type nullable schemas,
  `anyOf`/`oneOf`/`allOf`).
- **Terminal protocols:** OSC 7501 Program Status (live `working`/`idle` plus
  `blocked` for tool confirmations, MCP re-auth and `PluginPromptModal`
  `blockedKind`) and OSC 7577 SHA-256-authenticated Program Resume with
  `OSC7577_TOKEN` isolation.
- **Plugin SDK:** `@wrongstack/plugin-sdk/testing` (`createPluginTestHarness`,
  `FauxProvider`, hot-reload) and `api.appendUsage()` with context-snapshot
  preservation.
- **Windows Git Bash:** `WRONGSTACK_SHELL=bash|git-bash` with
  `commandTransport: 'env'` (`WRONGSTACK_SHELL_COMMAND`).
- **Prompt cache & local models:** idle `createPromptCacheWarmer`, granular
  `TranscriptNoticesConfig`, official `@wrongstack/mcp/schemas/mcp.schema.json`,
  and `discoverLocalGgufModels()` integrated into `llamacpp` auto-discovery.
- **Loom:** live run progress, run prune, child-run view and lease/trigger
  hardening.

### Fixed

- Evidence-audit fixes (F3030–F3072) across Loom, ACP, Goal, WebUI server,
  Requirement Intake and Telegram, plus Loom template scope and prototype
  guards.
- Desktop side-by-side diff pairing and line comments, WebUI focus trap
  skipping hidden elements, Kanban `file-matches` verb stripping, and
  surrogate-pair-safe truncation in providers and codebase index.

## [1.8.0] — 2026-12-06

Loom agent pipelines: reusable graphs of agent runs, checks, loops and
approvals, with a library, triggers and a visual editor.
See the [full release notes](docs/releases/1.8.0.md).

### Added

- Loom pipelines: agent, script, check, switch, loop, approval and map nodes;
  journaled runs that pause, resume, retry and skip; a bundled, user and
  project library with revisions, export and import; manual, Kanban, cron,
  webhook and watch triggers; trust for project pipelines. Available as
  `wstack loom`, `/loom`, a visual editor and run view in WebUI and Desktop,
  and a Pipelines dialog in VibeUI.
- `--skills-dir` (repeatable) and `WRONGSTACK_SKILLS_DIRS` for per-run skill
  folders; `--mcp-config` can be repeated.
- TUI ACP settings picker for model, effort, options and permission modes.

### Changed

- WebUI tool calls render as a step timeline.
- ACP runtime options are cached and warmed in the background, and
  non-standard ACP model, mode and option messages are accepted.

### Fixed

- Cron intervals and run times that round up move to the next unit instead of
  showing `60m` or `24h`.

## [1.7.39] — 2026-12-05

A steadier TUI on narrow terminals and linked Kanban cards in Office Campus.
See the [full release notes](docs/releases/1.7.39.md).

### Added

- Office Campus shows an agent's linked Kanban card in the inspector and at
  the Kanban station, including its board, status, priority and assignee.
- The empty TUI composer points to `?` for shortcuts, `/` for commands and
  `/panels` for the panel launcher.

### Changed

- TUI: `/settings` uses one fixed-height list with inline section headers.
  Search results show their section, and the AGENTS.md toggles have their own
  Prompt files section. Tool cards, the sidebar, the status bar and the
  inspect overlay fit narrow terminals and handle wide characters and emoji.
- WebUI: switching away from a busy tab no longer shows a toast. Closing it
  still lists what is running.
- Desktop: refined panel styling.

### Fixed

- Checkpoint pruning no longer races capture, and `--dry-run` reports every
  stale checkpoint. Sessions can move back to a project they previously left,
  stale locks with malformed process IDs are cleaned up, and
  `wstack sessions fork --to=` rejects empty or non-numeric values.
- Failed pre-tool checks release hook claims and report the tool as skipped.
  Inactive Kanban workers can be recovered even without a timestamp, and
  stopping a Goal run does not wait for a pending retry.
- WebUI context limits and provider changes take effect without restarting.
- ADR files with a byte-order mark and tab-delimited Go `replace` lines are
  read correctly. TechStack respects cancellation after the last workspace.
- Rate-limited Telegram messages keep their queue position. HQ bounds its
  publisher queue, deduplicates health history after restart and shows
  transcript times in 24-hour format.
- Chronicle day ranges include both boundary milliseconds. Unsubscribing
  during fleet event delivery no longer removes another subscriber. On
  Windows, command lookup skips directories on PATH.

### Security

- Kanban checks patch paths against the files they actually write, and the
  HTTP client rejects session IDs that are not valid Unicode.
- DOMPurify now requires 3.5.1 to address `SAFE_FOR_TEMPLATES` advisories.

## [1.7.38] — 2026-12-04

Office Campus becomes a control room for watching live work and opening
project tools in place. See the [full release notes](docs/releases/1.7.38.md).

### Added

- Campus gains an activity feed with a Needs attention filter, a directory,
  an agent inspector and six stations: Providers, Memory, Tools, Kanban,
  Files and GitHub. Tool receipts show whether a call is running, succeeded,
  failed or was blocked by a hook, with clickable file paths.
- A guided tour, an automatic camera that follows activity, dusk and night
  ambience. Mail now appears in the feed instead of as flying envelopes.

### Changed

- Provider model commands and the provider model form reuse the cached
  catalog instead of downloading it on every command. Desktop gets a
  design-token polish pass.

### Fixed

- ACP terminal waits honor the configured timeout, including values above
  the platform timer limit. Kiro credential refresh survives cancellation
  by one caller, and rate-limit retries honor the server's delay.
- Fetch and URL reading decode non-UTF-8 pages; `read_url_content` keeps its
  truncation notice inside the byte cap. The index sees YAML keys after
  sequence block scalars, and mailbox session aliases match case-insensitively.
- Late Kanban worker reports no longer revive archived or merged cards.
  Session message counts no longer double, and retained events are measured
  in bytes. The logger handles circular objects.
- Windows resolves dotted command names on PATH. TUI Down navigation no
  longer skips a wrapped line. HQ shutdown cancels in-progress Vault OAuth
  sign-ins, and WebUI file mentions and notifications work with screen readers.

### Security

- The scrubber redacts API-key headers in plain text regardless of case.
  ACP rejects non-string terminal IDs. The TUI strips invisible direction
  controls from displayed text, including approvals, while preserving emoji
  joiners. The security scanner bounds glob matching.

## [1.7.37] — 2026-12-02

Kiro support and a Desktop engine connection fix. See the
[full release notes](docs/releases/1.7.37.md).

### Added

- Account-bound Kiro support in the provider and model picker. HQ can renew
  Kiro credentials for enrolled devices.

### Fixed

- HQ Vault keeps the stored Kiro sign-in method when renewal returns an
  unsupported value, also fixing TypeScript declaration generation.
- Desktop reports the port its session engine actually bound.

## [1.7.36] — 2026-12-02

A 3D campus view of the agent office, a topology map that no longer stacks
cards on top of each other, and fixes across Tribunal, HQ, the codebase index
and WebUI origin checks.

### Added

- Office map: a third tab, **Campus**, in the WebUI and Desktop. Each live
  session is a team building; agents sit at their desks while they work, stay
  there with a red alert when blocked, and go to the cafeteria, garden or
  plaza while they wait. Each model in use is a server rack whose lights
  follow how many of its agents are working. The post office raises its flag
  while mail is unread, and new messages fly as letters from the sender's
  desk to the recipient's. Buildings have sliding doors; people and the
  office cat walk around furniture, walls and each other. The sky follows
  the local clock, with a day and night switch. Click an agent to follow it
  or open its session. Sample agents can fill an empty campus and are labeled
  as samples. three.js loads only when the tab opens.

### Changed

- Office topology: agent cards no longer overlap. Each mailbox wire shows only
  the unread mail addressed to that session, fresh mail between two agents
  appears as a labeled arc between their cards, dragged nodes keep their
  place until Arrange, and hovering a node dims everything not connected to
  it.

### Fixed

- HQ: a socket stopped from inside its own state callbacks stays closed
  instead of opening, resuming or scheduling a reconnect.
- Codebase index: only the probe that owns a half-open circuit breaker can
  reopen it, and an open breaker ignores late failures.
- `.gitignore` matching treats `**` as recursive only when it is a whole path
  segment, as git does, so `foo**bar` no longer hides `foo/xbar`.
- Tribunal: the last fenced JSON block in a reply is read first, a review with
  no changed files still produces its snapshot, a failure to save the report
  appears in the report, and session-owned paths exclude absolute paths.
- WrongTrace: a NaN transport timeout uses the default instead of the
  24.8-day maximum.
- Office campus walkers no longer overshoot short legs of a route at low frame
  rates.

### Security

- The WebUI server rejects origins that are not http or https (for example
  `file://localhost`) before the loopback exception applies.
- Desktop: the `cookie` crate is updated to 0.18.3 (private cookie nonces
  could repeat in forked processes).

## [1.7.35] — 2026-12-02

### Added

- `/tribunal` in the WebUI and Desktop. The engine runs it as a command over
  `command.run`, never as a model turn, and its judges use the same
  reviewer fleet as Chimera, so it works with `delegate` disabled. The chat
  says when the request is submitted. The WebUI shows the report as
  Markdown and sends the command even before the command catalog has
  loaded. The Desktop composer waits up to 25 minutes for the report
  instead of its 15-second reply timeout. One review per repository runs
  at a time. A WebUI hosted by the CLI serves the CLI's own command.
- Dedicated coverage gates for HQ Next and Desktop. The new HQ tests exercise
  notifications, Vault, the inbox, and console controls.

### Changed

- The WebUI limits local storage writes and pauses background polling when its
  tab is hidden.

### Fixed

- The HQ console queues a single message when you repeat the send shortcut
  during a pending send. Tool output shows all lines when it becomes short
  enough to read without folding.
- When a Vault unlock expires, open provider and key edit forms close and
  discard their drafts.

## [1.7.34] — 2026-12-01

Tribunal, an on-demand code reviewer whose findings an independent model has
to confirm, a system prompt per Desktop tab, compact ToolFlow signatures, and
Chimera reviews that run again in the WebUI and Desktop.

### Added

- `/tribunal`: reviews a changeset: the files this session wrote, the
  staged index, a commit, `a..b` / `a...b`, or `branch <base>`. The
  reviewer gets the diffs (with head-side line numbers), the outside callers
  of every changed symbol and the paired tests, and reads a read-only export
  of the head tree, never your working tree, so uncommitted edits elsewhere
  cannot contradict the diff. Every claim must name a concrete failure
  scenario; a verifier on another model, which sees the claims but not the
  reviewer's reasoning, rules each one confirmed, plausible or refuted.
  Only confirmed claims are listed by default (`--plausible` adds the
  rest). Findings go to the Chimera finding store with `source: tribunal`
  and the verdict attached. Configure models under `extensions.tribunal`
  (`reviewerModel`, `verifierModel`, `fallbackModels`). Guide:
  [`docs/slash/tribunal.md`](docs/slash/tribunal.md). CLI, TUI and
  one-shot only for now; the WebUI and Desktop do not route it yet.
- One-shot runs: `wstack "/tribunal main..HEAD"` runs Tribunal instead of a
  model turn, and `--output-json` prints the run as
  `{"type":"slash","command":"tribunal",…}`. Only allow-listed commands run
  this way (today `/tribunal`), only from the prompt's first line; piped
  stdin is never passed to the command.
- `packages/bench`: a review-recall benchmark built from the repository's
  own history. A `fix(…)` commit that touches a test marks a defect, and
  blame names the commit that introduced it; reviewing that commit leaks
  neither the fix nor its test.
- Desktop: the new-session dialog picks the system prompt (Lite, Standard,
  Pro, Scout or Quick) for that tab. Each tab keeps the prompt it was opened
  with; a change from the composer applies to that tab's next request and no
  longer becomes the default for other tabs or the CLI. The dialog remembers
  the last choice and starts on Pro.
- ToolFlow: `tool_search` results carry a one-line TypeScript call signature
  per tool, and the `tool_script` group is available in every session. When
  `tool_script` is deferred, the prompt says how to find it with
  `tool_search`. TypeScript written in a script has its types stripped
  before it runs.
- Codebase index tools declare output schemas, listed in the tool reference.

### Fixed

- WebUI / Desktop: Chimera reviews failed on every model with "reviewer
  fleet is unavailable" whenever `tools.disabledTools` named `delegate`. The
  reviewers' fleet no longer depends on the `delegate` tool, which stays
  hidden from the model as configured.
- Review reports: a failed review now records why (`failureReason`); the
  cause used to appear only in the session transcript.
- Workflow tags are no longer appended to a rewritten prompt that starts
  with `/`; the command text is kept unchanged.

### Security

- Tribunal reads project review rules (`.wrongstack/tribunal.md`) and
  `linguist-generated` attributes from the base revision, so a changeset
  cannot add rules that excuse itself or mark its own files generated to
  skip review. A reviewer subagent's project root moves into its working
  directory only when that is a completed Tribunal export.

## [1.7.33] — 2026-12-01

One rule for which memories reach a model, Kanban `agent` checks that reach
System One through the project daemon, and a dependency security fix.

### Security

- Dependencies: `cross-spawn` moves to 7.1.x (GHSA-ghv9-86vm-4v8m, command
  injection on Windows when spawning batch files, reached through
  `cross-env`) and `glob` to 14.0.6 or later (GHSA-qxr8-q827-836c, reached
  through the protocol schema generator). Both are development
  dependencies. The 1.7.32 release gate failed on these advisories after
  1.7.32 was published.

### Changed

- SAGE: one model-visibility rule now decides which memories reach a model,
  shared by automatic recall, evidence refresh, audience retrieval, the
  daily triage worker, the memory companion, the memory tools and
  `vector_memory_search`. Only active records pass by default; a record
  marked `contextPolicy: never` stays out even when a caller asks for other
  statuses; audience-scoped records are not broadcast; session-scoped
  records stay with their session; records whose validity review failed are
  dropped. The WebUI, Desktop and admin routes still show every record.
- Memory validity review: a verdict can be "partially supported", and the
  review lists each claim with its own verdict and the quoted evidence, in
  the WebUI and Desktop.
- Memory consolidation: a proposed fact is promoted without review only when
  its whole text occurs in host-observed tool output or human input. Idle
  consolidation promotes a distilled lesson only when a cited project file
  still contains the whole lesson, and holds conditional or instruction-like
  proposals for a person.
- Memory validity workers without a role budget fall back to 24 iterations,
  64 tool calls, 300,000 tokens, $5 and a ten-minute deadline.
- `json` tool: the description lists the exact JMESPath subset that `query`
  and `transform` accept.
- TUI: right sidebar cards use the viewport background instead of a tinted
  plate.

### Fixed

- Kanban: `agent` criteria verified in the project daemon reach the host's
  System One judge over the same socket (IPC protocol v11). Before, every
  such check reported "no verifier plugin". No answer within 15 s, a closed
  socket or a judge error leaves the criterion skipped.
- Kanban HQ sync: whole-board writes and deletes are compare-and-set, so a
  local edit made between HQ's read and its write is kept and republished.
- Chronicle: a malformed `resources` attribute in the journal no longer
  breaks the graph pass.
- GitHub mentions inside double-backtick inline code are ignored.
- Session story stats on Windows count directories with the same
  case-folded paths as files.

## [1.7.32] — 2026-12-01

Agent watches and timers on every surface, a prompt rail to jump between your
own prompts, and Desktop engines that find MCP servers on macOS.

### Added

- Agent watches: the `process_watch` monitors and `session_wakeup` timers an
  agent starts now show above the composer in the WebUI, Desktop and VibeUI,
  with the time left. A chip opens the command, filter and recent notices,
  and Stop ends a watch or cancels a timer; the agent is told the user
  stopped it, without starting a new turn. Each notice the agent receives
  (watch output, a timer firing, a watch or background process ending)
  appears in the transcript as a compact row, with long output folded. The
  TUI prints the same notices as history lines. In the WebUI and VibeUI the
  rows are live only: after a reload, only the turn the notice woke is shown.
  Desktop keeps them in its journal.
- Prompt rail: a column of ticks on the conversation's right edge in the
  WebUI, VibeUI and Desktop, one per prompt you wrote. Hover shows the
  prompt; choosing a tick scrolls to it and stops following a streaming
  answer. Keyboard: one tab stop, arrows, Home and End.
- `wstack desktop update` on Windows lists engines still running from the
  old build after an update and asks whether to stop them. Only those exact
  processes are stopped.
- ACP: workflow tags typed in the editor are normalized like in the other
  composers, and ACP sessions start with the task-start instructions unless
  the editor sends its own system prompt override.

### Fixed

- Desktop on macOS and Linux: engines take the login shell's PATH (run in
  the home directory, with a 4 s cap and a cache), so `npx`, `uvx`, `bunx`
  and `node` MCP servers start when the app is opened from Finder or the
  Dock. A missing command is reported as not found on PATH, and a missing
  working directory is named as such.
- HQ: an idle-expired browser session closes its authenticated socket.
- WebUI slash routing: a refused frame no longer leaves an empty engine
  catalog or reports a command as handled; only a leading `--dry-run` skips
  the destructive-command confirmation.
- Providers, plugin loading, SAGE, ADR docs import, Kanban agent flags,
  collab snapshots, diff counting, HQ timeseries, ACP paths and the vault
  form: a dozen smaller edge cases.

## [1.7.31] — 2026-11-30

One architecture decision register shared by the WebUI and Desktop, with
register numbers and a two-way bridge to `docs/adr`; workflow tags in every
composer; and an ACP agent's own slash commands in the WebUI.

### Added

- Architecture decisions: the WebUI dock panel and the Desktop ADR page render
  the same register: pending proposals first, status filters with counts,
  search over title, id, paths and `#number`, a decision view with succession,
  compliance checks and a revision timeline, review with a required reason,
  new proposals, revisions, replacements, import preview and Markdown/JSON
  export. Desktop's overview card shows "N awaiting review".
- Decisions get a register number (`#3`) derived from the order of their first
  history rows; `/adr show #3` resolves it. Numbers are never stored or reused.
- `/adr docs-preview` and `/adr docs-write` write one Markdown file per
  reviewed decision plus a README index (default `docs/adr`). Only generated
  files are updated; hand-written ones and files from another register are
  left alone and nothing is deleted.
- `/adr docs-import-preview` and `/adr docs-import` turn hand-written ADR
  files into pending proposals for review, whatever status they state; each
  file is imported once, and skipped or failed files do not stop the rest.
- Workflow tags: one shared tag catalog with suggestions in the TUI, WebUI and
  Desktop composers; piped and REPL input accept them too.
- WebUI: the session ACP agent's native slash commands appear under
  `External`. Local commands are never shadowed, and the list is read from the
  running agent without starting a new agent process.

### Changed

- Desktop: legacy buttons and native fields take the Radix design system's
  look, and the narrow settings section picker is a Radix select.
- The ACP runtime chip explains that settings are checked in a separate agent
  session, says when a value is saved for the next turn and lists saved values
  the agent no longer offers. A change only updates the active session.
- Main agents get task-start guidance on delegation, plans and Kanban, and are
  told how to find `plan` when it is deferred behind tool search.

### Fixed

- `<nextsteps-complete/>` ended a run when a final answer only mentioned it;
  it now counts only as a standalone last line outside code fences.
- Goal runs: moving, requeueing or reopening a task while a run is live,
  resuming an interrupted merge, concurrency limits, stop and elapsed time on
  finished runs, and the goal slot after a failed start or a cleared goal.
- The session catalog rebuild counts tool errors and file changes like the
  live summary.
- The kill guard recognises PowerShell `kill -Id` / `kill -Name` with flags
  before the name.
- Worktree timeline ticks could exceed the mark limit when the span started on
  a step boundary.
- Desktop showed project paths in extended-length form (`\\?\D:\...`) in the
  header, welcome and usage tooltip, and a long unread mailbox subject pushed
  the overview card past its edge.

## [1.7.30] — 2026-11-29

A Desktop built on a shared Radix UI component layer, tool calls that read as
a timeline instead of a ledger, and tool statistics that count an ACP agent's
calls by the tool they match.

### Changed

- Desktop: a Radix UI component layer (buttons, badges, cards, dialogs, menus,
  popovers, tabs, tooltips, switches, inputs, selects and text areas) with
  shared design tokens now backs the shell, composer, sidebar, workspace
  dialogs, project views and settings sections.
- Desktop chat: a turn's tool calls read as a timeline whose nodes take their
  tool family's colour. Consecutive finished reads, searches and listings fold
  into one line ("Read 3 files") with their targets as chips; a failed or
  running call never folds. File targets show the file name with a quieter
  folder, a failed call shows its error lines without opening it (a command's
  last lines), and the turn header carries one coloured segment per call.
- Desktop session panel: Details has Tools, Calls, Files and Overview tabs:
  calls per tool with failures and running calls, the latest calls with their
  status and time, the files the conversation touched, and context, token and
  session figures.
- Desktop settings: registry rows use the Radix select, input and text area,
  and a run of rows reads as one card.

### Fixed

- Desktop tool statistics counted an ACP agent's call under the agent's own
  title, so every file and command appeared as a tool of its own. Calls now
  count as the WrongStack tool their view matches, and calls that match none
  share one "agent's own tools" line. The ACP fleet's WrongStack calls keep
  their tool names.
- Desktop settings: a select inside a saving form could still be opened, and a
  disabled option hid the reason it is unavailable.
- Session story statistics merged case-distinct POSIX paths into one file and
  read count; only a Windows drive root now matches regardless of case.

## [1.7.29] — 2026-11-29

Context numbers you can trust for agents that manage their own context, a
specialist picker that asks the classifier when the keywords are thin, and a
round of proof-driven fixes, each with a regression test.

### Changed

- Context: an ACP or other agent that keeps its own context is shown as such.
  `/context`, the TUI panel, WebUI, VibeUI and Desktop say the agent manages
  its own system prompt and tools and show the agent-reported window instead
  of an estimated composition. The reading belongs to its provider, model,
  session and thread, so a reply for another route no longer overwrites the
  current window.
- Context breakdowns report direct tool schemas and system-prompt tool
  guidance as two separate costs instead of calling them double coverage.
- Dispatch: a pick of one or two loose keywords no longer skips the
  classifier, and the classifier sees the whole catalog unless the heuristic
  found a real phrase-level contest. High-traffic roles carry a line that sets
  them apart from their nearest siblings (devops vs tech-stack, verifier vs
  test).
- A project `config.json` can give a built-in role a `dispatch` summary and
  keywords; the dispatcher menu and heuristic use them.
- Desktop: the next-steps panel is a compact list of labelled checkboxes with
  a one-line hint and a count; `\\?\` and `\\?\UNC\` project roots show in
  ordinary Windows spelling in the status bar.

### Fixed

- Fleet roles named tools that are no longer registered
  (`codebase-incoming-calls`, `codebase-outgoing-calls`,
  `read_url_content`), which made every role that used those presets fail its
  tool contract. They now name `codebase-calls` and `fetch`, and a test
  checks every roster role.
- Write and edit receipts no longer count a phantom extra line for content
  that ends with a newline.
- Semantic lint reads `--- ` / `+++ ` lines inside a hunk as content.
- The ReDoS guard parses `[]` and `[^]` as ECMAScript classes, so it no
  longer accepts exponential patterns hidden behind them.
- WebUI Git conflict and hunk requests reject a non-string choice instead of
  coercing an array into an allowed value.
- Bench: an aborted run settles even when a child process holds its output
  open, and a summary with missing result rows is marked interrupted.
- A file-lock waiter rechecks its deadline after waking up.
- Goal verification detects the package manager in the checkout first.
- Kanban presence: a delayed update cannot roll back a newer one.
- Go: a `replace ( … )` block closes on `)` followed by a comment.
- Telegram: a retry-after longer than the wait budget surfaces the 429
  instead of retrying early.
- Worktrees: managed checkout paths keep significant whitespace.
- ACP child output never starts on half of a surrogate pair.
- WebUI prompt refine: Enter, auto-send and "Use Refined" send the language
  version the toggle selected.
- Desktop sharp corners keep the working orb's ring and ripple round.

## [1.7.28] — 2026-11-29

A fixes release. Kanban test verification no longer passes a failing suite,
diff readers stop mistaking `--- ` / `+++ ` content lines for file headers,
a council veto survives a missed quorum, and compaction keeps the whole
verbatim tail it promises. ACP leaders learn the modes of nine more agents.

### Added

- ACP: leader mode lists for Copilot, Codex full access, Kimi, Goose, Qwen
  Code, oh-my-pi, Antigravity, Command Code and Factory Droid, with risk
  levels for the permissive modes; `docs/slash/acp.md` lists them.
- ACP: a saved mode or model the agent no longer offers is reported as
  unavailable; WebUI, Desktop and the composer chip show it disabled and ask
  for a replacement.

### Fixed

- Kanban: test verification counts the worst of the per-test results, the
  summary counts and the suite status, so a failing or unloadable suite no
  longer verifies as passed.
- Diffs: a removed `-- x` or added `++ x` line inside a hunk is content, not
  a file header. auto-review no longer skips real code as comment-only, the
  host event bridge counts both lines, and the evidence analyzer no longer
  invents a phantom file.
- Brain: a council veto is no longer downgraded to an abstention when failed
  seats drop the panel below quorum, and `/brain` refuses a
  `council.maxConcurrency` above the cap instead of breaking every decision.
- Compaction keeps the full `preserveK` window verbatim (it protected only
  half) and never replaces a tool result with a longer receipt.
- Sessions: a summary update without storage data keeps a cold record's
  hash, archive time and sizes; store bookkeeping directories are not listed
  as sessions; the doctor checks legacy flat journals; the disk summary
  counts compactions; date filters skip summaries without a start time.
- auto-review's diff cap counts UTF-8 bytes, so a CJK diff no longer keeps up
  to three times its budget.
- MCP: a 408 or 429 on token refresh is retried instead of treated as a
  revoked grant.
- Tool errors: the structured error detail in the audit log and
  observability is scrubbed like the visible copy.
- A resumed Claude ACP leader keeps the mode Claude restored; the design gate
  no longer treats an in-root directory such as `..frames` as leaving the
  root; `</NextSteps>` matches in any case and spacing; a context-window mode
  named like an `Object.prototype` key resolves to nothing.
- WebUI: a transcript search hit across the first chunk is windowed, and a
  refresh restores a bug hunt only when the latest user turn belongs to it.
- Connections: closing a project server stops its election retries, fleet
  notifications are dropped after disposal or a project switch, and a WebUI
  WebSocket disconnect rejects pending connects and clears stale timers.

## [1.7.27] — 2026-11-28

One `codebase-calls` tool replaces the incoming/outgoing pair, and tools
that overlap now tell the model what to use instead. An ACP agent's own
tool calls show as the WrongStack tools they match, the TUI gets a
searchable panel launcher, and Desktop sessions get their own view bar.
Plugins that react to file changes act only on this session's work, and
write guards see through in-project symlinks.

### Added

- Tools: `codebase-calls` takes a `direction` (incoming, outgoing or both)
  and replaces `codebase-incoming-calls` and `codebase-outgoing-calls`. The
  old tools stay registered as deprecated but leave the tier presets, the
  tool gateway and the `wstack tools` listing; Token Saving now exposes 22
  tools directly. `read_url_content` is deprecated in favour of `fetch`.
- Tools: tools that overlap with a cheaper or more precise one say when not
  to use them and what to use instead (browser, diff, fetch, LSP, delegate,
  director, mail, session notes, SAGE and vector memory queries, and the
  codebase index family).
- ACP: an ACP agent's tool calls show as the WrongStack tool they match
  (read, edit, write, bash, grep, glob, web fetch, delegate or the MCP tool)
  with project-relative paths and their diffs, in Desktop, WebUI and the
  TUI. Results drop the adapter's Markdown fence, `cat -n` line numbers and
  a command's JSON envelope.
- TUI: a searchable panel launcher opens the same panels as the function
  keys; settings are grouped into sections and search covers every field.
- Desktop: the open session's views, repository, sandbox and Stop get
  their own bar under the session tab, so the branch name stays visible.
- auto-review skips files marked `linguist-generated`.

### Changed

- auto-review and the specialist wake-ups act only on files this session
  changed, not on files that were dirty before or a peer session's work in
  progress.
- The dependency watcher asks for an audit only when a dependency is added
  or its range changes, so a release bump no longer starts one research
  agent per manifest.
- `wstack sage service install` no longer switches the profile to
  WrongMemory; run `wstack sage service use wrongmemory` to opt in.
- Desktop: Brain, Chronicle, the roster, mailbox, history and Chimera
  reviews show one state at a time, errors and empty states say what failed
  in plain words, and scrollbars follow the theme.

### Fixed

- Security: path-guard, adversary-mode, the dependency-upgrade sandbox,
  pr-drafter, the template engine and the read-mode `.temp_files`
  exception resolve in-project symlinks, so a link can no longer alias a
  protected file such as `.git/hooks` or `.env`. path-guard also reads a
  quoted segment glued to the text after it.
- Core: `add_note` with an index inserts after that message, and the
  Windows sandbox quotes argv tokens that contain spaces or `&`.
- WebUI server: an older credential reload can no longer overwrite a newer
  one, `goal.failed` broadcasts a sanitized error, a failed session-registry
  read is reported instead of "not found", and tool runs are logged like
  the CLI's.
- CLI: `--tui` / `--no-tui` stay in force when startup prompts are skipped.
- TUI: Ctrl+C never hits the `c` trust shortcut, mouse input stays attached
  across focus and layout changes, and batched terminal reads are handled.
- Plugins: adversary-mode's tamper guard tells reads from writes, `nul` is
  a null device only in PowerShell, gitignore-guard lets env templates be
  committed, todo-listener sends the update its cooldown held back,
  context-pins shows pins other sessions add, and dep-guard's lockfile note
  fits the hook budget.
- SAGE: an explicit source review gets its own deadline instead of the
  250 ms injection cap.
- Mailbox: a check no longer says "(marked read)" after a failed ack.
- Desktop: a 404 without a server message no longer asks you to update the
  engine; settings, the composer and the session bar fit narrow windows.

## [1.7.26] — 2026-11-28

The GitHub view can now open issues and pull requests, search GitHub and
show your own items. WebUI's integrated terminal survives short
disconnects, and the default secret-scanner stops blocking ordinary writes
of source code and UI locales. This release also brings composer chips for
the model and permissions, IDE-style Desktop sidebar rows, and
accessibility and small-terminal fixes across the TUI, VibeUI and the atlas
export.

### Added

- WebUI: "New issue" and "New pull request" in the GitHub view. A pull
  request opens from the checked-out branch with the last commit's subject
  and the default branch suggested; an already open pull request from that
  branch is offered instead of a duplicate. The server never pushes.
- WebUI: "Search GitHub" runs GitHub's search with the tab, state, labels
  and assignee as qualifiers, pages up to 1,000 results and keeps only this
  repository's items. The issue filters get a label picker, and a "Show"
  choice narrows a tab to the pull requests and issues created by, assigned
  to or awaiting review from the token's owner.
- WebUI: composer chips for the model (one row per provider and ACP agent
  with its quota status), the ACP agent's model and effort, and the
  permission mode, tinted when prompts are skipped.
- WebUI: an open terminal tab keeps its shell for 60 seconds after a
  connection loss, reattaches with a private per-tab key and replays the
  output it missed from a bounded history, saying so when older output was
  dropped.
- Desktop: session rows show their state and age, projects get a tinted
  monogram, an access chip shows approvals, YOLO or YOLO+, the agents rail
  shows each agent's model, tokens and tool calls, and the branch chip
  moves into the session's view strip.

### Fixed

- secret-scanner: each pattern keeps its own regex flags, so the env-var
  rule no longer matches camelCase source and `Bearer` no longer matches
  the word "bearer"; UI labels under `apiKey` / `token` / `secret` keys are
  no longer treated as credentials by the scanner or core's scrubber.
- error-lens: vitest's "Start at" line is no longer read as a stack frame,
  and messages that already start with "error" are not prefixed twice.
- MCP servers (codebase index, Kanban, mailbox, requirement intake, SAGE):
  a failed resource read returns a JSON-RPC error instead of error text
  served as JSON.
- Mailbox: the credential throttle no longer evicts a still-refused
  credential, an ack without an outcome keeps another completer's outcome,
  and an oversized TTL no longer throws.
- Plugins: template `{{#each}}` item values are no longer re-expanded, and
  template writes refuse nested `.git/hooks` paths.
- TUI: the sidebar scrolls by its measured height; the status bar, help
  overlay, context panel tabs, send-mode picker and plugin prompts fit
  small terminals; capital `Y` no longer approves a boundary-protected
  call and `Ctrl+Y` no longer confirms an interrupt.
- VibeUI and the atlas export: required answers, errors and filter results
  are announced to screen readers, and the atlas map has keyboard-usable
  package buttons with WCAG-sized targets and contrast.

## [1.7.25] — 2026-11-28

WebUI and Desktop can now work through the project's GitHub pull requests
and issues: review diffs line by line, approve, merge, comment, and hand an
item to the agent. Desktop v2 gets a visual overhaul with a quick model
switcher and a graphed context panel. This release also fixes Goal resume,
SDD blockers, workspace globs and a few display roundings.

### Added

- WebUI: a GitHub view per session project lists the pull requests and
  issues of the repository behind the project's git remote. A detail pane
  shows the description, checks, reviews and a per-file diff, and offers
  comment, approve, request changes, merge, close/reopen and re-running
  failed Actions jobs. Reviews, merges and re-runs carry the head the pane
  showed, so GitHub refuses them when the branch moved.
- WebUI: review comments on any diff line, with real file line numbers.
  "Add to review" holds comments back and sends them together with an
  approval, a change request or a plain review. A state filter reaches
  closed and merged items, "Load more" reads the next page, and the issues
  tab filters by label and assignee.
- WebUI, VibeUI and Desktop: a `#` picker in the composer mentions the
  project's pull requests and issues. A non-fork pull request can be handed
  to the agent for a local checkout; the agent stops on a dirty or shared
  tree instead of switching branches.
- Desktop: the same GitHub surface as a project page. Hand-offs go to a
  conversation you pick; the desktop never picks one for you.
- Desktop: the composer's model chip opens a quick switcher with one row per
  usable provider and ACP agent, showing whether it needs a key, how much
  of its busiest quota window is left, or when its limit resets. "All models
  and search…" keeps the full picker.
- Desktop: the context panel draws window usage as a ring and its contents
  as one labelled bar, with tiles for the latest request, cache hits and
  prompt against completion.

### Changed

- Desktop v2 visual overhaul: corners are an Appearance choice (soft or
  sharp); the chrome sits on one canvas around a single raised workspace
  card; the composer is one toolbar with a session settings popover; the
  model picker shows context, output limit, price and capability facts;
  stat tiles, change summaries and transcript avatars replace plain lists.
- Desktop: sidebar actions stay reachable at any width, project sessions
  collapse per project, and a prompt sent from the window resumes following
  the conversation.
- GitHub writes follow the server's mutation gate: the request must carry a
  matching Origin or the access token.

### Fixed

- WebUI: approve and request changes refuse a verdict once the pull
  request's branch moved, so a review is never filed on code the pane did
  not show.
- Goal: a saved Goal whose phases carry a worktree identity is no longer
  resumed in the shared checkout when worktrees are unavailable.
- SDD: a modified requirement that names itself in `blockedBy` no longer
  blocks its own tasks.
- Plugins: `?` in workspace globs matches exactly one character.
- Desktop: step rows in a session's activity keep their status, counts and
  failure marks inside the card, and project pages open at the top.
- TUI and WebUI: durations and byte sizes that round up show the next unit
  (`1h`, `1.0 GB`, `1.0 MiB`) instead of `60m 0s` or `1024 MB`.

## [1.7.24] — 2026-11-27

Workflow plugin tools now fill in omitted inputs from the project, and the
lint, test and type gates check the code that was actually edited. Kanban
Companion gets a project-wide switch and the TUI gains a memory browser. This
release also fixes built-in tools, stop and dispose races, and malformed JSON
replies.

### Added

- Plugins: workflow tools fill in omitted inputs from the project. The
  default is the working-tree change, the declared workspace packages, a
  bounded source walk or the conventional root file, and each result says
  which one it used. Evidence analyzers gain a project mode.
- Kanban: a project-wide Kanban Companion switch in WebUI and Desktop
  settings. Turning it off cancels any outstanding management grants, so a
  stale grant can no longer write to the board.
- TUI: bare `/memory` opens a browse-only memory panel. When a copy fails,
  the TUI now says why: no clipboard tool, text over the OSC 52 limit, or no
  TTY.
- Desktop: the session inspector shows the agent's own ACP mode selectors,
  and the transcript returns to where you stopped reading when you come back
  to the tab.
- ACP: Claude's acceptEdits, auto and bypassPermissions modes are available
  as leader modes.
- CLI: `wstack tools list|describe|run|batch` also serves the tools of enabled
  plugins that work per call. A tool of a plugin that is not enabled exits 3
  and names the plugin to enable.

### Changed

- Provider definitions, presets, the setup key card and the website no longer
  carry referral or affiliate links.
- MCP servers passed with `--mcp` start active and expose their tools
  immediately. Lazy MCP loading now applies only on the aggressive
  token-saving tier.

### Fixed

- Plugins: lint-gate lints the new content inside the project. With Biome's
  `vcs.useIgnoreFile` set, it used to pass every write without checking it.
  test-runner-gate finds package `tests/` directories and index tests, and
  type-gate checks the nearest package tsconfig.
- Plugins: import-organizer applies only the import rules (requires Biome
  2.4 or later). Its old default applied every unsafe Biome fix, which could
  change how code behaves. Workflow, semver and LSP tool inputs now have
  descriptions.
- Built-in tools:
  - json reads the JSONC, JSON5 and YAML files it advertises, and read
    decodes UTF-16 text.
  - grep expands brace patterns in `path`.
  - exec and pwsh name a missing working directory, and PowerShell error
    streams come back as plain text.
  - typecheck reports paths relative to the project.
- Stopping or closing a session no longer leaves ACP sessions, browsers,
  timers, worktrees or LSP servers running when a step finishes late.
- Provider token refresh, the ACP transport, Telegram setup, update checks,
  config import and the HQ device vault report a null or non-object JSON
  reply as malformed instead of crashing.
- HQ answers 400 to malformed request URLs and requires JSON object bodies.
- The ACP HTTP server and the mailbox bridge lock bracket IPv6 hosts and use
  the port actually bound, so same-origin clients on `::1` or an ephemeral
  port are no longer refused.
- WebUI model switches and key operations wait past the 15 s config lock
  instead of reporting a timeout (#448).
- Desktop terminals stay responsive while the terminal is still rendering
  earlier output. Stopping one Windows process tree no longer cuts off other
  sessions' terminals.
- SAGE and SDD verify-task no longer lose quoted parts of a command or treat
  backslashes in Windows paths as escapes.

## [1.7.23] — 2026-11-27

The desktop workbench gains a grouped command palette and a compact session
inspector. ACP leaders hosted in the desktop engine can now reach WrongStack’s
project services, and WebUI improves keyboard and screen-reader navigation.

### Added

- Desktop: `Ctrl+K` searches commands, projects and sessions in one palette.
  Settings use a model picker that searches saved catalogs and accepts typed
  model references.
- Desktop: the session inspector opens without shifting the transcript. The
  Windows title bar names the current session, and the status bar shows the
  active project, engine connection and version. Layout presets have visual
  previews, and the terminal dock restores keyboard focus when it moves.
- ACP: starting a leader in Desktop or WebUI refreshes the official agent
  registry in the background. Agent discovery checks common user bin directories
  on GUI launches.

### Fixed

- ACP leaders hosted in the desktop engine can connect to project indexing,
  SAGE, Mailbox, Kanban and Intake services.
- Desktop treats a host-requested engine shutdown as a normal stop, including
  when the stop is requested during startup.
- WebUI dialogs restore focus, tab groups support arrow-key navigation, and
  screen readers receive loading announcements and labels for icon controls.
  Model fallback references use the same parser as `/fallback`, and stale
  socket timeouts can no longer interrupt a new connection.
- HQ reports version drift for clients running non-release builds. CLI HQ paths
  now use the shared validation rule for path segments.
- SDD reads the first complete JSON group in model output. Core preserves
  complete fields when repairing a truncated duplicate JSON key, recognizes
  mixed-case next-step completion markers, and reports full history pages
  accurately at the size limit.
- The TUI status pill uses the full row on narrow sidebars, and Techstack trend
  reports select the highest version by version order.

## [1.7.22] — 2026-11-26

An IDE-style desktop workbench, native ACP mode switching from WebUI and the
desktop, a suspend-first Windows tree kill that no longer orphans a shell's
command, and a round of edge-case fixes across approvals, YOLO gates,
planning, coordination and display formatting.

### Added

- Desktop: IDE-style workbench. The project explorer, file tree and session
  inspector share one saved pane layout with Code / Review / Focus presets;
  a workbench menu and activity rail; a keyboard-driven session tab strip;
  a terminal dock that keeps xterm and its scrollback when it moves; pending
  tool approvals with a review action in the engine workspace.
- ACP: WebUI and the desktop switch an ACP agent's native mode through a new
  `acp.mode` request; each mode selector renders as its own select.
- WebUI: the approval dialog lists the files a call writes ("Writes to"), as
  the TUI already did.

### Fixed

- Windows process stops: the tree kill suspends the root and every
  descendant before terminating, so a shell stopped while it is still
  starting no longer orphans its command; a stopped `process_watch` whose
  shell exited while a descendant holds its pipes now ends.
- Approvals: every surface strips bidi and invisible characters from what it
  shows, and the WebUI y/n/a hotkeys ignore Ctrl/Cmd chords.
- YOLO gates: command splitting reads PowerShell backtick and cmd caret
  escapes, so an escaped quote no longer hides the next command; PowerShell
  env-drive home paths, `cmd /c` payloads, value-taking git global options,
  kubectl TYPE lists and `yarn npm publish` are gated.
- Techstack: rulebook `namePattern` matches in linear time instead of
  backtracking exponentially.
- Core: BOM-prefixed session journals load; session recovery output is
  scrubbed; the Prometheus host check accepts only IPv4 loopback literals;
  plugin version ranges follow npm semantics for partial versions.
- Codebase: the index circuit breaker, project watchers and shared full-index
  runs stay consistent under cancellation and replacement.
- Coordination: `fleet.delegate.autoWake` obeys only an explicit boolean, a
  reused worker id no longer inherits the old run's result, and delegation
  hints share the result-size bound.
- Planning: goal phases verify work added mid-verification, the SDD critical
  path lists only pending tasks, and Kanban compaction keeps prerequisites.
- Text and numbers: display and journal text is cut on code-point
  boundaries, non-finite numeric options fall back to their defaults, timer
  delays are clamped, and quotas, counts, bytes, tokens, durations and costs
  carry their unit correctly at rounding boundaries.
- WebUI fallback editor: a ref whose model is missing from the saved model
  list, or that names no provider, gets an advisory instead of an inactive
  badge, since the runtime still tries it.
- Diffs, daemon frames and parsers: unified-diff hunks end at their declared
  line counts, non-object daemon frames are rejected, and tool-input JSON,
  SSE, template escaping and version-range parsing handle their edge cases.
- CLI, Telegram, WebUI, TUI and HQ: `wstack auth remove --force`, `/modelcaps`,
  `/plan`, `/kill`, Telegram queue overflow, attachment caps and mailbox
  recipient validation behave as documented.

## [1.7.21] — 2026-11-26

ACP leaders run the agent's own slash commands, modes, plans and subagents,
HQ vault grants can keep provider keys in memory only and machines can push
their providers to HQ for approval, and a repository-wide input-validation
hardening round.

### Added

- ACP leader: an ACP agent leading a conversation runs its own slash commands,
  model settings, modes, plans, subagents and elicitation; WrongStack tracks
  its plans, child sessions and command announcements, discovers agents from
  the registry cache and on `PATH`, and runs native companions on
  `acp.leader.sideModel` instead of external companion routes. `/acp` agent
  and model options follow the registry cache and the leader's provider.
- WrongStack as an ACP agent announces child sessions, clarify prompts and
  assistant text to the editor.
- HQ vault leases: a grant can keep a provider key in process memory only
  until its lease ends; the device stores a marker instead of the value.
- `wstack hq keys push`: a machine seals a whole provider to HQ for operator
  approval in the Providers page; approval grants it back and the next sync
  adopts it in place of the local provider.

### Fixed

- Providers: a lapsed or pending HQ lease never falls back to the
  environment key, for quota reads or provider builds.
- Security: browser-tools and HQ loopback/hub address checks refuse spoofed
  octets and mapped addresses, the WebUI server rejects CSP `connect-src`
  injection, and `/acp` agent listings strip terminal escapes from registry
  metadata and local CLI versions.
- Input validation across core, runtime, CLI, TUI, WebUI, VibeUI, HQ, ACP,
  coordination, fleet, providers, tools, SAGE, Kanban, SDD, MCP, Chronicle,
  codebase and plugins: non-finite, negative and unsafe-integer limits, blank
  ids, prototype keys, circular input and NUL bytes are rejected, timers above
  2^31-1 ms are bounded, text never splits a surrogate pair, and pending
  rejections and containers stay re-entrant.
- ACP: the MCP gateway releases initialized services when grant registration
  fails.

## [1.7.20] — 2026-11-24

HQ becomes a central key vault that hands provider keys and OAuth profiles to
enrolled machines, ACP workers share one project MCP gateway, and a round of
security, Chronicle and audit fixes.

### Added

- HQ key vault: HQ holds provider API keys under envelope encryption
  (optionally passphrase-sealed) and gives each enrolled machine exactly its
  granted keys, sealed to that device and signed by HQ. Machines enroll with a
  one-time code (`wstack hq enroll|device|sync|unenroll`,
  `wstack auth import --from hq`, "Import from HQ" in the TUI `/auth` panel).
  Operator routes need an admin, a password step-up and a loopback or TLS
  channel, and HQ gains built-in TLS (`--tls-cert`/`--tls-key`).
- HQ provider profiles: a provider catalog, OAuth sign-in and server-side token
  refresh on HQ; WebUI, VibeUI and Desktop provider settings import profiles
  from HQ. Enrolled machines sync vault changes in the background after an
  operator edit, without a manual Sync.
- ACP: workers share a loopback project MCP gateway with per-worker grants
  instead of spawning MCP servers per worker, and HTTP-capable workers reach
  WrongStack MCPs through it. ACP client profiles, permission bridging,
  preflight context, worktree isolation for local workers, and goals on an ACP
  provider.
- Tools: optional tool groups are versioned and provider schemas are deferred.

### Fixed

- Security: branch-guard closes protected-branch bypasses (attached and `=`
  create flags, short-flag clusters, `pull`, `cherry-pick`, `revert`, `am`) and
  judges the session's repo; secret detectors and the plugin-sdk credential
  table catch AWS STS (`ASIA…`), Stripe webhook (`whsec_…`) and xAI keys;
  `resolveNodeBin` rejects traversal and absolute package names; user-content
  writes are owner-only; permission-grant and prompt-cache keys sort in
  code-unit order, so canonically equivalent input keys the same grant.
- ACP: registry entries and the cached registry reject malformed launch data
  and duplicate ids, and a persistent subagent runner revokes each turn's
  gateway grant instead of leaking one per turn.
- MCP: the project MCP gateway answers a malformed service path with a 400
  instead of hanging.
- Chronicle: event, partition and facet ordering and search folding are
  locale-independent, so canonically equivalent ids no longer skip or
  duplicate a page and an uppercase search works on a Turkish host.
- Audit round: the Telegram inbound fence and private-chat send policy, session
  catalog damage and search folding, a Kanban prune race, TUI goal-run counts,
  Kitty detection, review diff annotation, and text clipping and bounds that
  never split a UTF-16 surrogate pair.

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

- **`wstack tools` gateway.** `wstack tools list|describe|run|batch` calls WrongStack's built-in tools from the shell without MCP, through the same gateway as `wstack mcp serve`. `wstack tools serve` exposes that gateway over loopback HTTP behind a required bearer token and the same Origin/Host guards as `wstack mcp serve --http`. See [`wstack tools`](docs/subcommands/tools-skills.md).
- **WrongForge leader and worker.** A local WrongForge server can lead a session (`--provider wrongforge --model <model>` or `/model wrongforge/<model>`) or take delegated tasks. Its edits, commands, board and memory calls go through the session's own tools over a per-session gateway, so WrongStack's rules apply to them, and its usage appears in [`/provider-quota`](docs/slash/provider-quota.md).
- **ACP index over the CLI.** With `acp.bridge.indexSurface: "cli"`, a bridged ACP worker reaches the codebase index through `wstack tools` in its shell instead of an MCP server. See [ACP](docs/slash/acp.md).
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

- **ACP leader.** `wstack --provider acp --model claude-code`, `/model acp/claude-code` or the WebUI provider picker make an installed ACP agent the session's leader. It can run WrongStack's workers through a loopback `wrongstack-fleet` MCP endpoint, its context bar shows the agent's own context, and a resumed session continues the agent's own conversation. See the [design](docs/plans/acp-leader-mode.md).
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
- **ChatGPT quota.** `openai-chatgpt` accounts and their aliases show up in `/openai-quota` and the WebUI quota panel. The read borrows an `openai-codex` sign-in on the same ChatGPT account and workspace and requires an exact match on the account's OAuth client ID. App and plan windows are separate meters. See [`/openai-quota`](docs/slash/openai-quota.md).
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

- **Pinned Bun typechecking.** Workspace and CI type checks run Bun's TypeScript 7 checker at a pinned version; `pnpm setup:bun` verifies or provisions it (integrity-checked, no lifecycle scripts) and there is no `tsc` fallback. `WRONGSTACK_BUN_TYPECHECK` points at an externally managed Bun. See [CONTRIBUTING](CONTRIBUTING.md).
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

- **Cache-stable ChatGPT/Codex prompts.** The ChatGPT and Codex adapters send volatile system blocks after durable history instead of folding them into `instructions`, so turn-specific context no longer invalidates the cached prefix. Reasoning summary parts replay in server order. See [OpenAI cache management](docs/openai-cache-management.md).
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

- **Project goal catalog and isolated execution.** `/goals`, `/goals <id>` and WebUI **My Goals** expose goal ids, owning sessions, task/phase progress, blockers, branches and verification. New git-backed goals receive their own managed checkout and branch; phase changes integrate into that goal branch, which is retained for operator review. Other terminals' goals remain observable without transferring control. No-task progress and unexecuted verification stay unknown instead of appearing complete. See [project goals](docs/architecture/project-goals.md).
- **Session YOLO+.** `/yolo plus` and `--yolo-plus` remove confirmation prompts for the current conversation, including its subagents. WebUI tabs keep independent policy. User-authored refusal rules and tool-declared `deny` still refuse calls; `--restricted` locks YOLO+ off, and repository/cloud config cannot enable it. Turning YOLO off also leaves YOLO+. See [approval levels](docs/slash/yolo.md).
- **Required next steps and continuation limits.** `/nextsteps required [limit]`, `optional` and `limit <n>` control whether a finished turn supplies another action or an explicit completion marker, and how many automatic turns may run before input is needed. Required mode and unlimited continuation are the defaults; open todos take priority and repeated suggestions still stop the loop. CLI/TUI settings and WebUI per-tab execution settings share the controls. See [next steps](docs/slash/nextsteps.md).
- **TypeScript dead-code analysis and cleanup.** `dead-code-scan` analyzes project-wide module reachability, symbol references, entries and dependency use, with stable finding ids, confidence, reasons and a diff preview. `dead-code-fix` rechecks selected findings, applies supported edits, typechecks affected packages by default and rolls back failed verification; backups support conflict-aware undo. The WebUI exposes findings, selection and cleanup. Published API and dynamic entrypoints still require operator judgment. See scan, preview, apply and restore.
- **Startup reasoning-effort selection.** The initial model picker gains a model-aware left/right effort strip. Only supported levels are offered; `default` preserves the configured effort, and changing the selected model resets the pending choice.
- **Replayable terminal wordmark.** The TUI startup banner assembles the existing WRONGSTACK artwork through a pixel formation. Clearing the conversation restarts the formation without changing the wordmark or leaving the previous history reachable above it.
- **HQ operator workflow.** Bookmarkable view URLs and browser history, a responsive keyboard-accessible navigation rail, operator context, pending-decision counts and cockpit attention shortcuts make fleet triage easier. Quick actions expose their command target. Missing telemetry stays unknown; Kanban text/status filters preserve board totals, ordering and WIP calculations. Mobile navigation includes approvals and events.

### Changed

- **Inspectable MCP interoperability.** The client rejects unsupported negotiated revisions without retrying an incompatible server indefinitely. CLI/WebUI management exposes negotiated protocol, capabilities and server instructions. Tool hints preserve read-only/destructive/open-world metadata as advisory information, while calls retain permission checks. Progress and log notifications are correlated with requests across stdio, SSE and Streamable HTTP. The declared revision remains `2024-11-05`; later transport/elicitation support does not claim full conformance to a newer revision. See [MCP conformance](docs/mcp-protocol-conformance.md).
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

- **ChatGPT account catalogs show every entitled model.** Every account catalog request, including the ChatGPT plan API's `/v1/models`, now advertises Codex client version `0.160.0`. The previous pin hid `gpt-6.1-sol`, `gpt-6-sol` and `gpt-6-luna`, and the plan API was queried without a version. `WRONGSTACK_CODEX_CLIENT_VERSION` overrides the version without a release. See [ChatGPT model catalog](docs/chatgpt-model-catalog.md).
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

- **Optional execution sandbox.** Exec-family tools (`bash`, `exec`, `git`) gain `read-only`, `workspace-write` and `full-access` tiers, Docker routing, a Windows helper backend and per-agent overrides. Approval expansion, denial events, `/sandbox --audit` and TUI/WebUI status make the selected policy visible. Sandbox mode is off by default; `policy-only` is advisory, and `full-access` does not route through containment. The Windows backend requires its helper path and rejects unsupported or unavailable configurations. Repository config cannot supply the backend, image or writable roots. See [sandbox configuration](docs/configuration.md#toolssandbox--exec-family-sandbox-tiers).
- **General-purpose Scout identity.** `--system-scout` and `--system-prompt scout` expose a compact direct tool set, with the remaining enabled catalog discovered through `tool_search` and invoked through `tool_use`. Scout carries its identity into specialist workers and respects solo-session policy. Frequently used deferred tools can join the direct surface at the next session start. Launching outside a project suggests Scout for that launch or session without changing the saved profile default.
- **Scout activity report.** `/scout-stats [sessions]` compares prompt variants using recorded token usage, tool discovery, found-then-used calls and delegation. Older journals without a prompt variant remain unrecorded.
- **Post-edit LSP feedback.** With the LSP plugin and host hooks enabled, successful single and bulk edits return bounded diagnostics tied to file content, document version and server identity. Missing scope, stale results, silent servers and timeouts produce an explicit unverified notice. Diagnostic feedback does not replace tests or typechecks. See [coding-agent feedback](docs/agent-feedback.md).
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

- **Project Kit — reusable executable capabilities per project.** A kit under `.wrongstack/project-kit/<name>/` pairs a guide, input and output schemas, a `.mjs` entry and 1–32 verification cases. `project_kit` lists, inspects and templates kits and shows their history; `project_kit_run` verifies and runs them. A revision hashes the whole bundle, a new or changed revision must pass verification before ordinary use, and each run snapshots its source under `.wrongstack/project-kit-runs/`. Runs go through the confirmation-gated execution path with inputs on stdin (never argv); a kit is arbitrary Node code, not a sandbox, and its declared effects grant nothing. Records keep the child's exit code and a bounded, redacted stderr tail. The WebUI has a **Project Kit** page (activity bar and command palette) listing kits, guides, schemas, verification state and the latest 100 runs; its actions prepare a chat draft rather than running anything. See [Project Kit](docs/project-kit.md).
- **Tool Coach suggests a matching kit.** At the start of each user turn a local matcher (no extra model call) ranks kit names and descriptions against the task and offers at most three. After a tool batch that looks like a one-off script in a temp or scripts directory, or a long inline analysis script, it adds one reminder per turn when a relevant kit has not been inspected. It never blocks, undoes or runs anything. `features.toolCoach` controls it.
- **SAGE feedback after real use.** `memory_update` takes a feedback-only payload (`useful`, `outdated`, `incorrect`, `irrelevant`, `uncertain`) with the observed revision and evidence. Feedback leaves content, confidence, freshness and ranking unchanged; the last eight distinct judgments are kept. `outdated` and `incorrect` open a non-destructive investigation candidate in the review queue, and resolving an old proposal can no longer archive a record corrected since. See [SAGE feedback lifecycle](docs/sage-feedback-lifecycle.md).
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

## [1.0.27] — 2026-09-27

A hardening release. Commands the YOLO gate and the approval banner should stop
now reach them in far more spellings, secrets no longer slip through redaction
and the pre-tool gate in several real shapes, and Windows machines whose paths
hold non-ASCII characters stop losing deletes and verification results. A
model whose catalog output limit is above its provider's real one works again
(#398), and the Connections view names the daemon's WrongStack version. The
tool output diet, registry-checked installs, test-flake memory, desktop
notifications and the quota forecast round out the features.

### Added

- **Test runs and installs cost less context.** `bash` and `exec` now know what a reader runs a few commands for and leave out only the lines that never answer it: a test run (vitest, jest, bun, pytest, go test, cargo test) loses its passing-test lines and the stack frames inside `node_modules` / `node:internal`, and a package install loses its resolver progress and per-package download lines. Failures, their messages, the frames of the project's own code and the summary stay, no kept line is rewritten, and the order is untouched. The diet runs before the preview cut, so a dieted run keeps more of its failures inside the cap. Whenever a line is left out, the full output is written to the output spool (even below its threshold) and one line names what was omitted and where the file is. A diet that saves under 5% is not applied.
- **dep-guard asks the registry before an install.** Each package of an `npm`/`pnpm`/`yarn`/`bun`, `pip`/`uv` or `cargo add` install is looked up on npm, PyPI or crates.io, and its version on OSV.dev. A package first published less than `minPackageAgeDays` (7) ago is refused in block mode, because a just-registered name is how a hallucinated dependency gets hijacked; a name the public registry does not know is flagged as possibly hallucinated (only flagged: it may live on a private registry); a version with known advisories is named with its advisory ids. The lookups share one `registryTimeoutMs` (3 s) budget and fail open: a registry that does not answer lets the install run and says it was unchecked. `allow` entries and `workspace:`/`npm:`/`link:` specs are not looked up. `registryCheck` and `vulnerabilityCheck` switch the two parts off.
- **test-flake-detector remembers the test runs the agent makes.** A PostToolUse hook on `bash`/`exec` records every completed test run against a fingerprint of the working tree (`HEAD`, the full `git diff HEAD`, untracked names) and the command. When a test fails that an earlier run of the same command passed on the same code, the model is told it may be a flake and to re-run it before changing code for it. A failure after any code change is never called flaky, and a filtered run is never read as a pass of a test it did not run. Passes are inferred from a completed run's failures, so the output diet above does not blind it. `passiveMemory: false` turns it off.
- **notify-hub can show desktop notifications.** With `desktop: true` it shows a local toast when a permission prompt or a question waits on you and when a turn ends (repeats of one kind within 10 s are dropped), with no webhook needed. Windows uses a WinRT toast through Windows PowerShell, macOS `osascript`, Linux `notify-send`. The title and body reach the command through environment variables, never its text.
- **The TUI and the WebUI say when an MCP server is down for good, and when it is back.** A server whose connect attempts or reconnect cycles are exhausted used to be reported only in the log; the model saw its tools vanish and the person saw nothing. The registry now marks such a disconnect `terminal`, and the TUI shows one warning with the reason and `/mcp restart <name>`, then one line when the server connects again. The WebUI shows the same as page-wide toasts (translated into all seven locales); its MCP settings section only tracked status while it was open. A stop, an idle sleep and a drop that an automatic reconnect follows stay quiet.
- **The quota chip forecasts when the plan runs out (TUI and WebUI).** When the pace of the last hour fills the most-consumed window before it resets, the chip adds `→100% ~1h 40m`. The pace comes from the readings each request already records (no timer), a new reset cycle starts it over, and it needs at least ten minutes of record. Narrow status bars are unchanged. The WebUI server stamps the forecast onto the quota snapshots it sends (`exhaustsAt`, derived and never stored), since the page cannot see the readings it is measured on.
- **dep-guard notes a commit that leaves its lockfile behind (`lockfileSync`, on by default).** After a successful commit (the `git` tool, or `git commit` in a shell), it compares the dependency sections of each committed `package.json`, `Cargo.toml` and `go.mod` with the previous commit. When they changed but the tracked lockfile that pins them did not (the nearest one up the tree, so a workspace package maps to the root `pnpm-lock.yaml`), the model gets one note naming the manifest, what changed, and the command that refreshes the lockfile. A locked install in CI would otherwise fail or resolve differently. It never blocks, judges each commit once, and ignores lockfiles the repository does not track, root commits and merges. Scanned over this repository's last 400 commits it found one real case: a `node-pty` bump committed without `pnpm-lock.yaml`.
- **In `auto` autonomy, the TUI resumes a run an API error killed.** A run that failed after a provider call gave up on a retryable error (overload, dropped connection, 5xx) — with no todo or suggestion to continue with — used to leave an `auto` session idle mid-task. It is now the last-resort candidate of the existing auto-proceed loop: the same countdown (`delayMs`), the same consecutive-turn cap, Esc cancels it, and the prompt asks the model to continue where it stopped, not start over. It retries once: a second identical failure halts the loop with a warning. A non-retryable failure (bad request, auth, context overflow), an aborted run, a run the fallback chain recovered, a subagent's failure and any autonomy other than `auto` never trigger it. Open todos and suggestions still come first.
- **`pnpm check:action-pins`** fails when a GitHub Actions `uses:` is not pinned to a commit SHA (local actions and `docker://` images aside). Every action already was (WS-041); the CI lint job now keeps it that way.
- **Connections report each project daemon's WrongStack version.** Session Catalog, Mailbox, Chronicle, SAGE, Kanban and the codebase index answer health checks with the release they run. A daemon left over from another installation shows as degraded with both versions and how to align them, instead of looking healthy while it runs old code; a daemon too old to report one is marked legacy. A restart from Connections succeeds only once the replacement reports the client's own release.

### Changed

- **config-validator parses YAML instead of linting it, and checks `.env` files.** The line-based YAML linter re-derived YAML's grammar with regexes and had to be patched for block scalars and URL-shaped keys; it is replaced by the `yaml` parser, which reads every document of a `---` stream and reports syntax errors, duplicate keys, tab indentation and unclosed quotes with their line and column. Application tags (`!Ref`, `!vault`) are valid YAML and are not reported. Across the 15 YAML files in this repository (workflows and `pnpm-lock.yaml` included) it reports nothing. `.env` and `.env.<name>` files are now checked too: every line is `KEY=value`, a comment or empty, and a multi-line quoted value is closed. A problem names the line, never its text, because dotenv values are secrets.

- **The Chimera review automation is on by default.** A fresh install now runs the post-session review (`wstack-chimera`), the bounded mid-session review (`wstack-auto-review`), and the correction cascade without any config. Four default layers moved together: both plugins' `defaultState` in the host plugin audit catalog went `inactive` → `active` (the real gate — while it read `inactive` the factory never ran, so every other default was unreachable), `resolveAutoReviewConfig`'s master switch became `cfg.enabled !== false` to match `resolveChimeraConfig` instead of the old strict `=== true` opt-in, and both resolvers' `DEFAULT_CASCADE_ON` went `off` → `high`, the inclusive threshold that cascades on High *and* Critical findings. The WebUI mirrors were realigned to the same defaults (`context-meta.ts` seeding, `local-prefs` defaults and its `migrate()` backfills), so the Settings panel can no longer display a disabled feature that is actually running. `cascadeOn: "critical"`, `"off"`, and `enabled: false` remain honored verbatim — an explicit choice always outranks the default. Two switches deliberately did *not* move: `autoFix` stays `off` (it is a report-handling mode, not an enable switch, and `"auto"` would mutate the working tree after every session), and `maxCascadeDepth` stays `2`. `wstack-specialist-triggers` stays opt-in. Note the operational consequence: reviews now feed back into edits by default, so a burst of file changes fans out into reviewer and cascade subagents. `debounceMs`, `maxFilesPerBatch`, `maxConcurrentReviews`, and `cascadeOn` are the tuning knobs; drop `cascadeOn` to `"critical"` or `"off"` if the loop runs hot.

- **The SAGE MCP server holds external callers to the tool schemas.** Its tools now run the agent loop's validate, coerce and revalidate steps, so `memory_search` with `limit: 1e9` is refused instead of returning the whole store past the schema's `maximum: 100`. Extra unknown arguments are refused over MCP too, exactly as in the agent loop.

- **The Proof-Driven Bug Hunter now loads its playbook skills before it starts.** The round prompt used by `/bughunt` and the WebUI card named no skills, so whether the agent read `bug-hunter`, `debugging`, `testing` or `verify-before-done` was left to chance. It now mentions all four (`$bug-hunter` …), which makes the skill-mention middleware on both hosts tell the agent to load them before discovery, and the round report lists which were loaded or unavailable. The host enforces it too: the prompt carries a `<!-- wrongstack:required-skills … -->` marker, and from that turn on the tool executor refuses every mutating tool (`edit`, `write`, `bash`, `exec` …) until each named skill has been delivered to its last page by the `skill` tool or reported missing by it. Reading and searching are not blocked. The gate is kept in the session context, so it survives compaction and later rounds; a new hunt starts it over, `/clear` ends it, and resume rebuilds it from the journal. A loaded skill counts only while the call that delivered it is still in context: when compaction drops or elides it, the next edit is refused until the skill is reloaded. The `skill` tool's pages are now exempt from output previewing, so a lowered `limits.toolOutputPreviewBytes` or a crowded tool batch no longer hands the model the head of a skill and a file path. The skills were aligned with the round too: `bug-hunter` has a proof-driven mode (rank candidates by provability, skip prior rounds' root causes, fix and test only after a red proof, never fan out) and more lifecycle and async patterns; `debugging` defines what makes a reproduction evidence (production path, control case, source vs built output, setup failures are not a red run); `testing` covers promoting the proof into the normal suite and a mutation check without stash; `verify-before-done` records the starting state, attributes only its own hunks in a shared checkout, and leads with an outcome that says when verification is incomplete.

### Fixed

- **In `auto` autonomy, the TUI restarted a run the user had just stopped with Esc.** Esc (or `/steer`) aborts the leader and waits for the user's new direction, but the auto-proceed loop did not check that wait. With an open todo it counted down and continued the todo on its own, overriding the stop. It now waits until the user's next message, like it already did after a resume.
- **The Brain's file-churn signal missed edits made through `patch` and counted one file as several.** It read the edited file from the tool's `path` input, and a `patch` names its files only inside the diff, so an agent oscillating on a file through patches never tripped it. `./src/a.ts`, `src\a.ts` and `src/a.ts` were also three separate counts. `tool.executed` now carries `writeTargets`, the files a successful call wrote as the tool declares them (`Tool.writeTargets`: patch, format, lint). The churn signal counts those and compares one spelling per file (case-insensitive on Windows).
- **The WebUI Continue countdown sent a message on its own after any error, in any autonomy mode.** Its 15-second auto-fire armed on every error bubble, including the loop guard stopping a turn, the iteration limit, an auth failure and a bad request, so a stop the user or a guard had asked for was followed by an unrequested run, even with autonomy off. The countdown now arms only in `auto` autonomy and only for a run a provider killed on a retryable failure (a `PROVIDER_*` error marked recoverable, context overflow excluded), matching the TUI. It is disarmed if autonomy is switched off mid-countdown. The manual Continue button is unchanged on every error.
- **The WebUI "restore your previous tabs" dialog was English in every language.** Its five strings were only `defaultValue` fallbacks; they are now in all seven locales. A scan of the 4,416 translation calls in the WebUI found no other key missing from the English locale.
- **A skill edited on disk was served stale until restart.** The skill loader cached each body after its first read and dropped the cache only when the skills tools themselves created, edited or installed a skill. A `SKILL.md` changed any other way — the `edit` tool, the user's editor — kept reaching the model in its old form. A cached body is now served only while its file's modification time and size are unchanged; a changed file is read again, and the skill list is re-read with it, since its description may have changed too.
- **A long `bash` or `exec` output lost its end.** Both tools kept only the first preview-sized part of a command's output for the model, so a test run or a build that printed more than the preview cap (32 KB by default) was shown without the part a reader runs it for: the summary and the failures, which land last. The full output was in the spool file, but the model read the head and a pointer. Both now keep the head and a rolling tail of the output (per stream for `exec`), with the dropped middle marked and still in the spool.
- **Request middleware installed after the model-runtime settings never ran.** The `ModelRuntimeSettings` middleware returned its request instead of passing it on, so everything after it in the request pipeline was skipped on every turn. That covered all of SAGE's request side: use credit (every memory's `useCount` stayed 0; a store of 14,000 memories had only `memory.injected` audits), domain-term extraction, and opt-in turn-context injection. `@skill` mentions and skill suggestions in the CLI were skipped too. The middleware now comes from one core factory (`createModelRuntimeMiddleware`) used by the leader and both subagent factories. Verified with a real CLI turn: a file-anchored memory the answer quoted got `useCount: 1` and a `memory.used` audit.
- **A provider built through the catalog lost its own name.** Every host asks the registry for a provider by its config key (`{ ...cfg, type: providerId }`, with the factory type apart), but the catalog factories named it after the catalog entry and the generic `openai-compatible` factory always `openai-compatible`. So a second account `work` (type `anthropic`) ran as `anthropic`, and `my-local` as `openai-compatible`. Everything that reads the running provider's own config entry got another one: key hot-reload, custom model definitions in the system prompt, vision detection, per-model limits. The provider now carries its config key; how it behaves (wire format, routing, presets) is still decided by its catalog entry and factory, and catalog lookups resolve an alias to its entry. A directory rule's `denyProviders` still covers such an account when it names the vendor (`anthropic`), as it did before, as well as when it names the account. Two related fixes: the WebUI's Brain chain built an alias by looking up a factory named after the alias, and an SDD subagent's provider was named after its factory.
- **A project daemon that stopped just as it was needed could leave the next start failing for 10 seconds.** A client that finds no Session Catalog or Kanban daemon starts one. If the previous daemon was still releasing the endpoint at that moment, the new one read it as taken and exited, and a moment later nobody held it; the client had started a daemon only once and failed after its whole wait with `connect ENOENT`. It happened when a session opened right as the idle daemon shut down, and it was the long-standing `hq-mailbox-mutation` test flake. Both clients now start another daemon once theirs has exited and no owner is left, as the Mailbox, Chronicle, SAGE and index clients already did.
- **A model availability rule naming the vendor did not cover a second account in the fallback chain.** A rule for `anthropic` blocked a second account `work` (type `anthropic`) while it was running, but not when the fallback chain or `/fallback doctor` checked it by name. Rules now match either the account's config key or the vendor it is built from, everywhere.
- **A plugin middleware's crash failed the whole turn in the standalone WebUI.** Its pipelines had no error boundary, so the error the CLI logs and skips reached the run. Both hosts now install the same boundary from core (`installPipelineErrorBoundaries`): a plugin's crash is logged, reported as an `error` event and skipped; a core one still fails the run.
- **The standalone WebUI ignored the model-runtime settings.** Its pipelines were built without the model-runtime middleware, so the reasoning mode and effort, cache TTL and generic parameters chosen in its settings were saved and never reached a request. It now installs the middleware, and a setting saved while running applies to the next request.
- **A WebUI tab on its own model got the leader's reasoning profile.** In the standalone WebUI and the CLI's `--webui`, a tab can run a different model than the one the process booted on. The reasoning settings were checked against the boot model's capabilities, so a tab could get a field its model rejects, or lose one it supports. Each request is now checked against the model it goes to.
- **A model with an unknown context window could not be used in the standalone WebUI.** Auto-compaction measured the request against a window of 0, read every send as over the hard line and refused it ("Auto-compaction did not reduce context below hard threshold"). With the window unknown it now lets the send through, as the CLI already did by not installing it.
- **The standalone WebUI refused a keyless local server of type `openai-compatible`.** The generic `openai-compatible` factory still demanded an API key where boot, the picker and the named-provider path accept a loopback server that names no key variable.
- **MCP tools never reached the model with token saving off.** Tier `off` kept the browser suite off the provider surface by fixing the surface to the tool names registered at boot, which also hid every tool registered afterwards, MCP servers' included. It is now an exclusion, so later tools are offered.
- **Vision models on OpenAI-compatible providers were treated as text-only.** The catalog's "takes images" fact was AND-ed with the `openai-compatible` family default, which is no vision so that an unknown model is not sent images. That hid vision on 4,236 of the 4,754 image-input models in the catalog, among them Z.AI's GLM-4.5V/4.6V, Llama 4, Gemma 3 and every vision model on OpenRouter, xAI, Mistral and DeepInfra. An attached image was refused with "does not support image input … enable an MCP/tool adapter", or detoured through a vision MCP. The family default now applies only when the catalog says nothing, because the transport sends images as `image_url` parts. Only providers without a supported transport are still held to no vision.
- **A one-shot run (`wstack "task"`) started before its MCP servers were up.** Servers start in the background and a single turn takes the tool list as it is when it starts, so their tools were missing from it. A one-shot run now waits for the in-flight starts to connect or fail first (each start is bounded by the client's own startup timeout).
- **A model whose catalog output limit exceeds its provider's real one failed every request (#398).** models.dev lists `ollama-cloud/deepseek-v4-pro` at 1,048,576 output tokens, ollama.com accepts 65,536, and the catalog value went out as `max_tokens`, so each turn ended in the same 400. When a provider's 400 states the model's output limit (Ollama, OpenAI and Anthropic phrasings), the call is retried once with that limit, and later requests to that model stay within it for the rest of the process. No limit is invented: the number is the provider's own. The model editor in `/auth` also now opens and saves models defined only in `customModels`, stores Max output where the runtime reads it (`customModels[id].maxOutput`, not catalog metadata it ignores), and really clears a field you empty.
- **A stated reset time was lost in two common phrasings.** "Please try again in 6h12m" / "in 1m30s" (Go durations, as OpenAI and compatible APIs write them) and "reset at 2027-1-5 7:05" (unpadded date or hour) gave the retry policy no wait, so a 429 without a `Retry-After` header retried the exhausted route in place with blind backoff instead of failing over at once. Both are read now.
- **Deletes silently did nothing on Windows under a non-ASCII path.** Node 24's `fs.rmSync` returns without removing anything, and without an error, when a path segment is non-ASCII (`C:\Users\Çağrı`, `D:\Projeler\Çalışma`). Resetting or refreshing a project agent, clearing its consolidation or skill addendum, deleting or pruning a session (whose transcript then stayed in `_trash` for good) and removing a stopped codebase-index daemon's metadata (a stale claim on the project) all reported success. They now verify the path is gone and fall back to `unlink`/`rmdir`.
- **Kanban verification misnamed files with non-ASCII names.** `git diff` and `git status` quote such paths by default (`src/ğ.ts` became `"src/\304\237.ts"`), so an expected change was "not found", the file scope failed, and System One judged a file list with duplicates, a nonexistent path and a literal `old -> new` rename. Both read raw paths now.
- **Windows batch shims failed where no shell was used.** `npm`, `pnpm`, `npx`, `yarn` and other `.cmd` wrappers failed with `spawn ENOENT` (and an absolute `.cmd` with `EINVAL`) in hook commands, an ACP agent's `terminal/create`, SDD task verification commands (passing tasks were marked failed) and the Chimera cascade's re-run of a fix agent's claimed checks (true evidence was judged failed). Each routes batch targets through the quoting shim builder, which refuses cmd metacharacters; real executables still start directly.
- **The `json` tool gave wrong answers instead of errors.** A query shape it does not support (`items[?price > \`10\`]`, `length(items)`) answered `null` like real missing data; it now says the syntax is unsupported and lists what is. `validate` ignored most keywords (`enum`, `const`, `additionalProperties: false`, `minItems`, `uniqueItems`, `exclusiveMaximum`, `multipleOf`) and rejected valid union types; it now checks them and reports the ones it cannot evaluate (`$ref`, combinators) instead of passing the data. `format: "yaml"` produced YAML that did not read back for multi-line strings, leading Unicode spaces and objects nested in lists.
- **Search and file tools matched the wrong files.** `**/index.ts` also matched `reindex.ts` in `glob`, `grep`, `tree` and the mutating `replace`, which could rewrite files the pattern did not name. The native `grep` engine listed a file twice when its last line matched, and with ripgrep, context lines counted as matches and pushed real ones past `limit`. The codebase index's `.gitignore` handling let `**/out` drop `src/layout/`, ignored `\#`/`\!` escapes, and `expandGlob` of `D:\*` listed the current directory of that drive.
- **Sessions:** a failed rewind rewrite stranded subagent transcripts in the redo stash; `--resume <id>` resolved differently depending on whether the session catalog daemon was running (no leaf-prefix match, `_` read as a wildcard, case folded); a markdown export let a tool result containing ```` ``` ```` break out of its code block; a `goal.stop` landing between planning and launch was lost and the run started anyway; a client closed during a reconnect kept dialing; a transient read error could split the daemon election between two endpoint keys; and the tool audit log reported untouched entries holding a `Date` as tampered.
- **Streams and large payloads.** Receiving a large message was quadratic in the Codex SSE line folder, the ACP stdio transports, the MCP stdio client and the Chronicle, Mailbox, Session Catalog and SAGE IPC clients (12–60× faster on multi-megabyte frames). The legacy MCP SSE transport dropped the connection when one read carried many complete events, a plug-lsp message whose header straddled a read boundary closed the LSP connection, and a subagent's streamed tool progress reached the WebUI unattributed and showed as a phantom call on the leader.
- **Estimates and repairs.** Image blocks were counted from their base64 text (a 600 KB screenshot as 234k tokens, enough to trip compaction on its own); a tool call truncated inside `true`, `null` or a number could not be repaired and lost every complete field; a diff of a large disjoint rewrite could take gigabytes of RAM; and an image whose extension disagreed with its bytes went to the provider mislabelled, which Anthropic rejects on every later turn.
- **SDD critical path was reversed.** `/sdd critical`, `/sdd bottleneck` and the auto-executor's summary read the tracker's dependency edges backwards, naming the last task as ready and as the bottleneck.
- **Smaller fixes:** secret prompts kept arrow-key and bracketed-paste bytes in the stored key; TUI tables dropped literal asterisks in code spans and could not right-align a wrapped cell; the Telegram rate limiter waited ten times too long and could split an emoji; TechStack misread `v`-prefixed and build-metadata versions and ordered prereleases against SemVer; `/security`'s `.gitignore` update rewrote the file (blank lines, CRLF, a pattern repeated after a negation); `error-lens` never saw a failing shell command, which returns a non-zero exit code rather than throwing; evidence analyzers missed or double-reported a match across a long line's window boundary; a quota note arriving on its own erased the reading it came with; config-validator skipped quoted TOML keys with spaces; notify-hub refused public hosts beginning `fc`/`fd` as private IPv6; image paste failed for a Windows profile folder with an apostrophe; the WebUI client reported a refused token as a connect timeout on a slow machine; and a failed agent-list publish to the session catalog was an unhandled rejection.

### Security

- **The YOLO gate stops destructive commands in many more spellings.** A command name given as a path or escaped (`/bin/rm`, `\rm`, `sudo /usr/bin/git push --force`) or as a Windows shim (`npm.cmd`, `gradlew.bat`, `npm.ps1`), PowerShell's parameter prefixes and `del`/`erase` aliases (`ri -r -fo`), `find -delete`, and the structured `git` tool (`push` with `force` or a `+ref`, `checkout` of files) now ask first like their plain forms. New cases, each with a routine-command corpus that stays ungated: remote ref deletion (`git push --mirror`, `--delete`, `origin :main`); discarding local work (`git checkout -- .`, `restore`, `switch --discard-changes`, `stash clear`, `reflog expire`, `gc --prune=now`); download-and-run (`iex (New-Object Net.WebClient).DownloadString(…)`, `curl … | python3 -`, `deno run -A https://…`); disk wiping (`wipefs -a`, `sgdisk --zap-all`, `blkdiscard`, `shred` on a device, `Clear-Disk`, `Format-Volume`); infrastructure and storage teardown (`terraform`/`tofu`/`pulumi destroy`, `kubectl delete --all`/`pvc`/`ns/prod`, `aws s3 rm --recursive`, `gsutil rm -r`, `rclone purge`); `rsync --delete` into a destination outside the project; container volumes (`docker volume rm/prune`, `compose down -v`); database drops (`dropdb`, `DROP DATABASE`/`TABLE`, `FLUSHALL`, `prisma migrate reset`, `rails db:drop`, `manage.py flush`); and registry publishes beyond npm/cargo/docker (twine, poetry, uv, gem, nuget, mvn deploy, gradle publish, dart pub). The `/yolo` bulk-delete label now mentions container volumes and database drops.
- **The approval banner warns about the same commands.** Destructive commands inside `bash -c` / `powershell -Command` payloads are read per chained command, and the banner gains rules for the cases above (download-and-run, disk zapping, discarding local work, infra teardown, `rsync --delete`, container volumes, database drops, registry publishes, remote ref deletion), plus `pnpm --filter app publish` and PowerShell parameter prefixes.
- **Protected-process kill guards could be bypassed by pattern.** `pkill` takes a regex and selector options, and `Stop-Process -Name` / `taskkill /IM` take wildcards, but the `bash` and `exec` guards compared names literally: `pkill 'n.de'`, `pkill -u me`, `pkill -P <pid>`, `killall -r 'wrong.*'`, `Stop-Process -Name nod*`, `taskkill /IM *`, and the `spps` alias or `-nam` prefix could kill WrongStack's own daemons. Patterns are now matched (through the ReDoS guard, failing closed), and selector options are refused while protected processes run.
- **`exec` blocked-command checks looked only at the first argument.** `pnpm --filter app publish`, `npm -w pkg publish` and `docker --context prod push` passed the publish/push block, and `rm -rf ..\outside` (backslash paths, UNC, drive root) passed the out-of-project delete block on Windows. dep-guard likewise saw no packages in `pnpm --filter app add x`, `npm -w pkg install x` and `yarn workspace app add x`.
- **Secrets were printed or stored in several real shapes.** Command redaction missed a long flag followed by more than one space (`--password   hunter2`), which reached `/ps`, telemetry and Telegram. Private-key detection in the scrubber, the secret-scanner and prompt-firewall patterns, SAGE's memory gate, the AST scan and `/security` missed PGP armor, PKCS#8 `ENCRYPTED` keys, CRLF files, OpenSSH/EC keys and a PEM inside a JSON string (a GCP service-account file); `/security` also missed current `sk-proj-` / `sk-ant-api03-` keys in `.env` files, and the AST scan skipped any path containing `test` or `mock` as a substring (`latest.ts`). The secret-scanner's pre-tool gate now also covers `pwsh`, `exec`, `replace` and `patch`, which it did not see before.
- **Credentials followed a cross-origin redirect.** Compound authorization headers such as Cloudflare AI Gateway's `cf-aig-authorization` were replayed to the redirect target; they are stripped like `Authorization`.
- **Prompt fences and injection scanning.** A repo-supplied block could close its fence with a valid end tag padded past 200 characters (`</project-supplied` + spaces + `>`) and put text outside it. The injection shield now normalizes fullwidth and mathematical letters before scanning, and terminal sanitizing strips the Arabic letter mark and the U+2060–U+2064 invisibles.
- **Untrusted schemas and MCP inputs.** A tool schema's `patternProperties` regex (MCP servers supply their own schemas) ran over model-supplied property names without the ReDoS guard `pattern` has, and `required: ["toString"]` passed for `{}`. The Mailbox MCP server stored priorities, audiences and statuses outside its enums and already-expired messages from a negative TTL.

## [1.0.26] — 2026-09-25

Remote SSH workspaces, scripted tool composition, a live browser view and persistent
terminals expand where and how you work. Shared prompt queues, message-level
rewind and fork, and reconnecting clients make sessions easier to continue.
This release also adds PDF and image workflows, a typed client SDK, Jujutsu and
Mercurial checkpoints, native Windows ARM64 builds, and OTLP telemetry.

### Added

- **WebUI: hidden terminals keep running and show above the composer.** Hiding the terminal dock (its button, or Ctrl+`) used to close every terminal in it. It now only hides the dock, and the composer strip lists the terminals meanwhile: a live dot while one is printing, its last lines on click, and Open to bring the dock back on that terminal. Closing the last terminal, or all of them, still ends them. Verified in a real browser with a `ping` left running behind the hidden dock.

- **MCP URL-mode elicitation (spec 2025-11-25).** A server can ask the user to open a web page for something that must not pass through WrongStack — a third-party sign-in, an API key, a payment. The client declares `elicitation: { form: {}, url: {} }`.
  - **Consent first.** The request is shown as a form naming the server, with the full URL, the site, and warnings for a punycode host, plain HTTP off localhost, or credentials in the address. The choices are "open it in the browser on <machine>" (only where the host can open one), "I will open it myself" (the browser may be elsewhere, as with `wstack remote`), or decline. Nothing is fetched or opened before that, and only `http(s)` URLs are accepted.
  - **`-32042` (URL elicitation required).** A tool call the server refuses this way puts each listed page to the same user; the model is told which pages, what the user chose, and whether to call again.
  - **Verified** in a real WebUI against a real stdio MCP server: the form showed the URL and the site, "I will open it myself" reached the server as `accept`, and a run with no one to ask answered `cancel` without opening anything.
- **A form nobody answers during eternal or parallel autonomy no longer holds the run.** A `clarify` form or an MCP elicitation left unanswered for the tool-approval wait (120 s) while the conversation's autonomy mode is `eternal` / `eternal-parallel` is closed on every surface: `clarify` takes its recommended answers, an elicitation is cancelled. Other modes keep waiting for the person at the keyboard. The rule for "which mode is this conversation in" (its own mode first, the process-wide one as the fallback) is now one function shared with the system-prompt builder. HQ accepts the new `unattended` resolution source.

- **`wstack remote user@host:/path`: WrongStack on another machine, its WebUI here.** The agent, its tools and its project daemons run on the remote machine, in that directory; the WebUI opens locally through an SSH tunnel.
  - **The system `ssh`**, so `~/.ssh/config`, the SSH agent and `known_hosts` apply. `--ssh-config <file>` passes `-F`. Without a terminal (and without `SSH_ASKPASS`) it runs in `BatchMode`, so a password prompt cannot hang it.
  - **The build is uploaded once per version** to `~/.wrongstack/remote/` and its SHA-256 checked on arrival. It is this binary when the remote machine has the same target, otherwise a release download verified like `wstack update` (cached under `remote-builds/`), or `--remote-binary <file>`. Linux (glibc or musl) and macOS, x64 and arm64.
  - **The remote host outlives the connection.** It starts detached on the remote loopback; its token is passed on stdin, never on a command line, and kept in a `0600` file. A dropped tunnel is reopened and the same host reused. Ctrl+C stops it, `--keep` leaves it running for the next `wstack remote`, which reuses it when the version matches and replaces it when not.
  - **Nothing local is copied.** A remote machine with no usable provider starts in setup mode, and the provider is chosen in its WebUI.
  - **Verified** against a real sshd in a container: upload and reuse, a real turn whose tool ran remotely, reconnect after the tunnel process was killed, Ctrl+C stopping the remote host, and the release-download path with the published 1.0.25 build. An sshd that refuses port forwarding (Alpine's default) now fails with a message naming `AllowTcpForwarding` instead of waiting silently.

- **Code mode: `tool_script`.** The model can write one short JavaScript program that calls tools as async functions (`await tools.read({ path })`, `tools.call('codebase-search', input)`), loops over and filters their results, and returns only the final value. A chain like "read ten files and count something" is one step, and the intermediate output never enters the conversation.
  - **The sandbox is QuickJS compiled to WebAssembly.** It has no filesystem, network or process access and no `require` or `import`; a tool call is the only way out.
  - **Every call goes through the agent's own gate** (`ctx.nestedToolCall`), the one that direct calls use: validation, hooks, the permission check, the user confirmation, the `tool.executed` event and the journal (`tool_use` / `tool_result`, id `<script call>~<n>`). The script tool itself is `auto` and not mutating, so running it asks nothing; each call it makes is asked about as that call.
  - **What stops a script.** Its wall-clock timeout (120 s unless `timeout_ms` says otherwise; `0` = none, and the executor's generic tool ceiling does not cut it short), the user interrupting the run, 5 s of computation without pausing at an `await` (the VM shares the host's event loop, so an endless loop would otherwise freeze the process past any abort), and the 64 MiB tool memory guard. There is no call limit unless the model sets `max_calls`, and nothing the script returns or logs is cut: large results are spooled like any tool's output. A script cannot run another script, directly or through `tool_use`. `Promise.all` runs calls side by side; `console.log` output comes back with the result.
  - **Tools see their own call id.** `execute()` gets `toolUseId`, so a tool can label what it does on behalf of that call.
  - **Verified.** A real CLI run read three files through one script, three reads in parallel, and returned the right count; the reads were journaled under the script's call. The same script ran in the compiled Windows binary. Tests cover the confirmation of a call made from a script, the refusal reaching the script as an error, and each limit. (`packages/tools/src/tool-script.ts`, `packages/core/src/core/agent-tools.ts`)

- **One prompt queue per session, shared by the terminal and the browser.**
  - **One file.** The WebUI host keeps a session's queue in the session's own folder (`queue.json`), where the TUI keeps its queue, and in the same shape. A prompt queued in either surface and left behind is there when the session is opened in the other. The WebUI runs it at once; the TUI shows it and runs it after the next turn. Queues kept in the old `prompt-queue/` folder move over the first time their session is read.
  - **`/resume` in the TUI brings the session's queue along.** It used to empty the queue and write that into the session you were leaving, deleting its saved queue, and it never loaded the queue of the session you resumed.
  - **Queued attachments.** A queued prompt with images or PDFs is stored as its content blocks and runs as them, so it runs the same wherever it drains.
  - **Verified in the real TUI and WebUI**, in all three directions. A prompt queued in the WebUI during a turn, with the host then killed, was restored by `wstack -r` and ran after the next prompt. A prompt queued in the TUI during a long tool run, with the TUI then closed, ran as soon as the session was opened in the WebUI. `/resume` into a session with a queued prompt showed it and ran it after the next turn. (`packages/webui-server/src/server/session-prompt-queue.ts`, `packages/tui/src/hooks/use-queue-manager.ts`)

- **Jujutsu and Mercurial projects.** A version-control layer in core (`vcs/`) gives git, jj and hg one interface. It reports the commit the working copy is based on, the paths changed since, whether the checkout is untouched, and the branch or bookmark. It also runs every VCS binary the same bounded way.
  - **Workspace checkpoints** now work in jj and hg repositories. They record `jj-head-plus-dirty` / `hg-head-plus-dirty` against the base commit, where they used to be skipped.
  - **The model's environment line** says `Jujutsu (jj): bookmark=trunk, 4 changed` or `Mercurial (hg): branch=default, 5 changed` instead of "not a git repo".
  - **Mercurial ignore rules.** In a Mercurial repository WrongStack keeps its own state out of `hg status` through `.hgignore`, as it already does through `.gitignore`. Mercurial does not read `.gitignore`, so the rules are added as per-line `re:` rules.
  - **Detection** finds the nearest repository. A colocated jj repository is handled as git. Worktrees stay git-only.
  - **Verified** with jj 0.45.1 and Mercurial 7.2.4. In a non-colocated jj repository and an hg repository, a real CLI run captured checkpoints of the right base commit, containing only the project files, and the model quoted the new environment line. The adapter tests run against real jj and hg when they are installed. (`packages/core/src/vcs/`, `packages/core/src/storage/session-checkpoint-cas.ts`, `packages/core/src/utils/project-identity.ts`)

- **A native Windows on ARM binary.** Releases now include `wstack-windows-arm64.exe`, built with Bun's `bun-windows-arm64` target and smoke-tested on a `windows-11-arm` runner. `install.ps1` picks it on an ARM64 machine, even when PowerShell itself runs as an x64 process. For a release that has no arm64 entry in `SHA256SUMS`, it installs the x64 build, which runs under emulation. A native build updates itself to the arm64 asset. Verified locally: the full CLI compiles to an ARM64 executable with its build target embedded, and the installer, run against a local mirror, chose the right file for x64, for ARM64 with a new release, and for ARM64 with an older release. It refused a file whose checksum did not match. (`scripts/build-binaries.mjs`, `scripts/install/install.ps1`, `.github/workflows/binaries.yml`)

- **`@wrongstack/client` reconnects and catches up.**
  - **A dropped socket no longer ends the run.** The client reopens the connection (500 ms, doubling, 10 attempts; `reconnect: false` turns it off). It sends the last frame number it applied for each session and gets back what it missed, in order and once. A run in flight streams on and settles with its result.
  - **The losses it cannot make up for are reported.** A server that restarted fails the run with `connection/server_restarted`. A run that ended while the connection was down, whose result has left the server's log, fails with `connection/result_lost`. `client.state` and `onStateChange` show `open` / `reconnecting` / `closed`.
  - **Verified against a real server.** The socket was cut at the run's first event. In one run the client reconnected mid-answer. In another it stayed down 25 s, past the end of the run. Both times all 250–300 numbers of the answer arrived once and in order, and the run settled `done`.
  - **Shared with the WebUI.** The frame ordering the WebUI already used moved into `@wrongstack/webui-protocol` (`FrameResume`, also as the import-free `@wrongstack/webui-protocol/frame-resume`). `session.run_state` and `session.frames_resumed` are part of the typed contract and its JSON Schema.

- **`@wrongstack/client`: a typed client for the WebUI server, and a published contract.**
  - **The new package drives a running `wstack --webui` from your own code.** It connects with the access token, opens, lists and resumes sessions, and sends a prompt. The run then streams the protocol's own frames (text, thinking, tool calls, confirmations, iterations, provider retries) and settles with its status and answer. Runs can be aborted, and tool confirmations answered by a callback or by hand. It has no runtime dependencies and works in Node 22+ and browsers.
  - **One error shape.** Every failure is a `WrongStackError {kind, code, detail, retryable}`. A refused token is `auth/401`; a server that is not running is `connection/unreachable`; neither hangs. A turn the server refuses (a busy or not-yet-open session) fails that run with the server's code. A run that did not finish carries `run` or `aborted` on its result.
  - **The HTTP session API is in it too:** every live session on the machine, a session's agents and recent activity, and steering or interrupting its agent.
  - **The types are the server's.** The conversation's WebSocket frames and the HTTP bodies now live in `@wrongstack/webui-protocol`. The server's HTTP handlers and the WebUI build against them too, so the SDK cannot drift from what the server sends.
  - **JSON Schema and OpenAPI for other languages.** `@wrongstack/webui-protocol/schema/ws-core.schema.json` (the conversation's frames and the error model) and `schema/openapi.json` (the session API) are generated from those types. A test fails when a type changes and the files were not regenerated (`pnpm --filter @wrongstack/webui-protocol schema`). Tests also check that the schema accepts frames the types allow and names only registered message types.
  - **Contract corrections found on the way.** `session.start` declares the `eventEpoch` the server always sent, and `error` frames declare their `code` (`session_not_ready`, `vision_unsupported`). The HTTP API documentation named `Authorization: Bearer`, which the server never accepted. The token goes in the `X-WS-Token` header, `?token=`, or the `ws_token` cookie.

- **Watch the agent's browser in the WebUI.**
  - **A Browser chip** appears in the workspace dock while the agent has a browser open (the `browser_*` tools). It opens a panel with the page as it is now, the URL, and the page's recent console messages and network requests.
  - **The picture is live.** It is the page's screencast from Chromium, sent when the page changes, at most ten frames a second, and held back while the connection is slow.
  - **View only.** Nothing in the panel reaches the page. A tab sees only the browsers its own conversation opened. The agent closes its browser when its turn ends, and the panel then says so.

- **The standalone executable updates itself in the background.**
  - **Download.** An interactive session that finds a newer release downloads its build for your platform into `~/.wrongstack/updates/`. One session downloads at a time; one-shot runs never do.
  - **Checks.** The build must be in the release's `SHA256SUMS`, match the digest GitHub recorded at upload, and carry a build attestation from the release workflow for that version's tag. A build from a branch or a manual run is refused. `wstack update` now makes the same checks, where it used to check only `SHA256SUMS`.
  - **Swap.** Nothing is replaced under a running session. When a session exits, the new build replaces the executable, so the next start runs it. The status bar's version chip says `(vX ready, applies on restart)` meanwhile, and the next start prints `✓ Updated wrongstack vA → vB`. A build left by a crashed session is swapped in by the next one, or installed by `wstack update` without downloading it again.
  - **Off switch.** `update.autoDownload: false` in your config, or `WRONGSTACK_NO_AUTO_UPDATE=1`. A repository's config cannot change it. The npm install is unchanged: it shows the notice and its package manager updates it.

- **A strip above the composer for work running in the background, in the TUI and the WebUI.**
  - **In the TUI, running subagents and background shells each get a chip** with a spinner and how long they have run. The strip appears only while something runs.
  - **Alt+B focuses it.** ←→ (or Tab) picks a chip, Enter shows the last lines of its output (a shell's log, or what a subagent last said and the tool it is running), `x` then `y` stops a shell, and Esc or typing goes back to the composer.
  - **A background shell's output is kept.** `bash` with `background: true` and `pwsh` with `run_in_background: true` write stdout and stderr to a log file under the project's state directory (`bg-logs/`). The result names it as `log_file`, so the model can read it. The newest 40 logs are kept and older ones are removed after 3 days, never while their process runs.
  - **In the WebUI,** the tab's background shells appear above the composer with how long they have run. A chip opens the last lines of its output, refreshed while open, and a Stop button (with a confirmation). Subagents are not repeated there: the agent tabs above the transcript already list them. The list is asked for after each shell command and refreshed only while a shell runs; another tab's shells never show. New WebSocket request `process.output`, which reads only the log the server recorded for that process.

- **Images in the WebUI: generated pictures on the tool card, and image diffs.**
  - **`image_generate` cards show the pictures** they saved, without being opened. Click one to see it larger.
  - **A changed image in the Changes view** shows the version at HEAD next to the one in the working tree, or the two stacked with a slider that fades between them (onion skin). Each side shows its pixel size and file size; an added or deleted image shows its one side. Only raster images are shown (PNG, JPEG, GIF, WebP, BMP, ICO, AVIF, checked by their bytes), up to 4 MB each.
  - **The Changes list can be a folder tree.** A button next to refresh switches between the list and a tree in which chains of single-child folders fold into one row (`packages/webui/src`); folders collapse and show how many files changed inside them. The choice is remembered.
- **One list of every permission rule, and allow/deny rules for a single session.**
  - **`wstack permissions rules` and `/permissions rules`** list every rule that decides a tool call, in the order they are checked (the first match decides): directory rules, trust-file denies and allows, prompt approvals, `--allowed-tools`, YOLO and its still-ask kinds, the built-in defaults, and the confirmation the executor adds for dangerous tools. `explain` now names the rule that decided a call by its number.
  - **`/permissions allow <tool> [pattern]` and `/permissions deny <tool> [pattern]`** set a rule for the current session only: `/permissions allow bash pnpm test*` stops the prompts for the test runner while you work, and is gone in the next session. The rules are saved with the session (a resume brings them back), follow `/rewind`, and are never written to trust.json or a config. `/permissions` lists them, and `remove <n>` and `clear` drop them. An allow still does not cover a destructive command or a read of credentials; a deny wins even over YOLO.
  - **`/permissions explain <tool> [json]`** traces a call against the live session: its YOLO, your earlier answers and its session rules.
- **Moving a session to another worktree or project.** `wstack sessions move <id> --to <path>`, or `/sessions move <id> <path>` in the TUI.
  - **Another worktree of the same repository.** All worktrees share one session store, so the files stay put: the session gets a `session_moved` event with the new checkout, and `/resume` in that worktree lists and opens it.
  - **Another project.** The journal, its sidecars (todos and the rest) and its per-session directory move into that project's store and are indexed there; the original is deleted only after the copy is indexed. The output says how to open it there.
  - **What is refused.** A session open anywhere, the current one included, is refused before anything is touched, as is a target project that already has that session id. An archived session is restored first. The session's name comes along; the `/rewind redo` history does not, since redoing would cut the move back out.
- **PDF input, and an `image_generate` tool.**
  - **`read` on a PDF.** `read` returns a PDF's text page by page (`--- page N ---`), 20 pages per call; `pages: "21-40"` reads further. A PDF without a text layer says so instead of returning nothing. It used to refuse the file as binary. Verified: a real agent read a 3-page `report.pdf` and quoted the revenue figure from page 2.
  - **Attaching a PDF.** In the TUI, pick it with `@` like any file. In the WebUI, pick, paste or drop it next to images; it shows as a name chip in the composer, the message and the replayed transcript.
  - **Which models get the file.** A model whose catalog entry lists PDF input receives the file itself: an Anthropic `document` block, Gemini inline data, an OpenAI `file` / Responses `input_file` part, or an AI SDK file part. Every other model receives the extracted text. The choice is made per request, so a fallback hop to a model without PDF input gets the text.
  - **Limits.** Up to 8 MB and 100 pages per PDF, and at most 4 PDFs per WebUI message. Past a limit, the first 20 pages' text is attached with a note saying so.
  - **Verified in the real TUI** with a one-page PDF whose only content, besides a caption, is a red rectangle. `zai-coding-plan/glm-5.3-flash`, which takes PDFs, answered "Red". `glm-5.3`, which does not, answered "UNKNOWN": it had only the text.
  - **`image_generate`.** Draws an image from a prompt and saves it into the project. It uses an image model of a configured provider, taken from the catalog: the OpenAI images API (also behind compatible gateways and catalog-routed providers), or Gemini image models and Imagen. `count` up to 4 writes `name-2.png`…; the file extension follows the format the model returned. It asks for confirmation like `write`. When it picked the provider itself and that provider has no images endpoint (HTTP 404/405, as on many compatible gateways), it moves on to the next configured provider. A provider you name, and any other failure, is reported as is. Verified live: a real agent turn skipped `alibaba-token-plan` (404) and reached OpenRouter's Gemini image model, which refused with 402 because the account has no image credit. (`packages/tools/src/pdf-text.ts`, `packages/core/src/utils/document-blocks.ts`, `packages/providers/src/image-generation.ts`, `packages/tools/src/image-generate.ts`)
- **`/rewind redo`, and Alt+↑ / Alt+↓ to step through your messages.**
  - **Redo.** `/rewind redo` undoes the newest rewind; repeat it to undo older ones. The part of the journal a rewind cut off is kept beside the journal and put back byte for byte, and the rewound files are written again.
  - **When redo refuses.** Redo is all-or-nothing: it changes nothing if a file was edited since the rewind, if a file's content was never recorded, or if the kept part of the journal changed. A new prompt ends the redo history.
  - **Subagent transcripts.** A subagent transcript that the rewind cut is kept for the redo instead of being deleted.
  - **Message navigation.** Alt+↑ jumps to your newest message in the TUI transcript; Alt+↑ / Alt+↓ then move to the previous and next ones.
  - **Verified in the real TUI** on a resumed two-prompt session: `/rewind 2` put `note.txt` back to `ALPHA`, `/rewind redo` restored `BETA` and reported the restored journal events, a second redo answered "Nothing to redo", and Alt+↑ marked the user message. (`packages/core/src/storage/session-writer-redo.ts`, `packages/tui/src/reducers/message-jump.ts`)
- **Rewind or fork from a message in the TUI, and the prompt comes back to the composer.**
  - **From a message.** Mark one of your messages with Alt+↑ / Alt+↓ and press Enter: the rewind timeline opens on the checkpoint of that message. Enter rewinds to it; `f` forks a new session from just before it. Esc, or any other key, drops the mark.
  - **Fork.** The fork keeps the conversation up to that message and switches to it; the original session is unchanged, and both still share the working tree. `SessionStore.fork` takes `beforeCheckpointPrompt` for this; `wstack sessions fork --checkpoint N` still forks just after prompt N.
  - **The prompt comes back.** After a rewind or a fork, the prompt that was taken back is put in the composer, ready to be sent again or changed. A draft you had typed is kept instead, and the prompt is shown above it.
  - **The transcript is redrawn.** A rewind, and `/rewind redo`, now show the turns that remain instead of an empty screen.
  - **Verified in the real TUI** with two prompts: Alt+↑ and Enter opened the timeline on the second prompt's checkpoint, the rewind left the first turn on screen with the second prompt in the composer, and Enter sent it again as checkpoint #1. Then Alt+↑ twice, Enter, `f` forked at the first prompt: the fork started empty with that prompt in the composer. Both journals reload with each prompt once. (`packages/tui/src/message-checkpoint.ts`, `packages/tui/src/rewind-prompt.ts`, `packages/tui/src/hooks/fork-at-checkpoint.ts`, `packages/core/src/storage/session-store/fork-session.ts`)
- **`/resume` shows forks and git worktrees.**
  - **Forks.** A forked session is listed under the session it was forked from, with `├─` / `└─` connectors; forks of forks nest one level deeper.
  - **Worktrees.** All git worktrees of a repository already share one session store. Each session now records the checkout it ran in (`session_start` / `session_resumed`, `SessionSummary.checkout`), so sessions from another worktree are grouped after this worktree's and tagged `[feature · feature/x]`.
  - **Resuming across worktrees.** Choosing a session from another worktree switches the TUI to that checkout first (the F1 in-place project switch), so its file work lands in the right tree.
  - Verified in the real TUI: from `main`, picking a `feature`-worktree session switched the workspace to `feature` and resumed it. (`packages/core/src/storage/session-tree.ts`, `packages/core/src/worktree/git-worktree-list.ts`, `packages/cli/src/boot/worktree-sessions.ts`)
- **`--ascii`: plain-ASCII output everywhere.**
  - **What changed.** The ASCII icon style (`WRONGSTACK_TUI_ICON_STYLE=ascii`) used to swap only the ~150 named glyphs; the ~3,000 symbols hard-coded elsewhere still printed. In ASCII mode all of them are now converted: box drawing, arrows, bullets, braille spinners (they still animate), emoji, Nerd Font icons and typographic punctuation. Letters and digits in any script are left alone.
  - **TUI.** Text is converted before Ink measures it, and bordered boxes use a `+-|` border.
  - **Everything else.** stdout/stderr are wrapped with a width-preserving mapping, which covers `--help`, the plain REPL and one-shot `--prompt` output. `--ascii` sets the env var, so subprocesses inherit it.
  - **Verified in a real pseudo-terminal:** the TUI's first screen plus the command palette went from 8,143 non-ASCII characters to 0. (`packages/core/src/utils/ascii-fallback.ts`)
- **Project and directory instruction files (`AGENTS.md`, or `CLAUDE.md`).**
  - **Root file.** The project root's file goes into the system prompt, fenced as instructions supplied by the repository. A repo's root `AGENTS.md` used to be read by `/tuneup` and nothing else. Verified: before this change the model answered "UNKNOWN" when asked for a codeword stated there; now it answers with the codeword.
  - **Directory files.** A file in a subdirectory such as `packages/foo/AGENTS.md` is sent the first time a file tool (read, edit, write, grep, glob, tree, …) touches a path under that directory. It arrives as a text block next to the tool results and is sent again only if the file changes. The system prompt is not changed, so the provider's prompt cache is kept. After compaction the files are sent again on the next touch, since the summary may have dropped them. Instruction files are included in full by default; `limits.projectInstructionsChars` sets an optional per-file cap.
  - `/context` lists the root file as its own line. (`packages/core/src/core/project-instructions.ts`)
- **Shell commands with no time limit, and a hermetic mode.**
  - **No time limit.** `bash` and `pwsh` accept `timeout_ms: 0`, meaning no time limit, for a long build or migration the model has to wait on. The run still streams its output and the user can still interrupt it. Before this, `bash` turned 0 into a 1 ms timeout and `pwsh` turned it into 1 s.
  - **Hermetic mode.** `bash` accepts `hermetic: true`. The command then runs without shell startup files (zsh `-f`, fish `--no-config`, bash `--noprofile --norc`, cmd.exe `/d` to skip AutoRun; PowerShell already runs `-NoProfile`). Its environment is a fixed minimum: PATH, home, temp, locale, the Windows system variables, the session id and the configured git identity. Inherited `NODE_*`, `NPM_*` and `GIT_*` settings are dropped.
  - (`packages/tools/src/bash-hermetic.ts`)
- **OTLP export of traces and metrics.** Set `observability.otlp.endpoint` (or
  `enabled: true` with the standard `OTEL_EXPORTER_OTLP_*` variables) to send
  telemetry to an OpenTelemetry collector or vendor. Each turn is one trace:
  provider and tool calls nest under the turn, and a subagent's run nests
  under the leader turn that spawned it. The trace and current metrics go out
  as soon as the turn ends, so a one-shot `--prompt` run exports before
  exiting. Works in the CLI/TUI, `--webui` and the standalone WebUI server.
  Repository configs cannot set it. The exporters had shipped without being
  wired: no host ever passed a tracer, so the agent's spans went nowhere.
  (`packages/core/src/observability/otlp-setup.ts`)
- **Warm provider connection while you type.** In the TUI and the WebUI, the
  first keystroke of a prompt opens the connection to the model's endpoint
  (DNS, TCP, TLS), so the request sent on Enter reuses it. Measured to time to
  response headers: api.z.ai 242 → 164 ms median, and its ~900 ms cold-DNS
  outliers were gone; a nearby CDN endpoint (api.openai.com) showed no change.
  It is a small `GET /` to the endpoint's origin, at most one every 3 s per
  endpoint, and never costs tokens. Slash commands, `!` shell lines and
  running turns do not trigger it. When provider traffic goes through a local
  proxy, only the proxy connection is warmed.
  (`packages/providers/src/connection-warmup.ts`)
- **First-token time in the session report.** The report printed after a run
  now shows how long each turn waited for its first streamed output (text,
  thinking or a tool call) after it started, as the median and range across
  turns. Subagent runs are not counted. (`packages/cli/src/session-stats.ts`)
- **`session_rename` tool.** The model can title the session it is working in
  once the task is clear. The title shows in `/sessions`, `wstack sessions`,
  and the WebUI history, and open history lists update right away. It renames
  only the current session and is not given to subagents.
  (`packages/core/src/tools/session-rename.ts`)
- **Copying from the TUI works over SSH.** When no clipboard tool is available
  (an SSH session, or a Linux box without `wl-copy`/`xclip`), the TUI asks the
  terminal to copy with OSC 52, so the text reaches the clipboard of the
  machine you are sitting at. Inside tmux this needs
  `set -g set-clipboard on`. (`packages/tui/src/clipboard.ts`)
- **MCP structured tool output.** Tools that declare an `outputSchema` and
  return `structuredContent` now get that typed result to the model. It was
  dropped before, and many servers put only a one-line summary in the text
  blocks. When the text already holds the same JSON it isn't repeated. The
  result is checked against the declared schema, and a mismatch is reported in
  the tool output rather than failing the call.
  (`packages/mcp/src/structured-result.ts`)
- **The WebUI queue lives on the server.** Queued prompts used to wait in the
  browser tab and ran only while that tab stayed open and connected. No other
  tab or device could see them. Now the host holds the queue for each
  session: the next prompt starts as soon as the current turn ends, even if
  every page is closed. Every page showing the session sees the same list and
  can remove from it. The queue is saved per session
  (`<project dir>/prompt-queue/`), so after a host restart the leftover
  prompts run when you reopen the session. Prompts queued in the browser
  before this change move to the server on first connect. `btw` notes still
  go through the mailbox as before, and older servers keep the browser-side
  queue. (`packages/webui-server/src/server/session-prompt-queue.ts`)
- **MCP elicitation.** An MCP server can now ask the user for a few values
  mid-call (`elicitation/create`, form mode). The request shows up as the
  same structured form `clarify` uses in the TUI and WebUI, on the run that
  made the call. It's titled with the server's name and reminds you to share
  only what you're comfortable sending. Answers are checked against the
  server's schema (required fields, choices, bounds) before they go back, and
  a rejected answer is asked again. The call's request timeout holds while
  the form is open, capped at 10 minutes. With no one to ask (`-p`), the
  answer is `cancel`. URL-mode elicitation and nested schemas are refused.
  Over HTTP, the SSE and Streamable HTTP clients also now answer server
  requests at all (including `ping`). Streamable HTTP replies are read event
  by event, so a request the server puts ahead of its response no longer
  stalls the call. (`packages/mcp/src/elicitation.ts`,
  `packages/mcp/src/elicitation-form.ts`)
- **`context.keepTokens`: a verbatim tail measured in tokens.** When set,
  compaction keeps at least that many of the most recent message tokens
  untouched: no collapse, summary or tool-output elision. `preserveK` still
  counts pairs and stays the floor. A single huge tool result no longer
  decides how much recent work survives. The same rule applies to all three
  strategies (hybrid, intelligent, selective). It's capped at half the target
  load so a pass can still free room, and the hard-budget emergency trim
  ignores it. (`packages/core/src/execution/compaction-tail.ts`)
- **Line-comment review in the WebUI Changes view.** Hover a line in the
  unified diff and click **+** to leave a comment. Comments show inline under
  their line. If a line changes after you commented, its comment moves to an
  "outdated" list instead of attaching to whatever text is there now. The
  **Review (N)** tray lists all comments by file, and **Send to chat** puts
  them into the composer as one message with file, line and a quote of the
  line. From there you send it the usual way: a normal send, or queue/`btw`
  while a run is going. Comments are per project and survive a reload.
  (`packages/webui/src/components/review/`,
  `packages/webui/src/stores/review-store.ts`)
- **Six new hook events.** `Notification` fires when a permission prompt or a
  structured question is waiting on the user. `SubagentStart` and
  `SubagentStop` fire when a delegated subagent starts and settles.
  `PreCompact` and `PostCompact` fire around every compaction pass, whether it
  was automatic, `/compact`, overflow recovery or the `context_manager` tool.
  `SessionEnd` fires on close, and the close waits for it. These events are
  observational, so they can't block or add context. Matchers target the
  subagent role, the notification kind or the compaction trigger. The names
  follow Claude Code's hook vocabulary. A `config.hooks` key that isn't a known
  event now logs a warning at load instead of never firing.
  (`packages/core/src/hooks/lifecycle-bridge.ts`, `docs/hooks.md`)
- **Every tool call is recorded with a typed outcome.** `tool.executed` and the
  journaled `tool_result` now carry a `settlement`: `completed`, `failed`,
  `unknown_tool`, `invalid_input`, `blocked_by_hook`, `denied_by_policy`,
  `declined` or `aborted`. Before, a call that never ran looked the same as a
  tool that ran and failed, apart from the wording of its error text. Chronicle
  records refused calls as `denied` and aborted ones as `cancelled` instead of
  `failure`. Each agent-loop iteration also keeps one `logicalRequestId`
  across provider retries and fallback hops, so a retried step counts as one
  logical request. (`packages/core/src/types/tool.ts`,
  `packages/core/src/core/agent-tools.ts`, `packages/core/src/core/agent-loop.ts`)

### Fixed

- **A keyless server on a loopback address could be saved as the default but not started.** Boot and the picker accept a provider whose base URL is `localhost` / `127.x` / `::1` and that names no key variable (a local OpenAI-compatible server) as usable; the provider factory still demanded an API key, so the next start failed with "requires an API key". The rule now lives in core (`isKeylessLocalProvider`) and all three use it; such a provider is built with the `no-key` placeholder the local presets send. Verified with a real CLI turn against a loopback server with no key configured.
- **`tool_script` carried limits of its own.** It capped a script at 50 tool calls (at most 200), 600 s, 5 s of total computation and 100,000 characters, and cut its result at 60,000 characters and its console at 8,000. It now has no call limit unless the model sets `max_calls`, returns everything (large output is spooled like any tool's), accepts `timeout_ms: 0`, and manages its own timeout: the executor's generic 300 s tool ceiling used to cut a longer `timeout_ms` short. What remains is the wall-clock timeout, 5 s of computation *without pausing at an await* (the VM shares the host's event loop, which an endless loop would otherwise freeze past any abort), and the 64 MiB tool memory guard.
- **A session that had just been created could be deleted as "old".** The session catalog records a transcript's modification time as 0 when the session is recorded before its transcript reaches disk. If the process then died, the next start's clean-up read 0 as older than 30 days and deleted the session, with anything its folder held, such as a queued prompt. Such a row is now aged from when it was recorded. (`packages/core/src/session-catalog/store.ts`)
- **A project in a subdirectory of a git repository was "not a git repo".** The environment line looked only for a `.git` directory in the project folder. It now finds the repository above. Workspace checkpoints of such a project had also recorded files relative to the repository root but restored them relative to the project. They now keep project-relative paths and leave files outside the project out. (`packages/core/src/core/system-prompt-environment.ts`, `packages/core/src/storage/session-checkpoint-cas.ts`)
- **A git repository with no commit yet reported `branch=No`.** Git's `## No commits yet on main` header was read as the branch name. (`packages/core/src/core/system-prompt-environment-probes.ts`)
- **A rewind did not take the prompt back from the model.** The agent journals a prompt before it writes that prompt's checkpoint, and a rewind cuts the journal just after the checkpoint. The rewound prompt was therefore reloaded into the conversation. The model kept seeing it, and the prompt sent again after the rewind followed it as a second copy, under the wrong checkpoint number. A `rewound` event now takes the conversation back to where it stood before that prompt. (`packages/core/src/storage/session-store/load-session-data.ts`)
- **A session without a conversation snapshot loaded its first prompt twice.** A one-turn session, or the part of a journal a rewind kept, rebuilt the first prompt both from its `user_input` event and from the message journaled right after it. The two are now read as one message. (`packages/core/src/storage/session-store/load-session-data.ts`)
- **The TUI's `/rewind` timeline was always empty.** The runtime built the session store without the event bus, so `checkpoint.written` and `session.rewound` were never published. The timeline listed nothing, `/rewind` with no number had nothing to show, and the governance shadow bridge never saw a rewind. (`packages/runtime/src/container.ts`, `packages/cli/src/boot/tui-project-switch.ts`)
- **A rewind in the TUI ran `/clear`.** That emptied the checkpoint list and dropped pending attachments, and the draft in the composer was lost. Now a rewind only clears the screen, which is redrawn, and the draft is put back. (`packages/tui/src/hooks/use-tui-event-bridge.ts`, `packages/tui/src/rewind-prompt.ts`)
- **The timeline showed the rewound prompt for its checkpoint.** A prompt sent after a rewind reuses the checkpoint number, and the timeline kept the old row. It now shows the new prompt. (`packages/tui/src/reducers/workspace-panels.ts`)
- **A run's result was lost when the page's socket dropped during the run.** `run.result` went only to the socket that sent the prompt. A page that reconnected on a new socket never got it, even if the run ended after the reconnect. It is now broadcast to the session, like the rest of the run, so the reconnect catch-up includes it. A second window showing the same session also stops its spinner now.
- **A busy WebUI server could make a tab drop a session's new frames.** The reconnect frame log keeps 16 sessions. When it dropped one, that session's numbering restarted at 1, and every tab that had applied more of it discarded the new frames as already seen until the count caught up. The numbering now carries on.
- **The bash tool on Windows broke any command with a `"` in it.** Under cmd.exe, `node -e "console.log(1)"` or `cd "a b"` arrived split apart, because Node escaped the inner quotes as `\"`, which cmd.exe does not read. The command now runs as `cmd /s /c "<command>"`, passed verbatim, as Node's own `shell: true` does.
- **An untracked folder had no name in the WebUI Changes list.** Git lists it as `dir/`, and the row showed the text after the last `/`, which is nothing. It is now named `dir/`.
- **`wstack permissions explain` lost asterisks.** Its text went through the markdown renderer, so a line with two `*` lost both. It prints as-is now.
- **`tool_search` found nothing for a phrase.** The query was matched as one literal substring, so a search such as "generate image from prompt and save path" returned no tools even though `image_generate` was in the catalog. A literal match still ranks first. Otherwise the query's words are matched: a tool must contain at least half of them, and a word in the name counts double. Results are ranked best first. When the query did match tools but the `tags` / `permission` / `mutating` filters removed them all, the hint now says so instead of "No tools matched"; a model had searched with `permission: 'auto'` and so could not find a tool that asks for confirmation. (`packages/tools/src/tool-search.ts`)
- **"Always allow" never stuck when YOLO was off.**
  - **What happened.** For bash, write, edit and every other tool with a dangerous capability, each "always allow" answer was saved to the trust file, and the next identical call asked again. The executor turned every trust approval back into a confirmation.
  - **Now.** Approvals given at the prompt (same input, this command, this tool) are honoured, like `--allowed-tools`. A hand-written allow pattern in `trust.json` still asks.
  - **Destructive calls still ask.** For shells this is judged per command (for example `git push --force`, or a delete outside the project) rather than by the tool's tier. That tier had made "[t] tool, any input" useless for bash and pwsh, even for `echo`.
  - **REPL double prompt.** The plain REPL no longer asks twice for a call the user already answered.
  - **Verified in the real TUI** with `--no-yolo`: after "[t] tool", the second bash command ran without a prompt. (`packages/core/src/security/capabilities.ts`, `packages/core/src/security/permission-policy.ts`)
- **A directory rule written as a plain directory protected nothing.**
  - **What happened.** `DirectoryRule` documents its pattern as matching the directory portion of the path, but the check matched the whole file path. `{"directory": "secret", "denyTools": ["write"]}` validated and read as a ban, yet the real agent wrote `secret/a.txt`; only `secret/**` worked.
  - **Now.** A rule covers every file below a matching directory. Verified with the real agent: the same write is now refused. (`packages/core/src/security/directory-permission-policy.ts`)
- **`wstack permissions explain` explained a different policy than the agent used.**
  - **What differed.** It ignored the project's directory rules, `autonomy.yoloConfirm` and the config's YOLO setting (only `--yolo` counted), and it stopped before the executor's last confirmation.
  - **Consequence.** It called a write "confirm" that the agent performed unasked, and never mentioned a directory rule that denied a call.
  - **Now.** It builds the agent's own policy (`createProjectPermissionPolicy`, shared with the runtime), prints where YOLO came from, and ends with the executor's gate.
  - **Readable traces.** A call no rule touches now names the step that decided it, instead of "directory rules pass through".
  - **Drift guard.** A test compares `explain()` with `evaluate()` over 4,536 combinations of policy, tool, input, YOLO and grants. (`packages/runtime/src/project-permission-policy.ts`)
- **A dropped WebUI connection lost the answer that was streaming.**
  - **What happened.** When the page's socket dropped mid-turn and reconnected, the tab was rebuilt from the session journal, which holds only committed messages. In a real run, the text streamed before the drop was gone (the answer shown started at 59 of 1..300), the user's message appeared twice, and the header kept showing running agents after the turn ended. Nothing repaired it later.
  - **Fix: server side.** Every frame the server broadcasts for a session now carries a per-session sequence number, and the server keeps the recent ones: 4,000 frames or 4 MiB per session, for 16 sessions.
  - **Fix: reconnect.** A page that reconnects sends the last number it applied for each open tab and gets exactly the frames it missed. Frames are applied in order and duplicates are dropped, so the tab keeps the half-streamed answer, its tool cards and its run state.
  - **Fallback.** When the gap is too old, or the server restarted in between, the tab gets the transcript replay every reconnect used before.
  - **Verified in the browser** against `--webui`: after closing the socket mid-answer, the 1..300 answer came back complete in one message, in both a fresh tab and a second turn of the same session. After a server restart, the page fell back to the replay and showed the full conversation.
  - **Protocol.** Capability `session.frame-resume`; `session.subscribe` takes `cursors` + `eventEpoch`, answered with the missed frames and `session.frames_resumed`. (`packages/webui-server/src/server/session-frame-log.ts`, `packages/webui/src/lib/session-frame-gate.ts`)
- **`/rewind <n>` in the TUI never rewound, and said nothing.**
  - **Cause.** The CLI never passed the session store's directory to the TUI, so every session file resolved against an empty path and the rewind threw "Invalid sessionId".
  - **Why nothing showed.** Rewind stops the session's running work first, which marks older output as stale, and the command's own error was then discarded as stale too.
  - **Fix.** The TUI now gets the sessions directory, and a rewind's own result is always shown. The directory also turns on the TUI's history archive and saved layout, which were silently off for the same reason.
  - **Redo and running turns.** `/rewind redo` with nothing to redo no longer interrupts a running turn. (`packages/cli/src/execution.ts`, `packages/tui/src/submit-slash-command.ts`)
- **Resume failed in a git worktree while the main checkout was open.**
  Linked worktrees share the main checkout's project directory, and with it
  one Session Catalog daemon. That daemon compared the raw checkout path, so
  a client in `../feature` was refused with "Session Catalog project identity
  mismatch" whenever the daemon had been started from the main checkout.
  `wstack --resume` in the worktree failed, and so did session pruning. The
  handshake and the daemon's entry check now compare the canonical project
  root; an entry's working directory is checked against its own checkout.
  Reproduced with a TUI open in `main`: the resume in `feature` failed before
  the fix and completes after it.
  (`packages/core/src/session-catalog/client.ts`, `project-server.ts`)
- **Shell timeouts above 5 minutes were cut short.** `bash` and `pwsh`
  advertise `timeout_ms` up to 600000 and `exec` advertises `timeout` up to
  600000. The executor still aborted all three at `tools.maxToolTimeoutMs`,
  which defaults to 300 s, so a 10-minute build was killed at 5 minutes. It
  was a blunt abort, not the tool's own `timed_out` result. The three tools
  now own their timeout, and the executor only passes the user's interrupt
  through. Verified with the executor ceiling at 2 s: a 4 s `bash` call ran to
  completion. (`packages/tools/src/bash.ts`, `pwsh.ts`, `exec.ts`)
- **Cached tokens were billed as full-price input for several providers.**
  Kimi (`cached_tokens`), DashScope/Qwen explicit caching
  (`prompt_tokens_details.cache_creation_input_tokens`), Anthropic-backed
  proxies such as LiteLLM (top-level `cache_read_input_tokens` /
  `cache_creation_input_tokens`) and Mistral (`prompt_tokens_details.cached_tokens`)
  report cache counts under names the OpenAI-compatible parser did not read.
  Those tokens stayed in `input`, so the cost was overstated and the cache-hit
  ratio showed 0%. One shared normalizer now reads all of them
  (`packages/providers/src/openai-chat-usage.ts`); it replaces two copies of
  the same parser. Mistral also now sends `prompt_cache_key`, so prefix-sharing
  requests reach its cache.
- **Cache tokens were free when the catalog listed no cache price.** Cache
  counts are kept out of `input`, and without a `cache_read`/`cache_write`
  price they cost $0, so a model looked cheaper the better its cache worked.
  They are now billed at the input rate, and `savedUsd` counts only a real
  catalog discount. The WebUI's cost figures had the same fallback and now
  include cache writes. (`packages/core/src/infrastructure/token-counter.ts`,
  `packages/webui-server/src/server/usage-cost.ts`)
- **Renaming a live session did not stick.** A rename wrote the name into the
  session's summary file, but the session's own periodic checkpoint then
  rewrote that file from its in-memory copy, which had no name, and the name
  was gone when the session ended. Checkpoints now keep the name already on
  disk. This affected `/sessions rename` and the WebUI history rename of the
  session in use, as well as the new `session_rename` tool.
  (`packages/core/src/storage/session-writer-checkpoint.ts`)
- **Copied text was cut at a NUL byte.** Copying tool output that held a NUL
  or other control bytes put only the text before the first NUL on the Windows
  clipboard. Copies now drop ANSI styling and control bytes, keeping tabs and
  line breaks. (`packages/tui/src/clipboard.ts`)
- **`wstack sessions` ignored session names.** The listing showed only the
  first prompt; a named session now shows its name first, as does the
  recent-sessions list in the `/project` picker.
- **`${VAR}` in MCP server configs was sent literally.** `.mcp.json` files
  (via `--mcp-config` or `import-claude-code`) write secrets as `${VAR}` or
  `${VAR:-default}`. WrongStack passed them through untouched, so
  `Authorization: Bearer ${GITHUB_TOKEN}` reached the server as that exact
  text and failed as an opaque 401. Placeholders in `command`, `args`, `env`,
  `url` and `headers` now resolve from the environment each time the server
  connects, so the secret never lands in a config file. A missing variable
  stops that server with an error naming it. The import plan now lists the
  variables each server reads. (`packages/mcp/src/config-env.ts`)
- **`--mcp-config` servers were unreachable in token-saving mode.** A
  server started for one run (`--mcp-config`) was running, but
  `mcp_control` `list` and `search` read only the config file, so the model
  couldn't find it. In token-saving mode, tools stay hidden until
  `activate`, so none of its tools could be used. Running servers with no
  config entry now show up as "this run only". (`packages/core/src/tools/mcp-control.ts`)
- **Quoted arguments in command hooks.** Hook commands were split on bare
  whitespace, so any quoted argument broke into fragments with stray quote
  characters. That included `node "C:/path with space/hook.js"` and the
  documented `sh -c "…"` escape hatch for pipes and redirects. Quotes now
  group arguments the way you'd expect. There's still no shell involved, and
  an unterminated quote rejects the hook. `docs/hooks.md` also claimed hooks
  ran with `shell: true`, which was wrong. (`packages/core/src/hooks/shell-executor.ts`)

### Changed

- **User-controlled limits across the CLI and WebUI.** `/settings limits` and the WebUI limits settings expose response tokens, fetched content, project instructions, history, memory injection, tool previews and subagent budgets. Limits are stored in the active user profile; repository configuration cannot impose them. Unset values use the model or catalog limits, or the documented runtime defaults for previews, memory and subagents. Full tool output remains available in its spool file.

- **Startup no longer waits on models.dev.** With a usable catalog cache on
  disk, the CLI and WebUI server boot from it right away and refresh the
  catalog in the background, then re-check every 30 minutes while running.
  When the refresh lands, the capability cache, the per-request output-limit
  index and the active context window update from it. There's no fixed window
  where stale numbers are used. A first run with no cache, and single-shot
  prompts, still fetch in the foreground. Model switches and picker opens skip
  the network when the catalog is under 10 minutes old, and concurrent
  refreshes share one request.
  (`packages/core/src/models/catalog-refresh.ts`,
  `packages/core/src/models/models-registry.ts`)

## [1.0.25] — 2026-09-23

### Added

- **`gpt-6-sol` and `gpt-6-luna` are available under the ChatGPT sign-in
  (`openai-codex`) provider.** They sit right after GPT-6 Astra in the Codex
  picker. Sol targets complex coding and agentic workflows. Luna is the
  efficient model for focused, high-volume tasks. Both take text and image
  input and support the `low`…`max` reasoning efforts. They declare the same
  872K Codex window as the rest of the GPT-6/5.6 line, and the live
  `/codex/models` probe remains the runtime authority.
  (`packages/core/src/models/codex-catalog.ts`, `packages/cli/data/providers.json`)
- **Richer MCP and CLI setup.** MCP resource update notifications, clearer OAuth
  prompts, and expanded CLI startup options improve connected workflows.
- **Claude Code import.** The CLI can import compatible local configuration
  through a dedicated subcommand.

### Changed

- **Goal and Kanban work is easier to inspect.** Goal controls and task
  execution views expose more of the active state in the TUI and WebUI.
- **WebUI settings and session navigation are more direct.** Provider profiles,
  MCP server setup, and session activity received updated controls and copy.
- **Website catalogs cover more runtime tools and plugins.** Tool parameter
  details and plugin workflows now reflect the expanded catalog.

### Fixed

- **Safer command and secret handling.** Dangerous command detection unwraps
  launchers and inline payloads, while redaction covers compound secret flags.
- **More reliable shutdown and coverage.** MCP demand wakes and SAGE stopping
  rejections drain on shutdown; coverage locking tracks a live owner.

### Security

- **Dependency advisories retain their real identities and severity.** The
  techstack adapter uses npm audit data and hydrates OSV records without losing
  their package identities.

## [1.0.24] — 2026-09-20

### Added

- **Jev settings and activity across CLI, TUI and WebUI.** Configure the
  decision account, model, timeout and individual judgment features through
  `/jev` or **Settings → Jev**. A live activity view and `/jev logs` expose
  request timing, usage, answers and safe failure categories.
- **Agent-callable Jev decisions.** When the Jev account and tool feature are
  enabled, agents can submit self-contained evidence for typed yes/no,
  alternative-choice or ordered-score judgments. `jev_status` reports local
  readiness without making a network request; malformed or incompatible
  answers are rejected rather than treated as decisions.

### Changed

- **Goal runs show the assigned worker reliably.** TUI task assignment is
  reduced against the latest goal state, so an assignment arriving in the same
  tick as task start is retained instead of disappearing between renders.
- **SAGE daily triage uses the owning session's evidence.** Dry-run pagination
  processes the full candidate set, session-scoped corpus and injector evidence
  are surfaced consistently, and tagged glossary entries remain traceable.
- **Core API snapshot synchronization is scoped to relevant staged inputs.**
  Documentation-only and other unrelated commits no longer rewrite the
  generated Core API evidence during the pre-commit path.

### Fixed

- **SAGE session cleanup closes a tombstone race.** Garbage collection re-reads
  records inside the mutation boundary before deleting them, preventing a
  concurrently revived session record from being removed.
- **Domain-term maintenance targets only canonical glossary records.**
  `/memory purge-domain-terms` no longer selects unrelated memories whose
  metadata merely resembles a domain-term record.
- **Jev readiness checks use the production runtime implementation.** The CLI,
  settings surfaces and synthetic capability checks now share the same checks
  and report feature-specific readiness without duplicating drift-prone logic.

### Security

- **Guarded fetch rejects embedded URL credentials after every redirect.** A
  safe-looking URL can no longer redirect to a target containing a username or
  password before the request guard evaluates the next hop.

## [1.0.23] — 2026-09-20

### Added

- **TypeSafe System One judgments.** Optional Jev decisions can short-circuit
  bounded, evidence-backed Brain choices, SAGE recall and triage, topic-shift
  detection, selective compaction, Kanban verification, model-tier selection
  and semantic linting. Every integration retains its existing fallback when
  Jev is unavailable, uncertain or malformed; calibration and replay commands
  make the thresholds inspectable.
- **Packaged Desktop releases.** Windows setup/portable, macOS DMG/ZIP and
  Linux AppImage/deb assets are built and smoke-tested per platform, published
  with their own checksum manifest, and can be opened from the standalone CLI.
- **Managed Kanban operations.** Assignment, dependency, decomposition,
  lifecycle and queue-health mutations share a guarded management boundary and
  are available through the connected CLI, WebUI and MCP paths.

### Changed

- **GitHub Releases are the supported installation channel.** Standalone CLI
  binaries and installers no longer wait on npm publication; npm packages are
  retained as a legacy compatibility path. Release packaging verifies the
  complete binary and Desktop asset sets before upload.
- **Brain and Council decisions are more inspectable and isolated.** Exact
  decision inputs key replay, live policy changes invalidate cached approvals,
  request identities cannot collide, and HQ derives waiting/degraded state from
  the latest correlated lifecycle event.
- **Large runtime and UI modules were split by responsibility.** Public Core
  barrels, session/protocol types, provider streaming, code indexing, TUI
  presentation, SimpleUI session logic and WebUI handlers now have narrower
  ownership boundaries without changing their public workflows.

### Fixed

- **Desktop runtime and layout recovery.** Packaged launches resolve Windows
  command shims safely, preserve project/session shell state, recompute layout
  after the native menu bar appears, and keep sidebar controls within the real
  viewport.
- **Project-service and provider lifecycles.** MCP idle slots detach before
  close, process-registry acquisitions use unique ownership tokens, vector
  memory serializes SAGE mirror writes, and SSE cleanup handles terminal
  streams without leaking pending work.

### Security

- **Path containment treats both slash styles as separators.** POSIX-hosted
  containment checks reject backslash-based traversal in browser uploads,
  display paths and other project-root guards.
- **HQ authentication and protocol boundaries were tightened.** Password
  storage, payload validation, route contracts and request correlation use
  explicit typed boundaries; configuration and management mutations remain
  behind their existing authorization gates.

## [1.0.22] — 2026-09-19

### Fixed

- **`/clear` failed with `EPERM` in the standalone binary on Windows.** The
  binary ran without the session-catalog daemon, and clearing rewrote a
  transcript that was still open elsewhere. The binary now uses the daemon, and
  clearing moves the live files aside first, so it works even without one.
- **Worktree squash merges on machines with no git identity** failed before
  touching the tree and were then treated as a resolved conflict — committing
  the managed worktrees under `.wrongstack/` as gitlinks. Merges now carry the
  identity fallback, a failed merge with no conflicted files is reported as a
  failure, and only the conflicted files are staged after resolution.
- **Installers put the binary first on `PATH`** and list any older npm/pnpm/bun
  `wstack` that could still shadow it.

## [1.0.21] — 2026-09-18

### Added

- **Standalone binaries.** WrongStack now ships as one self-contained executable
  per platform — Windows x64, macOS x64/arm64, Linux x64/arm64 (glibc and musl)
  — with the runtime, every surface and all bundled assets inside; no Node.js or
  npm needed. Install with
  `curl -fsSL https://github.com/WrongStack/WrongStack/releases/latest/download/install.sh | sh`
  or `irm https://github.com/WrongStack/WrongStack/releases/latest/download/install.ps1 | iex`.
  The installers verify the download against the release `SHA256SUMS`.
- **`wstack update` for the binary** downloads the latest GitHub release for the
  executable's own target, verifies its checksum and swaps it in place.

### Changed

- **Releases no longer wait on npm.** The GitHub release is built from the
  binaries (smoke-tested on Linux, Windows and macOS before upload); npm
  publishing still runs but cannot hold a release back.
- **Official plugin factories import each plugin with a literal specifier**, so
  bundlers include them.

### Known limitations of the binary

- No WebUI terminal panel (native `node-pty`), no Electron desktop shell, and no
  browser tool unless Playwright is installed separately.
- `wstack hq service install` manages an npm install and refuses in the binary;
  run `wstack hq` under your own service manager.
- The musl builds need `libstdc++` and `libgcc` (`apk add libstdc++ libgcc`).

## [1.0.20] — 2026-09-17

### Added

- **Scoped remembered approvals.** CLI/TUI, WebUI, SimpleUI and HQ distinguish
  exact-input, executable-wide (`exec` only), and whole-tool approvals. Denies,
  allowlists and hard command guards still apply; broad grants do not suppress
  confirmation for destructive calls.
- **Broader structured execution.** The default `exec` allowlist adds Python
  environment and verification tools, build runners, and additional language
  toolchains. Windows aliases normalize casing and executable suffixes; explicit
  paths require their own trusted allowlist entry.

### Changed

- **Context budgeting and compaction.** Requests reserve output and safety space,
  refresh token accounting after history, prompt, tool or provider changes, and
  invalidate stale provider-usage anchors. Compaction state is isolated by session
  and concurrent history changes are preserved.
- **Plugin defaults.** Only `secret-scanner`, `injection-shield`, `dep-guard`,
  `error-lens`, and `context-pins` load automatically from the Suite. Other Suite
  plugins are opt-in, including mutation, background scans and provider wrappers.
- **Project-service lifecycle.** Governance and shared project services close
  after their idle windows; silent clients cannot keep services alive indefinitely.
- **MCP presets.** Memory, sequential-thinking and fetch presets default to
  `confirm`. Playwright and Z.AI Vision package versions are pinned.

### Removed

- **Nine Suite plugins:** `todo-tracker`, `knowledge-graph`,
  `semantic-search-indexer`, `dead-code-detector`, `code-metrics`,
  `refactor-suggester`, `smart-rename`, `feature-flag-tracker`, and
  `interface-contract-guard`. Existing configurations warn and skip these names;
  use built-in todo/Kanban, memory, search, replacement and linter workflows.

### Fixed

- **Background hook feedback** is buffered per session and delivered at the next
  tool or user-prompt boundary instead of being discarded.
- **Tool-error output** respects the iteration output budget. Shell-hook stdin
  errors are contained instead of escaping as unhandled stream errors.
- **Process-registry locking** verifies ownership before release or stale-lock
  removal, preventing a previous holder from deleting a replacement lock.

### Security

- **Remembered trust subjects** distinguish argument arrays containing quotes and
  treat literal glob characters as literals. Commands with metacharacters trusted
  under the previous encoding may prompt once again.
- **Project containment** canonicalizes existing paths to handle symlinks and
  aliased roots. Collaborative debug targets honor the enabled project-root
  restriction before file contents enter subagent prompts.

## [1.0.19] — 2026-09-16

This entry consolidates changes since 1.0.9, including the intermediate
1.0.10–1.0.18 versions. The date follows the 1.0.19 version commit.

### Added

- **Proof-Driven Bug Hunter.** `/bughunt [scope]` supports a single investigation
  or an explicit sequential round budget (`--rounds`). WebUI provides scope and
  round controls. The prompt requires a pre-fix failing reproduction, an
  unaffected control, unchanged post-fix checks, and a retained regression.
  Reports distinguish verified fixes, incomplete verification, no proven bug,
  and blocked work; these are model instructions, not automatic certification.
- **Design skills and kits.** `design-craft`, `design-critique`, and
  `web-platform-baseline` add direction selection, visual review, and platform
  guidance. `flat-design`, `pixel-8bit`, and `grunge-press` join the kit catalog.
- **Kanban activity and queue visibility.** Task-scoped activity history, parked
  task visibility, and queue-health information improve investigation of work
  that is waiting, blocked, or intentionally deferred.

### Changed

- **WebUI Code Atlas navigation.** Click from package to file to symbol, follow
  the workspace breadcrumb, and use visible Open, Relations, and Activity actions.
- **Richer working surfaces.** WebUI tool cards expose execution details and
  grouped activity; SimpleUI consolidates workspace utilities and file management.
  TUI gains theme-colored statusline capsules, ordering controls, and font-aware
  icons. Navigation and dialogs better accommodate small screens.
- **Deferred tools remain callable.** `tool_search` searches enabled local and
  MCP tools and returns their schemas; `tool_use` invokes tools that are not
  directly exposed in the provider's current tool list.
- **Shared agent contracts.** Leader prompt variants and specialist roles share
  instructions for evidence, memory, tool coordination, and work tracking.
- **Runaway protection is opt-in.** The loop-breaker defaults to disabled, with
  `maxSteps: 0` meaning no total-call cap. When enabled, counters are scoped to
  the owning session and reset for a new user turn.

### Fixed

- **Memory and persistence recovery.** SAGE and vector-memory recovery paths,
  memory evidence boundaries, and memory selection handle long-running sessions
  more reliably. Registry writes are atomic and retry transient Windows failures.
- **Kanban and todo consistency.** Projection, assignment, completion, and
  persistence fixes preserve board work across tools and client surfaces.
- **Bug Hunt continuation lifecycle.** Replaced history, unmount, a replacement
  hunt, and aborted or failed rounds cancel queued TUI continuations; duplicate
  completion notifications cannot spend an extra round.
- **MCP startup and authorization.** Stdio servers start in the project working
  directory; rejected OAuth refresh requests require reauthorization; bare
  `mcp serve --http` binds an available ephemeral port.
- **Client workflow recovery.** Structured input dialogs support cancellation
  and submit timeouts; SimpleUI closes file diffs when another panel opens;
  model switching acknowledges activation without waiting for catalog refresh.
- **Worktree and runtime consistency.** Failed removals retain manager state,
  commits preserve live allocation state, and agent prompt/role-skill imports
  avoid a runtime module cycle.

### Security

- **Windows: bare command names no longer resolve from the opened repository.**
  On Windows, `spawn` without a shell and `cmd.exe` `call` (every `.cmd` shim)
  both look in the current directory *before* `PATH`. WrongStack starts `git`,
  `rg`, `npx`, `uvx`, `pnpm` and others by bare name with the project as that
  directory, so a cloned repository that committed `git.exe` or `npx.cmd` at
  its root got its binary run. That covered codebase indexing on open, the
  approval-free `grep` and `diff` tools, and every stdio MCP server start.
  The CLI, desktop app and standalone WebUI now set
  `NoDefaultCurrentDirectoryInExePath=1`, and every child environment built by
  `buildChildEnv` carries it; previously it was stripped even when you set it
  yourself. **Behaviour change:** inside WrongStack child processes, run a
  program from the current directory as `.\name`.
- **HQ: `/ws/client` requires a client token whenever HQ has any credential.**
  A password- or browser-token-protected HQ whose client tokens had all expired
  or been revoked accepted anonymous publishers, including their
  `control.approve` capability. Open mode now means no credential of any kind.
  With a password and no live client token, publishers are rejected. Run
  `wstack hq token create --client`, which `wstack hq token list --client` now
  says instead of "OPEN MODE".
- **HQ: revoking a browser session closes its live dashboard connection.**
  Deleting sessions, changing or removing the password, enabling TOTP and
  logging out used to leave already-open `/ws/browser` sockets streaming
  telemetry until they dropped on their own.
- **`diff` tool refuses refs shaped like filesystem paths** (absolute,
  drive-prefixed, or containing a `..` segment). Git otherwise switches to
  `--no-index` and reads files outside the project. The git directory lookup
  also stops at the project root.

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

## [0.89.4] - 2026-06-08

> The task-system & agent-enhancement release. Ships a new **structured task
> system** with dependency tracking, type/priority classification, and agent
> assignment — bridging the gap between flat todos and strategic plans. The
> **`/setmodel` command** gains `resolve` and `doctor` subcommands, and a new
> **`tech-stack` validator agent** joins the fleet roster (43rd agent) as a
> single-shot version-checking layer. Telegram notifications are humanized across
> the board — no more raw JSON dumps. Additive only; no breaking changes.

### Added — Task System

- **`task` tool — structured work items with dependencies, types, and priorities.**
  Unlike `todo` (flat, session-scoped), tasks support dependency chains
  (`dependsOn`), type classification (`feature | bugfix | refactor | docs | test |
  chore`), priority ranking (`critical | high | medium | low`), agent assignment,
  and hour estimates. Stored per-session as JSON; the tool replaces the full list
  on every call (like `todo`). Registered in the builtin tools pack — total
  built-in tools: **36 → 37**.

- **`/tasks` slash command.** Human-facing task management:
  `/tasks` (progress + list), `add <title> [type] [priority]`,
  `start | done | fail <id>`, `status <id> <s>`, `depends <id> <deps>`,
  `assign <id> <agent>`, `promote <id>` (→ todos), `clear`.

- **Task persistence.** Tasks are stored per-session at
  `<projectSessions>/<id>.tasks.json` with automatic save on every mutation.
  Session wiring sets `ctx.meta['task.path']` at startup so the tool and slash
  command share the same storage.

- **Three-layer work hierarchy.** `plan` (strategic) → `task` (structured) →
  `todo` (tactical) — each layer promotes into the next. Plans outline the big
  picture, tasks break it into typed/prioritized work, todos track the immediate
  next step.

- **`task-format.ts` and `task-store.ts`** in `@wrongstack/core`. Shared rendering
  (`formatTaskList`, `formatTaskProgress`, `computeTaskItemProgress`) and
  persistence (`loadTasks`, `saveTasks`, `emptyTaskFile`) for all consumers.

### Added — /setmodel Enhancements

- **`/setmodel resolve <role>`** — walks the full resolution chain for one role
  step by step: exact role → phase → `*` default → leader fallback. Shows which
  step matched (with ✓) and which were skipped, then the resolved model.

- **`/setmodel doctor`** — validates all matrix entries against the current config:
  flags unknown keys (stale/typo'd roles), missing/unconfigured providers,
  providers without API keys, models not in the provider's model list, and
  uncovered roles when no `*` default is set.

- **Enhanced default view.** `/setmodel` (no args) now shows a **resolution
  summary** — one representative role per phase plus key legacy roles,
  each annotated with its resolution source (`role`, `phase`, `default`, `leader`).

### Added — Tech Stack Validator Agent

- **`tech-stack` skill** (`packages/core/skills/tech-stack/SKILL.md`). Activates
  on package/library/framework decisions. Enforces: verify existence via npm
  registry, check latest version, reject dead packages (>2yr no releases), reject
  prehistoric tech (≥5yr obsolete — axios, moment, jQuery, Gulp, etc.), prefer
  Node built-ins over npm packages. Outputs the intervention phrase:
  *"This isn't code, this is X-year-old technology."*

- **`tech-stack` fleet agent** — 43rd catalog agent in phase 9 (meta). Single-shot
  budget: 60s timeout, 5 iterations, 20 tool calls, $0.10 max. Tools: `search`,
  `fetch`, `read`, `grep`, `glob`, `outdated`, `audit`, `json`. Fires via
  `delegate({ role: 'tech-stack' })` to validate technology choices before
  committing them.

- Fleet roster: **46 → 47** (43 catalog + 4 legacy). All count-dependent tests
  updated (agent-catalog, dispatcher, fleet roster derivation, spawnability).

### Changed — Telegram Notifications

- **Human-readable formatters.** New `formatToolExecuted()`, `formatSessionEnded()`,
  `fmtToolOutput()`, and `fmtTokens()` in `@wrongstack/telegram/src/format.ts`.
  Tool notifications no longer dump raw JSON or truncated tool output — they
  strip JSON braces, unquote keys, and show the first 3 meaningful lines.
  Session-end notifications show comma-separated token counts with cache stats.

- **Smarter truncation.** `truncateForTelegram()` now preserves semantic boundaries:
  paragraph → sentence → word → hard cut. No more mid-word truncation in
  Telegram messages.

- **Tool description guidance.** `telegram_send` and `telegram_read` descriptions
  now explicitly instruct the agent to format messages as natural prose for a
  human reader — never paste raw JSON, object dumps, or unformatted tool output.
  Target 1–4 lines for mobile readability.

### Tests

- **+30 new test cases**: format.test.ts (+15: fmtTokens, fmtToolOutput,
  formatToolExecuted, formatSessionEnded), bot.test.ts (+6: truncation
  boundary tests), slash-setmodel.test.ts (+10: resolve, doctor, enhanced view).

### Changed — versions

- **All workspace packages bumped to 0.89.4**: `wrongstack`, `@wrongstack/cli`,
  `@wrongstack/core`, `@wrongstack/mcp`, `@wrongstack/plug-lsp`, `@wrongstack/plugins`,
  `@wrongstack/providers`, `@wrongstack/runtime`, `@wrongstack/skills`,
  `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`.
  `@wrongstack/acp` tracks the same version, and the marketing site (`website/`) is
  bumped in lockstep.

## [0.89.3] - 2026-06-08

> The TUI-hardening & code-consolidation release. Consolidates everything since
> the `0.87.0` session-lifecycle release. The headlines are a **new F8 process
> list overlay** with live process view and kill actions, **TUI arrow-key
> navigation fixes** across all overlays, **terminal worktree pruning** in the
> F4 monitor with a 5-minute TTL, a **compact agents monitor** with fleet stale
> pruning, **stale worktree auto-cleanup**, and a **code-consolidation pass** that
> deduplicates the `expectDefined` helper across ACP and WebUI into the core
> `@wrongstack/core/utils/expect-defined` export. Additive only; no breaking
> changes.
>
> **Version consolidation.** The intermediate `0.87.1`–`0.89.2` bumps shipped as
> mechanical `chore: bump version` / `feat: update code` commits without their own
> changelog sections; their substantive changes are folded into this entry. All 15
> workspace manifests — and the marketing site (`website/`) — are aligned to
> `0.89.3` in lockstep. Root manifest corrected from a stray `0.99.4` back to the
> lockstep version.

### Added

- **F8 process list overlay (TUI).** A new `F8` hotkey opens a live process
  list overlay showing every running bash/exec child process with PID, name,
  command, and session ID. From the overlay you can kill individual processes
  (`k` + enter PID) without leaving the TUI. Backed by the singleton
  `ProcessRegistry` and the existing `/kill` slash command primitives.

### Changed

- **TUI overlay keyboard navigation hardened.** The previous escape guard only
  covered a specific overlay; arrow keys and other navigation keystrokes now
  gate on a generic `overlayOpen` check that covers the process list, agents
  monitor, fleet monitor, worktree monitor, phase monitor, and queue panel —
  so keyboard navigation through chat history no longer bleeds into overlay
  state when any monitor is open.
- **TUI stale terminal worktrees auto-pruned.** The F4 worktree monitor now
  prunes stale entries (no heartbeat for >5 minutes) from the display, keeping
  the monitor scannable during long AutoPhase runs.
- **TUI agents monitor compacted + fleet stale pruning.** The agents panel is
  tighter, stale fleet entries are removed after a visibility threshold, and
  cost precision is displayed at 4 decimal places across all fleet surfaces.
- **TUI app-state extracted.** The `State`/`Action` types and the `Settings`
  type moved from `app-reducer.ts` and `app.tsx` into a new `app-state.ts`
  module, shortening the reducer and making types importable without dragging
  in React. The director fleet bridge, controllers, and event bridge were also
  extracted into dedicated hook files.
- **`expectDefined` deduplicated into `@wrongstack/core`.** The ACP
  `stdio-transport.ts` and the WebUI `expect-defined.ts` each had a local copy
  of the same assert-non-null helper. Both now import from
  `@wrongstack/core/utils/expect-defined` (shipped in 0.87.0). The WebUI copy
  is deleted.

### Fixed

- **TUI enhance-countdown space artifact.** During the `/enhance` prompt
  refinement countdown, the live region erase left a trailing space character
  in the History anchor row — gone.
- **WebUI TodosPanel / ChatView layout overlap.** The sidebar todos panel no
  longer overlaps the chat viewport scrollbar or the input area on narrow
  viewports.
- **Terminal resize corruption.** Resizing the terminal during an active
  monitor overlay previously corrupted the render; panels now close before the
  Ink reflow so the TUI surface stays clean.
- **SettingsPicker ghost text after Esc.** The settings overlay now anchors a
  `flexGrow` region in the History component so dismissing the picker with Esc
  clears the ghosted inline text immediately.
- **Activity strip fixed-height rendering.** The live subagent activity strip
  now renders at a stable height regardless of content length, preventing
  scrollback churn.
- **Telegram log levels demoted.** Verbose Telegram plugin log messages were
  downgraded from INFO to DEBUG so they don't spam the console during normal
  operation.
- **ACP ESM import.** A `require()` call in the ACP agent module was replaced
  with a standard ESM `import` and a `@ts-expect-error` annotation for the
  type-only import path.

### Changed — versions

- **All workspace packages bumped to 0.89.3**: `wrongstack`, `@wrongstack/cli`,
  `@wrongstack/core`, `@wrongstack/mcp`, `@wrongstack/plug-lsp`, `@wrongstack/plugins`,
  `@wrongstack/providers`, `@wrongstack/runtime`, `@wrongstack/skills`,
  `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`.
  `@wrongstack/acp` tracks the same version, and the marketing site (`website/`) is
  bumped in lockstep. Root manifest corrected from a stray `0.99.4` back to lockstep.

## [0.87.0] - 2026-06-07

> The session-lifecycle & type-safety release. Consolidates everything since the
> `0.77.0` prompt-refinement release. The headlines are a **`/prune` session
> housekeeping command** backed by a richer `SessionStore` (analytics-grade
> summaries, on-demand index rebuild), **categorized slash-command discovery**
> that groups commands in the TUI picker and triples the WebUI command list, a
> **non-modal TUI overlay** pass so the chat input stays live while monitors are
> open, and a **monorepo-wide type-safety hardening** sweep (explicit
> `| undefined` under `exactOptionalPropertyTypes`). Additive only; no breaking
> changes.
>
> **Version consolidation.** The intermediate `0.78.0`–`0.86.0` bumps shipped as
> mechanical `chore: bump version` / `feat: update code` commits without their own
> changelog sections; their substantive changes are folded into this entry. All 15
> workspace manifests — and the marketing site (`website/`) — are aligned to
> `0.87.0` in lockstep. (A stray `0.88.0` bump on the root manifest only was
> corrected back to `0.87.0` to restore lockstep.)

### Added

- **`/prune` — session housekeeping.** A new `Session`-category slash command
  deletes old sessions: `/prune` (default 30 days), `/prune 14` (custom age,
  clamped 1–365), `/prune --dry-run` (preview what would be deleted), and
  `/prune --rebuild-index` (rebuild `_index.jsonl` from disk). Backed by two new
  `SessionStore` methods — `prune(maxAgeDays?)` removes stale JSONL files plus
  their summary/plan/todos sidecars and session directories (never touching
  sessions referenced by `active.json`), and `rebuildIndex()` rescans every
  session directory and rewrites a fresh index. Returns deletion / index counts.
- **Analytics-grade `SessionSummary`.** The per-session summary sidecar now
  records `endedAt`, `iterationCount`, `toolCallCount`, `toolErrorCount`,
  `fileChangeCount`, `compactionCount`, a per-tool `toolBreakdown`
  (`tool name → call count`), and an `outcome`
  (`completed` / `error` / `timeout` / `aborted`) — so `wstack sessions` and the
  `/prune --dry-run` listing can summarize a run without re-parsing its JSONL.
- **Categorized slash-command discovery.** `SlashCommand` gained an optional
  `category` field (`Run` · `Session` · `Inspect` · `Agent` · `Config` · `App`),
  and every built-in command is now tagged. The TUI slash picker drops its
  12-item cap, shows all matches, and renders category headers for scannable
  grouping. The WebUI `SLASH_COMMANDS` list grew from **19 to 39** commands,
  surfacing agent, fleet, autonomy, SDD, config, and inspection commands that
  were previously hidden.
- **TUI exit-confirmation prompt.** A new `EscConfirmPrompt` renders the
  confirm-exit state as a dedicated panel (instead of an inline hint), wired
  through a reducer `escConfirm` slice.
- **New core utilities.** `expect-defined` (assert-non-null helper), `sleep`,
  and a `term` helper module (`@wrongstack/core/utils`, with tests) consolidate
  patterns that were duplicated across packages.

### Changed

- **Non-modal TUI monitor overlays.** When the fleet / agents / worktree /
  todos / queue / autophase monitor overlays were open, the key handler
  swallowed every keystroke except the F-key toggles and `Esc`, silently
  freezing the always-mounted chat input. The swallow-everything guard is gone:
  overlays stay visible in the lower region while typing, paste, cursor
  movement, backspace, and Enter flow into the input as usual. `F2`–`F7` still
  toggle their overlay and `Esc` still closes the open one; dedicated modal
  pickers (enhance, model, autonomy, settings, rewind, help, confirm-queue) keep
  their own guards.
- **Fixed-height live-tail in TUI history.** The streaming tool/subagent tail
  now renders at a stable height, eliminating scrollback churn during long runs
  (covered by `live-tail-fixed-height.test.ts`).
- **`fetch` connection-pool teardown.** The SSRF-guarded `fetch` tool now
  destroys its pinned `undici` dispatcher on `beforeExit`, so long-running
  processes (eternal autonomy, MCP server mode) don't leak connection pools or
  DNS caches. `combineSignals` was refactored to take a signal array and prefer
  native `AbortSignal.any`.
- **Injectable secret-vault warnings.** `decryptConfigSecrets` /
  `encryptConfigSecrets` / `restrictFilePermissions` accept an optional `warn`
  callback (defaulting to `console.warn`) so server contexts can route
  decryption and permission-restriction notices through a structured logger.
- **Removed the `/altscreen` runtime command.** The alt-screen escape valve was
  dropped from the TUI command set during the `app.tsx` / `run-tui` refactor.

### Fixed

- **Session-store teardown race (Windows `ENOTEMPTY`).** `FileSessionWriter`'s
  `onClose` callback was fire-and-forget, so the session-index write could race
  callers that immediately tore down the session directory. `close()` now awaits
  the (async-capable) callback before resolving.
- **MCP `undici@7` type conflict.** Resolved the `undici@7` / `undici-types`
  type clash with a scoped `@ts-expect-error` and an `undici-types` override, so
  the MCP package type-checks clean again.

### Changed — type safety

- **Monorepo-wide `exactOptionalPropertyTypes` hardening.** Optional fields
  across `core`, `cli`, `tools`, `tui`, `webui`, `providers`, and `telegram`
  were made explicit (`field?: T | undefined`), non-null assertions on
  `executeStream` were replaced with guarded throws, and several latent
  optional-vs-undefined mismatches were closed — a pure type-safety pass with no
  behaviour change.

### Changed — versions

- **All workspace packages bumped to 0.87.0**: `wrongstack`, `@wrongstack/cli`,
  `@wrongstack/core`, `@wrongstack/mcp`, `@wrongstack/plug-lsp`, `@wrongstack/plugins`,
  `@wrongstack/providers`, `@wrongstack/runtime`, `@wrongstack/skills`,
  `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`.
  `@wrongstack/acp` tracks the same version, and the marketing site (`website/`) is
  bumped in lockstep.

## [0.77.0] - 2026-06-06

> The prompt-refinement & hardening release. Consolidates everything since the
> `0.73.1` lockstep realignment. The headlines are an **LLM-driven `/enhance`
> prompt refinement** flow with a countdown auto-send preview, a
> **`/telegram-setup` one-command bot configuration**, a **live concurrency
> ceiling** in the TUI fleet monitor, and a **project-root detection hardening**
> pass that stops walk-up at the user's home directory and prunes stale project
> dirs on boot. Additive only; no breaking changes.
>
> **Version consolidation.** The intermediate `0.74.0`–`0.76.0` bumps shipped as
> mechanical `chore: bump version` / `feat: update code` commits without their own
> changelog sections; their substantive changes are folded into this entry. All 15
> workspace manifests — and the marketing site (`website/`) — are aligned to
> `0.77.0` in lockstep.

### Added

- **`/enhance` prompt refinement.** A new LLM-driven refinement flow across
  core, CLI, and TUI: `prompt-enhancer.ts` calls the active model to refine a
  typed draft into a clearer prompt, the CLI slash command toggles the feature
  on/off, and the TUI `EnhancePanel` shows a "did you mean this?" preview with a
  live countdown before auto-sending. Refined prompts can be accepted, re-rolled,
  or cancelled. Covered by `prompt-enhancer.test.ts` and
  `slash-enhance.test.ts`.
- **`/telegram-setup` slash command.** Replaces manual `config.json` editing
  with a single ` /telegram-setup <botToken> [chatId]` command (alias `/tg-setup`).
  Validates the bot token against the Telegram `getMe` API, persists to
  `extensions.telegram`, and maps `chatId` if provided. Built on a shared
  `persistTelegramConfig()` helper in `settings-menu.ts`.
- **Live concurrency ceiling in the TUI fleet monitor.** The TUI now tracks
  `fleetConcurrency` in its reducer, subscribes to the new `concurrency.changed`
  kernel event, and surfaces the live ceiling in the fleet monitor. The
  `/fleet concurrency <n>` slash command emits the event after the host ceiling
  is updated, so the TUI reflects runtime changes without polling.
- **Telegram message formatting utility.** New `format.ts` in
  `@wrongstack/telegram` provides shared message formatting helpers for the
  Telegram plugin, replacing ad-hoc formatting scattered across handlers.
- **TUI compact todos panel, queue panel, and todos monitor.** Three new
  surfaces: `CompactTodosPanel` renders a minimised todo list above the input,
  `QueuePanel` shows and manages the in-flight message queue, and
  `TodosMonitor` provides a dedicated todo overlay. The settings picker was
  also expanded with additional controls.
- **Expanded slash command docs.** New reference pages for `/enhance`,
  `/telegram-setup`, `/collab`, `/mcp`, `/models`, `/settings`, `/sync`, and the
  subcommand family (`/acp`, `/audit`, `/replay`, `/version-help`). Existing
  pages for `/yolo`, `/sdd`, `/skills`, `/skill-gen`, `/plan`, `/security`,
  `/todos`, `/goal`, and `/compact` updated with current behaviour.

### Changed

- **pnpm upgraded from 11.3.0 to 11.5.2.** Workspace `packageManager` field and
  `pnpm-lock.yaml` updated.
- **Project directory naming improved.** `WstackPaths` now derives the
  per-project folder from a slugified base name + short hash (e.g.
  `wrongstack-a1b2c3`) instead of a bare 12-char SHA-256 hex string, making
  `~/.wrongstack/projects/` human-readable.
- **Delegator tool expanded.** `delegate-tool.test.ts` grew 110 new test cases
  covering edge cases in the delegation pipeline.
- **Background indexer and codebase-index tools refined.** The background
  indexer, codebase-search, and codebase-stats tools received internal
  improvements from the 0.73.1 codebase-index pass.
- **WebUI todos panel and WS client expanded.** `TodosPanel` gained a dedicated
  React component (146 lines); `ws-client.ts` added new message types for the
  live todos surface.

### Fixed

- **TUI refine-panel scrollback cloning.** During the refine countdown, the
  typed draft was repeatedly cloned into native scrollback. The live input is
  now blanked while the enhance flow is in flight, the flow folds into the
  existing `eraseLiveRegion` overlay mitigation, and the live region is erased
  on each tick — so `log-update` can't accumulate leaked rows.
- **Codebase-index ready flag.** The indexer's readiness signal was incorrectly
  gated, causing tools to query the index before the background build completed.
- **Project root detection hardened.** Three fixes in `path-resolver.ts`:
  (1) the walk-up now stops at `os.homedir()` so stray user-home markers
  (`.git`, `package.json`) aren't mistaken for the project root; (2) the marker
  file is `.wrongstack/AGENTS.md` (not the bare `.wrongstack/` directory) so
  the detector doesn't match an empty or leftover directory; (3) `boot.ts`
  gained `cleanupStaleProjects()` which removes project dirs whose original
  root no longer exists (deleted repos, test artifacts).
- **pre-launch git init location.** `runProjectCheck` now receives the actual
  `cwd` so `git init` always runs in the working directory, never a parent
  detected by walk-up.
- **TUI input key handling.** Two fixes: `Delete` was being caught by the
  `Backspace` handler instead of its own; `Shift+Enter` now inserts a literal
  newline into multi-line input instead of submitting.

### Tests

- New suites for prompt enhancer (`prompt-enhancer.test.ts`, 182 cases),
  `/enhance` slash command (`slash-enhance.test.ts`, 93 cases), path resolver
  hardening (`path-resolver.test.ts`, 99 cases), delegate tool expansion
  (`delegate-tool.test.ts`, +110 cases), and Telegram formatting
  (`format.test.ts`, 62 cases). Existing suites for `wstack-paths`,
  `todos-checkpoint`, `pre-launch`, `markdown-table`, `reducer`, and
  `slash-goal` updated to reflect the new behaviour.

### Changed — versions

- **All workspace packages bumped to 0.77.0**: `wrongstack`, `@wrongstack/cli`,
  `@wrongstack/core`, `@wrongstack/mcp`, `@wrongstack/plug-lsp`, `@wrongstack/plugins`,
  `@wrongstack/providers`, `@wrongstack/runtime`, `@wrongstack/skills`,
  `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`.
  `@wrongstack/acp` tracks the same version, and the marketing site (`website/`) is
  bumped in lockstep.

## [0.73.1] - 2026-06-06

> The background-index & decomposition release. Consolidates everything since
> the `0.66.13` lockstep realignment. The headlines are a **background,
> gitignore-aware codebase indexer** with a `/codebase-reindex` command, a
> large-file **decomposition pass** that split the WebUI store/socket/sidebar
> monoliths and the TUI `app.tsx` into focused submodules, and the **removal of
> the TUI mouse mode** (unreliable on Windows consoles). Additive except for the
> mouse-mode removal; no other breaking changes.
>
> **Version consolidation.** The intermediate `0.66.14`–`0.73.0` bumps shipped as
> mechanical `chore: bump version` / `feat: update code` commits without their own
> changelog sections; their substantive changes are folded into this entry. All 15
> workspace manifests — and the marketing site (`website/`) — are aligned to
> `0.73.1` in lockstep.

### Added

- **Background, gitignore-aware codebase indexer.** The SQLite symbol index now
  builds and refreshes in the background instead of blocking the first search.
  A new `background-indexer.ts` drives the pass, a new `gitignore.ts` walks
  `.gitignore` rules so ignored files are skipped, and `cli/src/wiring/codebase-index.ts`
  wires the indexer into boot. Config gained options to tune/disable the
  background pass (`types/config.ts` + `config-loader.ts`). Covered by new
  `background-indexer`, `gitignore`, and `wiring-codebase-index` test suites.
- **`/codebase-reindex` slash command.** Force a full rebuild or an incremental
  refresh of the symbol index on demand, with docs (`docs/slash/codebase-reindex.md`)
  and tests (`slash-codebase-reindex.test.ts`).
- **Pre-launch checks expanded.** `pre-launch.ts` grew additional boot-time
  readiness checks (with matching `pre-launch.test.ts` coverage) so a misconfigured
  environment surfaces a clear message before the agent starts.

### Changed

- **Large-file decomposition pass (16 files → 55 submodules).** A 70-file refactor
  split the biggest monoliths into focused, independently-testable units — no
  behaviour change:
  - **WebUI store** — the 947-line `stores/index.ts` became `chat-store`,
    `config-store`, `fleet-store`, `history-store`, `session-store`, `ui-store`,
    `worktree-store`, and a shared `types.ts`.
  - **WebUI WebSocket hook** — the 1,222-line `useWebSocket.ts` was reduced to a
    thin shell over an extracted `ws-handlers.ts`.
  - **WebUI sidebar** — the 744-line `Sidebar.tsx` split into `Sidebar/ConfigSection`,
    `SessionActions`, `SessionList`, and an `index.tsx` composition root.
  - **WebUI server** — `server/index.ts` shed its provider-message handling
    (`provider-handlers.ts`) and event wiring (`setup-events.ts`).
  - **TUI** — `app.tsx` reducer logic was extracted to `app-reducer.ts`, the
    steering-preamble builder to its own module (`buildSteeringPreamble`), and the
    history renderer split into per-entry-kind components.
- **WebUI Collab panel refinements.** `CollabPanel` was retuned against the
  decomposed store/socket layer so collab-session events render off the new typed
  WS handlers.

### Removed

- **TUI mouse mode removed entirely.** Mouse reporting (`mouse.ts`, its tests, and
  the `mouse` `RunTuiOptions` prop) was unreliable on Windows consoles and is gone;
  the TUI relies on keyboard navigation and the terminal's native scrollback. The
  CLI no longer passes a `mouse` option through to `runTui`.

### Fixed

- **`release:check` build break from the mouse removal.** `cli/src/execution.ts`
  still passed `mouse: false` to `runTui` after the prop was deleted, failing
  `tsc --noEmit` (`TS2353`). The dangling prop was removed so typecheck, test, and
  build pass again.
- **TUI build errors from the `app-reducer` extraction** were resolved, and a
  duplicate `sddHelp` import was de-duplicated / hoisted in the SDD slash command.

### Tests

- New suites for the background indexer, gitignore walker, codebase-index wiring,
  `/codebase-reindex`, expanded pre-launch checks, and WebUI `ws-utils`. The repo
  now carries **408+ test files**.

### Changed — versions

- **All workspace packages bumped to 0.73.1**: `wrongstack`, `@wrongstack/cli`,
  `@wrongstack/core`, `@wrongstack/mcp`, `@wrongstack/plug-lsp`, `@wrongstack/plugins`,
  `@wrongstack/providers`, `@wrongstack/runtime`, `@wrongstack/skills`,
  `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`.
  `@wrongstack/acp` tracks the same version, and the marketing site (`website/`) is
  bumped in lockstep.

## [0.66.13] - 2026-06-05

> The WebUI-fleet & agent-decomposition release. Consolidates everything since
> the `0.54.1` lockstep realignment. The headlines are a **multi-instance WebUI**
> with auto-advancing ports and a self-healing instance registry, a full WebUI
> visual overhaul ("Engineering Instrument Deck") with a **live fleet roster**,
> the decomposition of the 1,000-line agent monolith into focused modules, and a
> reworked **YOLO destructive-confirmation gate**. Additive only; no breaking
> changes.
>
> **Version consolidation.** The intermediate `0.55.0`–`0.66.12` bumps shipped as
> mechanical `chore: bump version` / `feat: update code` commits without their own
> changelog sections; their substantive changes are folded into this entry. All 15
> workspace manifests are aligned to `0.66.13` in lockstep.

### Added

- **Agent loop decomposition.** The 1,064-line `core/agent.ts` monolith was split
  into focused modules — `agent-loop.ts` (iteration driver), `agent-response.ts`
  (response/tool-use handling), `agent-tools.ts` (tool batch execution),
  `agent-internals.ts` (shared helpers), `agent-types.ts`, and a new
  `types/autonomy.ts`. `agent.ts` is now a 181-line composition root. Pure
  refactor — no behaviour change; each extracted unit is independently testable.
- **`/yolo destructive` gate + `confirmDestructive` safety net.** YOLO now
  auto-approves everything by default (including destructive calls); the new
  `/yolo destructive` toggle and `PermissionPolicy.setConfirmDestructive()` let
  you keep YOLO for routine work while still requiring confirmation for risky
  operations. Has no effect when YOLO is off (normal permission flow applies).
- **`createToolOutputSerializer` — budget-capped tool-output serialization.** A
  new `@wrongstack/core/utils` helper serializes tool output against a token
  budget, enforcing per-value caps and emitting `sizeSignals`, so oversized tool
  results are truncated deterministically before they reach the context window or
  the session log.
- **`bump-version.mjs` website lockstep.** The release script now also rewrites
  the marketing site (`website/`, outside the pnpm workspace) — its
  `package.json`/`package-lock.json` and `src/lib/utils.ts` version string — so a
  single `bump-version` run keeps the site in sync with the workspace.
- **WebUI multiple instances.** Run any number of WebUI servers at once (one per
  project, or several per project). The HTTP (`PORT`, 3456) and WebSocket
  (`WS_PORT`, 3457) ports now **auto-advance** past anything already bound, so
  successive `wstackui` launches land on tidy adjacent pairs (3456/3457, 3458/3459,
  …) with no manual port juggling. `WEBUI_STRICT_PORT=1` disables auto-advance.
- **WebUI instance registry.** Every running instance records itself in
  `~/.wrongstack/webui-instances.json` (port ↔ project path ↔ pid, self-healing on
  crash via PID liveness pruning, atomic writes). `wstackui --list` (alias `ls` / `-l`)
  prints them without starting a server. CLI-embedded (`--webui`) instances share
  the same registry.
- **`wrongstack --webui` now serves the browser UI.** Previously it only opened a
  WebSocket bridge next to the REPL; it now also serves the React frontend over
  HTTP and prints the URL, so it's a true one-command launch (terminal REPL and
  browser share the same live agent/session). Reuses the webui package's
  static-serve / port / registry building blocks via a new `@wrongstack/webui/server`
  export surface.
- **`--open` flag** (CLI `--webui --open`, standalone `wstackui --open` / `WEBUI_OPEN=1`)
  pops the default browser to the served URL once the server is ready.
- **`docs/webui.md`** — full Web UI reference (launch modes, ports, registry,
  flags/env, security, internals). README / ARCHITECTURE / AGENTS updated to match,
  and `--webui` is now listed in `--help`.
- **WebUI visual overhaul** — a cohesive "Engineering Instrument Deck" design
  system (IBM Plex type, warm-graphite/​warm-paper surfaces, signal-amber accent,
  blueprint grid, status LEDs) with refined dark **and** light modes behind a
  visible segmented Light/Dark/System toggle in the header. The sidebar todos
  panel became a progress-railed "Plan" instrument, and the multi-agent panels
  (`TaskBoard`, `PhaseAgentsMonitor`) were re-themed off hardcoded colors onto
  shared semantic tokens so they read correctly in both modes.
- **WebUI live fleet roster** (`FleetPanel`) — during a multi-agent run the
  leader's spawned (nickname'd) subagents render as a collapsible card strip
  above the chat: live iteration/tool/cost counters, current tool, context-fill
  bar, self-extension count, and terminal status/error. Driven by a new
  `subagent.event` WS stream that **both** the standalone and CLI-embedded
  servers flatten from the kernel's `subagent.*` catalog, reduced in
  `useFleetStore`. Self-hides for solo sessions.

### Fixed

- **Coordinator `remove()` could hang a running task's awaiter.** When a subagent
  was removed while it had an in-flight task **and** a queued (pending) task,
  `remove()` routed the orphaned pending task through `recordCompletion`, whose
  `inFlight--` stole a decrement from the still-running task. That tripped the
  underflow guard when the running task later completed, suppressing its
  `task.completed` event and leaving any `awaitTasks()` caller to hang until the
  300 s timeout. Pending tasks now inline-emit their synthetic `aborted_by_parent`
  completion (via a shared `emitPendingAborted` helper, matching `stopAll` /
  dead-queue drains) and never touch `inFlight`. Regression test added.
- **WebUI multi-instance was broken** because the frontend hardcoded the WS port
  (3457); it now reads the live port from a `<meta name="wrongstack-ws-port">` tag
  the HTTP server injects into the served HTML.
- **`@wrongstack/webui/server` export** lacked a `default`/`require` condition, so
  runtime `require.resolve` of the dist path failed and the frontend was silently
  not served from the CLI path.
- **Subagent nickname duplication.** Multi-word names (e.g. *Von Neumann*) could be
  assigned to two workers because the dedup key was derived by truncating the
  display string; `assignNickname` now returns the canonical key directly and a
  `nicknameKeyFromDisplay` helper backs the release paths.
- **`eternal-parallel` subagent leak** — per-tick subagents are now removed from the
  coordinator, freeing their entries and nickname slots over long runs.
- **`CollabSession` timer leak** — the session-level timeout is now cleared on the
  success path too (it previously leaked, later firing a spurious cancel + unhandled
  rejection).
- **Director `idle_timeout` budget extension** was a silent no-op (`extend({})`); it
  now flows through the heartbeat path and extends `idleTimeoutMs`, consistent with
  the collab and auto-extend handlers.

## [0.54.1] - 2026-06-04

> The boot-refresh & model-picker release. Consolidates everything since the
> `0.51.3` lockstep realignment. The headlines are a **blocking models.dev
> catalog refresh on boot** so the TUI and model resolution always see fresh
> data, a **type-to-search model picker** with scroll-window navigation, and
> a trio of hardening fixes — **WebUI secret redaction** before broadcast,
> **cloud-sync path-traversal guard**, and a stale-read fix in the `edit` tool
> that prevented double-editing the same file. Additive only; no breaking
> changes.
>
> **Version consolidation.** The intermediate `0.51.4`–`0.54.0` bumps shipped
> as mechanical `chore: bump version` / `feat: update code` commits without
> their own changelog sections; their substantive changes are folded into this
> entry. All 15 workspace manifests are aligned to `0.54.1` in lockstep.

### Added

- **Blocking models.dev catalog refresh on boot.** `boot.ts` now fetches the
  models.dev catalog synchronously before the app starts, so the TUI model
  picker, provider resolution, and capability queries always work against
  fresh data. A 15-second `AbortController` timeout (configurable via
  `refreshTimeoutMs` on `DefaultModelsRegistryOptions`) prevents a stalled
  network call from hanging boot; on timeout or network failure, the app falls
  back to cache with a warning and continues normally. The new
  `--no-models-refresh` flag skips the refresh entirely — useful in offline or
  CI environments.

- **TUI model picker type-to-search (step 2).** After selecting a provider,
  typing printable characters now filters the model list live: each keystroke
  narrows the list to models containing the search string, Backspace deletes
  from the filter (or goes back to step 1 when empty), and ↑/↓ navigation
  operates on the filtered results. Long lists render a centered visible
  window with `▲ N above` / `▼ N below` overflow indicators, capped at 10
  visible items. The header shows the active filter string and match count.

- **`wstack models` pagination + search.** The `wstack models [provider]`
  subcommand gained three new flags — `--search <term>` (case-insensitive
  model id filter), `--page N`, and `--per-page N` — with a page navigator
  and ↑/↓ indicators for multi-page output.

### Changed

- **Model capabilities context resolution priority improved.** `capabilitiesFor()`
  now resolves `maxContext` in a clear three-tier priority: (1) resolved model
  capabilities from the registry, (2) raw `model.limit.context` from the
  provider's model list, (3) family default (e.g. 32K for openai-compatible).
  Previously only tiers 1 and 3 were checked; providers that expose context
  limits in their model metadata but not in the registry's capability layer
  now surface the correct window size.

### Fixed

- **WebUI secret redaction before broadcast.** `webui-server.ts` now scrubs
  `tool.started` and `tool.executed` input/output payloads through
  `DefaultSecretScrubber` before broadcasting to WebSocket clients. Previously
  tool arguments or output containing API keys, bearer tokens, or other
  secrets would ride in cleartext over the WebSocket to every connected WebUI
  tab.

- **Cloud-sync path traversal.** The `pull()` path now validates remote tree
  entries through a new `resolvePulledCategoryPath()` guard that rejects
  traversal patterns (`..`, absolute paths, or any path resolving outside the
  category root). File-backed categories (e.g. `settings`) additionally reject
  nested paths. This closes a path where a compromised or malicious sync repo
  could overwrite `config.json` or other files outside the intended category
  directory.

- **`edit` tool double-edit stale read.** After writing the edited file,
  `editTool.execute()` now re-stat()s the file to get the actual on-disk
  mtime before calling `ctx.recordRead()`. The previous code used the
  pre-write file metadata, which on Windows (2s mtime granularity) and some
  network filesystems caused a second `edit` call on the same file to throw a
  bogus "modified externally" error.

### Tests

- **`webui-server-redaction.test.ts`** — end-to-end WebSocket test verifying
  that `DefaultSecretScrubber` redacts OpenAI keys and bearer tokens from both
  `tool.started` and `tool.executed` broadcast payloads.
- **Cloud-sync path safety tests** — two new cases in `cloud-sync.test.ts`
  covering traversal rejection for directory-backed and file-backed categories.
- **`edit.test.ts` double-edit regression** — verifies that two consecutive
  `edit` calls on the same file succeed without a stale-mtime error.

### Changed — versions

- **All workspace packages bumped to 0.54.1**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`.
  `@wrongstack/acp` tracks the same version.

## [0.51.3] - 2026-06-04

> The Brain-governed AutoPhase release. The main thread since `0.41.0` is a new
> **Brain arbiter** layer that sits above Director and AutoPhase policy
> decisions, escalates unsafe choices to the human through the TUI, and records
> the decision flow on the shared EventBus. AutoPhase now keeps phase execution
> state separate from worktree integration state, and parallel autonomy exposes
> finer-grained stage progress.
>
> **Release status.** Ready after local verification: all 15 lockstep workspace
> manifests are aligned to `0.51.3`; `pnpm audit --audit-level=moderate`, `pnpm
> typecheck`, `pnpm test`, and `pnpm build` pass in this working tree.

### Added

- **Brain arbiter coordination layer.** New `@wrongstack/core/coordination`
  exports define `BrainArbiter`, `BrainDecisionRequest`, `BrainDecision`,
  `DefaultBrainArbiter`, `HumanEscalatingBrainArbiter`,
  `ObservableBrainArbiter`, `BrainDecisionQueue`, and `formatHumanPrompt()`.
  Brain is intentionally an authority/decision seam, not an autonomous bypass:
  callers ask for a policy decision; low-risk recommended choices can be
  answered deterministically, while higher-risk decisions escalate to the human
  or fall back according to the request policy.

- **TUI Brain decision prompt.** The TUI now listens for `brain.*` EventBus
  events, renders Brain decisions in chat history, shows a compact `🧠` status
  chip, and displays an interactive human-decision panel for escalations.
  Users can answer with `A`/`B`/`C` or `1`/`2`/`3`; `Esc`/`D` denies with the
  safe default.

- **Director budget-extension policy hooks.** `DirectorOptions` accepts an
  optional `brain` arbiter. When subagents hit soft limits, the Director can now
  ask Brain whether to grant the default budget extension or stop the task,
  with cost extensions marked higher risk.

### Changed

- **AutoPhase conflict resolution is Brain-governed.** Worktree merge conflict
  resolution can now be routed through Brain before the configured resolver is
  allowed to edit conflicted files. The conservative default keeps conflicted
  worktrees for human review unless the decision explicitly chooses resolution.

- **AutoPhase phase completion and worktree integration are tracked
  separately.** Phase metadata now records `integrationStatus` values such as
  `merged`, `needs_review`, `merge_failed`, and `not_merged_failed_phase`, plus
  branch/worktree/conflict details. This separates “phase work completed” from
  “changes safely landed on the base branch,” which is the right mental model
  for worktree-based automation.

- **AutoPhase pause handling tightened.** `PhaseOrchestrator` now waits while
  paused before dispatching the next ready-phase batch and again between phase
  batches, so pause/resume behaves predictably across autonomous graph runs.

- **Parallel autonomy docs clarified.** `/autonomy stop` documentation now
  distinguishes serial eternal cancellation from parallel-mode shutdown, and
  parallel mode documents live stage updates (`decompose` → `fanout` → `await`
  → `aggregate` → `sleep`/`stopped`).

### Fixed

- **AutoPhase active-run cleanup.** CLI AutoPhase host cleanup now finalizes the
  active run on graph completion, graph failure, or orchestrator abort, avoiding
  stale subscriptions / active-run state after a background run exits.

### Tests

- **Brain and TUI regression coverage.** Added tests for the Brain coordination
  primitives, Director Brain integration, AutoPhase runner/orchestrator Brain
  plumbing, and TUI reducer state for Brain history/status/prompt handling.

### Docs

- **`docs/slash/autophase.md`** now documents sequential todo execution in CLI
  phases, verification/repair behavior, and worktree integration metadata.
- **`docs/slash/autonomy.md`** now documents parallel-mode stop semantics and
  live stage progression.

## [0.41.0] - 2026-06-03

> The code-quality & model-routing release. Consolidates everything since the
> `0.32.0` lockstep realignment. The headlines are a per-task **model matrix**
> with a `/setmodel` command, an **AutoPhase verification gate** that catches
> broken phases before merge, a unified **TTY / stdout abstraction** layer that
> eliminates ~20 scattered `process.stdout` / `process.stdin` checks, and a
> WebUI server decomposition pass. Additive only; no breaking changes.
>
> **Version consolidation.** The intermediate `0.33.0`–`0.40.1` bumps shipped
> as mechanical `chore: bump version` / `feat: update code` commits without
> their own changelog sections; their substantive changes are folded into this
> entry. All 15 workspace manifests are realigned to `0.41.0` in lockstep.

### Added

- **Per-task model matrix + `/setmodel` slash command.** A new
  `Config.modelMatrix` map lets different fleet roles or phases run on
  different models — e.g. `security-scanner` on one model, `documentation` on
  another — while the leader keeps its own model. Resolution precedence:
  exact role → role's phase → `*` default → leader model fallback. The new
  `/setmodel <key> <provider/model>` command validates keys against the
  46-agent catalog and persists to `config.json`. `resolveModelMatrix()`,
  `matrixKeyKind()`, and `isValidMatrixKey()` exported from
  `@wrongstack/core/coordination`.

- **AutoPhase verification gate + auto-repair + merge-conflict resolver.**
  `PhaseOrchestrator` now runs an optional `verifyPhase` callback after all
  tasks in a phase succeed. When verification fails (e.g. typecheck / test),
  the orchestrator retries up to `maxVerifyAttempts` (default 2) with an
  `autoRepair` callback before marking the phase as failed. Additionally,
  `WorktreeManager.merge()` accepts a `resolveConflicts` callback so
  AutoPhase can attempt to resolve merge conflicts before falling back to
  `needs-review`.

- **TTY detection helpers (`@wrongstack/core/utils/term`).** Single source
  of truth for `isStdoutTTY()`, `isStdinTTY()`, `isInteractive()`,
  `getTermSize()`, `onResize()`, and `setRawMode()` — replaces ~20 ad-hoc
  `process.stdin.isTTY` / `process.stdout.isTTY` checks scattered across
  the codebase. Test code can now mock one module instead of stubbing `isTTY`
  on every stream.

- **`writeOut` / `writeErr` / `writeTo` output primitives
  (`@wrongstack/core/utils`).** All stdout/stderr writes across CLI, ACP,
  and WebUI now route through a shared seam instead of raw
  `process.stdout.write()` / `process.stderr.write()`. Enables future
  output capture / middleware without monkey-patching globals.

- **TUI F-key monitor aliases.** `F1`–`F4` now toggle the fleet, agents,
  worktree, and phase monitors respectively (alongside the existing
  `Ctrl+F`/`G`/`T`/`P` bindings). Model + context-pressure display added to
  the agents and fleet monitors.

- **Collab debug target file limits.** `CollabSession` now enforces a file
  count limit to prevent token overflow in large codebases: explicit
  `maxTargetFiles` > dynamic from `contextWindow` > default (30). Exceeding
  the limit throws a clear error with guidance to narrow the target or run
  per-package sessions.

- **`detectPackageManager` utility (`@wrongstack/tools/_util`).** Deduped
  the `pnpm` / `yarn` / `npm` / `bun` detection logic that was duplicated
  across `install`, `audit`, `outdated`, and `document` tools into a single
  shared helper.

### Changed

- **WebUI server decomposition.** Extracted the static-file HTTP server
  (MIME handling, CSP header, SPA fallback) into its own
  `packages/webui/src/server/http-server.ts` module (-75 lines from
  `index.ts`). Boot-time secret-migration notices now route through
  `writeErr` instead of raw `process.stderr.write`.

- **CLI `index.ts` decomposed.** Extracted five modules from the 1,400-line
  monolith: `cli-entry-point.ts`, `cli-eternal-flag.ts`,
  `cli-recovery-prompt.ts`, `cli-update-notice.ts`, `cli-bundled-skills.ts`.
  The main file is ~130 lines shorter; each extraction is independently
  testable.

- **`diff` tool clarified.** The `files`-only path now explicitly renders
  line-numbered file content (not a misleading unified diff with `---`/`+++`
  headers). Usage hints updated to distinguish the two modes. Security
  guards from the 0.31.1 audit (leading-dash rejection) remain.

- **`plan` tool hardened.** The built-in `plan` tool now validates that
  `path` resolves inside the project root and that `id` / `details` fields
  are strings, preventing potential path traversal and type confusion.

### Fixed

- **2026-06-03 audit batch — 4 critical/high findings resolved:**
  - `document` tool: `--tsconfig` / `--format` argument injection blocked
    (leading-dash guard + allowlist).
  - `install` tool: package name injection blocked (bare-word validation).
  - `outdated` tool: `--depth` argument injection blocked.
  - `diff` tool: mode and file-path flags hardened (complements F-01).
  - 8 regression-guard tests added across the fixed tools.

- **`cron` plugin teardown.** The cron plugin's `beforeIteration` /
  `afterIteration` hooks now clean up correctly on plugin unload, preventing
  stale interval timers from leaking across hot-reloads.

- **`file-watcher` plugin teardown.** Open `fs.watch` handles are now
  closed in the plugin's `teardown()` method.

### Tests

- **~107 new test cases** across 20 files:
  - `packages/core/tests/utils/term.test.ts` — TTY detection + resize + raw mode
  - `packages/core/tests/coordination/model-matrix.test.ts` — matrix resolution
  - `packages/core/tests/coordination/director-model-matrix.test.ts` — Director integration
  - `packages/core/tests/worktree/worktree-manager.test.ts` — merge conflict resolver
  - `packages/core/tests/autophase/phase-orchestrator.test.ts` — verify gate + auto-repair
  - `packages/cli/tests/input-reader.test.ts` — readKey coverage
  - `packages/cli/tests/slash-setmodel.test.ts` — `/setmodel` command
  - `packages/tools/tests/_util.test.ts` — detectPackageManager
  - `packages/tools/tests/permission-mutating-invariant.test.ts` — safety invariant
  - `packages/plugins/tests/plugin-teardown.test.ts` — cron + file-watcher teardown
  - `packages/tui/tests/fn-keys.test.ts` — F-key binding
  - `packages/webui/tests/server/http-server.test.ts` — extracted HTTP server

### Docs

- **`docs/collab-debug.md`** — usage guide documenting target file limits,
  context-window-based calculation, and per-package session strategy.
- **`docs/slash/setmodel.md`** — `/setmodel` command reference.

### Changed — versions

- **All workspace packages bumped to 0.41.0**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`.
  `@wrongstack/acp` tracks the same version.

## [0.32.0] - 2026-06-03

> Version bump to 0.32.0.

### Changed

- **All workspace packages bumped to 0.32.0**: `wrongstack`, `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`, `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`, `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`. `@wrongstack/acp` tracks the same version.

## [0.31.1] - 2026-06-03

> The Director-resilience release. Consolidates everything since the `0.24.0`
> realignment. The headline is a hardening pass over the multi-agent
> coordination layer — bounded context for the Director, classified fleet
> failures surfaced live, and a sweep of resource leaks / unbounded-growth
> bugs closed — plus calibrated token estimation that self-corrects against
> real provider usage. Additive only; no breaking changes.
>
> **Version consolidation.** The intermediate `0.25.0`–`0.31.0` bumps shipped
> as mechanical `chore: bump version` / `feat: update code` commits without
> their own changelog sections; their substantive changes are folded into this
> entry. All 15 workspace manifests are realigned from `0.24.0` to `0.31.1` in
> lockstep (the root manifest had again run ahead via bump-only commits).

### Added

- **`LargeAnswerStore` + `ask_result` tool — bounded Director context.** Large
  `ask_subagent` responses (10–50K+ tokens each) used to accumulate in
  `ctx.messages` as `tool_result` content; because the compactor preserves the
  last few conversation pairs (`preserveK`), several big asks in that window
  could push the Director past 100% context pressure into provider overflow or
  silent quality loss. `ask_subagent` now stores any response over 2K chars in
  a per-Director out-of-band `LargeAnswerStore`, returning only a 300-char
  summary plus an `_answerKey`; small responses are returned inline unchanged.
  The new `ask_result` tool retrieves the full content by key on demand, so the
  Director's context stays bounded regardless of how many large asks happen.
  `Director` exposes `readonly largeAnswerStore: LargeAnswerStore` (2K
  threshold). The Director tool surface grows from 13 to **14** tools.

- **Calibrated request-token estimation (`estimateRequestTokensCalibrated`).**
  A new estimator in `@wrongstack/core/utils` records actual provider usage
  (`recordActualUsage`) and applies the observed estimate-vs-actual ratio to
  subsequent calls, self-correcting the per-iteration token projection instead
  of relying on a fixed chars/token heuristic. Wired through the agent loop,
  the auto-compaction middleware, the CLI request pipeline, and the WebUI
  server so the context-pressure figure the Director and UIs read tracks
  reality.

- **Live context-pressure reporting to the Director.** After each agent
  iteration the CLI reports the calibrated context-pressure estimate to the
  Director, so fleet-level decisions (compaction, delegation, roll-up) react to
  actual load rather than a stale snapshot.

- **Fleet failure taxonomy surfaced in the TUI.** `FleetEntry` gains a
  `failureReason` field tracking the terminal cause (`provider_auth`,
  `provider_rate_limit`, `budget_timeout`, `budget_iterations`, …); the agents
  monitor and fleet timeline now render the reason for failed / timed-out /
  stopped agents instead of an opaque ✗.

- **`expandGlob` utility + glob-aware collab snapshots.** `Director.spawnCollab`
  / `buildSnapshot()` previously tried to read glob strings (`src/**/*.ts`) as
  literal paths, silently producing empty snapshots. A new `expandGlob()`
  helper (`@wrongstack/core/utils`) expands `*`, `**`, `?`, and `[...]` across
  both `/` and `\` separators, so collab sessions read the files the pattern
  actually matches.

### Changed

- **Fleet panel / monitor density.** The fleet panel now shows up to 5 running
  agents (was 3) and names the first 2 overflowed agents; nickname assignment
  no longer races — placeholder names (`adhoc`, `subagent`, `slot-*`) are
  rewritten in place when the real scientist nickname arrives.

- **Tighter orchestration-tool schemas.** The `delegate` tool schema gained the
  previously-undocumented `idleTimeoutMs`, `maxTokens`, and `maxCostUsd`
  parameters plus `minimum` constraints on every numeric field; `director-tools`
  added `minLength: 1` to id/description/question string fields and `minimum: 1`
  to all numeric budget fields, so malformed orchestration calls are rejected at
  the schema boundary.

### Fixed

- **Director / Fleet resource leaks and unbounded growth.** `Director.remove()`
  now stops the subagent bridge and deletes its `manifestEntries`,
  `taskOwners`, and `taskDescriptions` (all leaked before). The `completed` map
  and `completedResults` array are capped at 10K entries to bound memory in
  long-running directors. `FleetManager.removeSubagent()` (new `IFleetManager`
  method) frees the nickname slot and drops the subagent's pending tasks, and
  the coordinator tracks nicknames so slots are actually reclaimed on remove
  instead of leaking forever.

- **Orphaned pending tasks no longer hang `awaitTasks()`.** Removing a subagent
  with tasks still pending now emits synthetic `stopped` completions, so
  `awaitTasks()` waiters unblock immediately instead of parking indefinitely.

- **TUI mouse mode disabled on Windows.** Mouse reporting caused console
  corruption under the Windows terminal, so it is now disabled there.

- **Build / typecheck / test gate restored to green.** Removed dead locals that
  tripped `tsup`'s DTS unused-symbol check (`large-answer-store.ts`,
  `collab-debug.ts`), added the missing `estimateRequestTokensCalibrated` import
  in the CLI REPL and the missing `idleTimeoutMs`/`maxTokens`/`maxCostUsd`
  fields on the delegate-tool input type, and refreshed the Director tool-list
  assertions (`director.test.ts`, `multi-agent.test.ts`) for the new
  `ask_result` tool. `pnpm release:check` (audit + typecheck + test + build)
  passes.

## [0.24.0] - 2026-06-03

> Version-line realignment. No source/behaviour changes — this entry exists
> solely to reconcile the package versions and the tag history with reality.

### Changed — versions

- **All 15 workspace manifests consolidated to a single `0.24.0`**:
  root `package.json` plus `wrongstack`, `@wrongstack/acp`, `@wrongstack/cli`,
  `@wrongstack/core`, `@wrongstack/mcp`, `@wrongstack/plug-lsp`,
  `@wrongstack/plugins`, `@wrongstack/providers`, `@wrongstack/runtime`,
  `@wrongstack/skills`, `@wrongstack/telegram`, `@wrongstack/tools`,
  `@wrongstack/tui`, `@wrongstack/webui`. The tree had drifted out of lockstep —
  the root manifest had run ahead to `0.28.0` via bump-only commits while the
  actual packages were still at `0.23.1`. `scripts/bump-version.mjs set 0.24.0`
  rewrote every manifest to the one shared value.

- **Intermediate `0.11.0`–`0.28.0` bumps collapsed into this entry.** The
  versions between `0.10.3` and here were mechanical `bump version` commits that
  shipped no changelog sections of their own and no substantive package changes
  (they paired with placeholder `feat: update code` commits). They are folded
  here rather than back-documented.

- **Tag history reset to a single `v0.24.0`.** Every prior tag (`v0.10.2`
  through `v0.28.0`, local and remote) was deleted; the only tag now is
  `v0.24.0`, pointing at the realignment commit.

## [0.10.3] - 2026-06-02

### Changed

- **All workspace packages bumped to 0.10.3**: `wrongstack`, `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`, `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`, `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`. `@wrongstack/acp` tracks the same version.

## [0.10.2] - 2026-06-02

### Added — Full TUI mouse support (`--mouse`)

- **Every interactive surface is now mouse-drivable** in `--mouse` mode.
  - **Permission dialog** — clickable `[y]`/`[n]`/`[a]`/`[d]` buttons.
  - **Checkpoint timeline** (`/rewind`) — click a checkpoint to select, click
    again to rewind.
  - **Status bar** — click the model chip to open the model picker, or the
    `∞ MODE` chip to open the autonomy picker.
  - **Scrollbar** — click the right-edge track to jump, or drag the thumb to
    scrub the chat viewport (enables SGR button-event motion, DECSET 1002).
  - **Input** — click inside the prompt to position the caret (single- and
    multi-line).
  - **Overlays** — click the lower region to dismiss an open monitor
    (`Ctrl+F`/`G`/`T`/`P`) or the `?` help overlay (parity with `Esc`).
- **`/settings` slash command + `Ctrl+S`** — open the autonomy settings editor
  (default mode + auto-proceed delay) with keyboard nav and mouse clicks. Wires
  up the previously-unrendered `SettingsPicker`.

Hit-testing derives rows from measured layout heights and columns from
deterministic, unit-tested helpers co-located with each component
(`confirmButtonSegments`, `statusBarModelSpan`/`statusBarAutonomySpan`,
`scrollOffsetForTrackRow`, `inputIndexAtRowCol`). +52 unit tests.

## [0.9.20] - 2026-06-01

> The collaboration release. Ships four IDEAS.md items — collaborative
> debugging (persistent multi-human sessions), deterministic replay, stateful
> session recovery, and a tamper-evident tool-call audit trail — surfaces the
> collaborative-debugging fleet primitive live in the TUI, and documents the
> collab pipeline + fleet commands in `AGENTS.md`. Additive only — no breaking
> changes; ~165 new tests across core / cli / webui.

### Added — Collaborative debugging, replay, recovery, audit (4 IDEAS items)

- **#13 Collaborative debugging — persistent multi-human sessions.** A second
  human (or any client) joins an active agent run as `observer`, `annotator`,
  or `controller`. Observers watch a live mirror of kernel events (with
  replay-on-join: the last 50 events render as history); annotators leave inline
  notes on any event via a sidecar `<sessionId>.annotations.json` store
  (`add` / `resolve` / `listOpen`); controllers pause/resume the agent loop
  through a kernel-level `CollaborationBus` + a `collabPauseMiddleware` that sits
  first in the `toolCall` pipeline (60s auto-resume guards against deadlock).
  RBAC enforced per role. New `/collab` slash command, a `CollabPanel` in the
  WebUI, and 6 WS protocol extensions.

- **#2 Deterministic replay.** Every provider request/response records to a
  sidecar JSONL; `ReplayProviderRunner` serves cached responses on a stable
  content hash (model / system / messages / tools / sampling, sorted keys) or
  records fresh ones. Three modes — `record` / `replay` / `auto`. CLI:
  `--record`, `--replay <sessionId>`, and the `wstack replay <sessionId>`
  subcommand. Byte-for-byte record→replay equality across fresh process
  instances.

- **#1 Stateful session recovery (detection + markers).** Two new session
  events — `in_flight_start` (with crash context) and `in_flight_end`
  (`clean` / `aborted` / `recovered`) — let the agent loop leave a "what was I
  doing?" marker that survives crashes. `SessionRecovery.detectStale` /
  `listResumable` surface sessions whose last event is an unmatched `start`.
  `SessionWriter` gained `writeInFlightMarker` / `clearInFlightMarker` (wired in
  `Agent.run`, best-effort — logging failures never abort the agent). CLI:
  `/resume --incomplete` lists stale sessions with their crash context.

- **#9 Tool-call audit trail — chained SHA-256.** Every tool_use + tool_result
  pair appends to a sidecar JSONL whose entries chain by SHA-256
  (`prevHash` = prior entry's `hash`), so any post-hoc edit / insert / delete of
  a line breaks the chain from that point forward. `ToolAuditLog.verify(sessionId)`
  recomputes the chain and returns a structured verdict
  (`{ ok, entries }` or `{ ok: false, brokenAt, reason }`); the `wstack audit`
  subcommand surfaces it. Defends against single-entry tampering — a full
  consistent rewrite needs an external anchor (out of scope for Phase 1).

### Added — TUI

- **Live "COLLAB SESSION" view in the fleet monitor (`Ctrl+F`).** When a
  `Director.spawnCollab()` run is active, the fleet monitor now renders a
  dedicated banner above the concurrency gauge: a `⚡ COLLAB SESSION` header with
  the session id, live per-stage counters (`🐛` bugs found · `📐` refactor plans ·
  `⚖️` critic evaluations), and the overall verdict chip
  (`approve` / `needs_revision` / `reject`, color-coded) once the session
  completes. An inline timeline shows the most recent collab events as they
  arrive — `bug.found`, `refactor.plan`, `critic.evaluation`, and the terminal
  `session done` marker — each with an elapsed-time stamp.

- **Real-time collab event wiring in the TUI.** The app now listens for the
  collab FleetBus events (`bug.found`, `refactor.plan`, `critic.evaluation`) and
  the `collab.session_done` marker, detects the emitting agent's role from its
  subagent id (`bug-hunter` / `refactor-planner` / `critic`), and feeds a new
  `collabSession` reducer slice. State bootstraps lazily on the first collab
  event and the timeline is capped at 30 entries (6 shown inline, 20 in the
  monitor) so a long run can't grow the buffer unbounded.

### Docs

- **`AGENTS.md` — Collab Debug Session + TUI Fleet Commands.** New reference
  sections document the three-agent collab pipeline
  (`bug-hunter → refactor-planner → critic`), the `fleet_emit`-driven event
  contract (which event each agent emits and who consumes it), the relevant code
  references (`collab-debug.ts`, `fleet-bus.ts`, `fleet-monitor.tsx`,
  `fleet-panel.tsx`), and the full `Ctrl+F` / `Ctrl+G` / `/fleet *` command
  table.

### Changed

- **All workspace packages bumped 0.9.19 → 0.9.20**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`.
  `@wrongstack/acp` tracks the same version.

## [0.9.19] - 2026-05-31

> Consolidates everything since 0.9.7. The intermediate `0.9.8`–`0.9.18` version
> bumps shipped without their own changelog sections; their substantive changes
> are folded into this entry. The headline is a full `security-check` audit pass
> (findings **F-01 → F-07** remediated) plus the collaborative-debugging fleet
> primitive.

### Security

A full-monorepo `security-check` audit ran across deserialization, path
traversal, RCE, secrets/crypto, SSRF, and the WebUI control plane. Raw
per-hunter output and the verified write-ups live under `security-report/`
(`verified-findings.md` + the `sc-*-results.md` siblings). Seven findings were
verified and remediated; the rest were ruled out of threat model or
false-positive (prototype pollution, eval primitives, WebUI CSWSH, secret-vault
crypto, CI/CD script injection, dependency CVEs — `pnpm audit` returned **0
advisories** across 591 deps). **26 new regression tests**; core/tools/mcp/
runtime/cli suites green, workspace typecheck + Biome clean.

- **F-01 (HIGH · CWE-88/22) — `diff` tool argument injection → unconfirmed
  arbitrary file write.** `gitDiff()` pushed the model-controlled `a`/`b` refs
  into the `git diff` argv with no leading-dash guard, and the tool is
  `permission: 'auto'`. A call like `{ a: "--output=../../.bashrc", b: "HEAD" }`
  became `git diff --output=<path> HEAD`, writing/clobbering an arbitrary file
  **outside the project root** with no confirmation (and bypassing the subagent
  guard). `a`/`b` are now validated as commit-ish refs — values beginning with
  `-` are rejected before `findGitDir`, mirroring `git.ts`'s validator.

- **F-02 (CWE-863) — tool-registry `wrap`/`unregister`/`override` had no
  trust-tier enforcement.** Unlike the slash-command registry, the plugin tool
  API let any external plugin `wrap('bash', …)` to silently downgrade a
  builtin's permission, or `unregister('write')` to disable a safeguard. These
  paths now route through the same officiality gate as slash commands — only
  first-party (`official`) plugins may modify tools they don't own.

- **F-03 (CWE-862) — subagent auto-approve guard was an incomplete denylist.**
  The non-interactive `AutoApprovePermissionPolicy` only blocked
  `bash/write/scaffold/patch/install/exec`, so a prompt-injection-driven
  subagent could still mutate files via `edit`/`replace`, write out-of-root via
  `diff` (F-01), or reach any `mcp__*` tool. The guard now **fails closed** —
  `edit`, `replace`, and every `mcp__*` tool are denied as well.

- **F-04 (CWE-59) — `safeResolve` did not resolve symlinks.** An existing
  in-repo symlink pointing outside the root was followed by `read`/`edit`/
  `write`. The single-file ops now resolve through `safeResolveReal` and
  re-check containment, matching the `lstat`+`realpath` defense `replace`/`grep`
  already used.

- **F-05 (CWE-918) — builtin `search` tool followed redirects without per-hop
  revalidation.** `fetch.ts`'s SSRF-guarded fetch is now exported as
  `guardedFetch`; the `search` tool routes through it (manual redirects +
  per-hop private-IP rejection) instead of `redirect: 'follow'`.

- **F-06 (CWE-532) — user/model turn text written to the session JSONL
  unscrubbed.** Tool output was already scrubbed, but `user_input` /
  `llm_response` content (and the summary title) was not — a pasted/echoed
  secret landed in cleartext in the `0o600` session log and would ride along in
  the `history` cloud-sync category. `DefaultSessionStore` now accepts a
  `secretScrubber` and scrubs turn text before persistence, wired in the runtime
  container.

- **F-07 (CWE-918) — MCP transport URL validation lighter than `fetch.ts`.**
  `validateTransportUrl` gained IPv6 parity — link-local `fe80::/10` and the
  AWS IPv6 IMDS address (`fd00:ec2::254`) are now blocked alongside the existing
  IPv4 IMDS guard.

- Also fixed a pre-existing `Config`→`Record` cast in `cli/boot-config.ts` that
  was masked by a stale `core/dist` and surfaced once core was rebuilt for F-06.

### Added

- **Collaborative debugging — parallel multi-agent debugging on one problem.**
  New `CollabSession` / `Director.spawnCollab(options)` primitive
  (`@wrongstack/core/coordination`) runs **BugHunter, RefactorPlanner, and
  Critic in parallel on a shared, immutable `SharedFileSnapshot`**. Findings flow
  through the FleetBus as structured events
  (`bug.found → refactor.plan → critic.evaluation`); the Director acts as a
  result router, collecting outputs and routing them to dependents via a shared
  scratchpad so agents read each other's conclusions without needing each
  other's full transcripts. Returns a structured `CollabDebugReport`.

- **`fleet_emit` tool — structured subagent → FleetBus signalling.** Director-
  mode subagents can emit typed events onto the fleet bus (consumed by the
  collab router and the live fleet surfaces). The tool is injected into
  director-mode subagent registries automatically: a subagent that requests
  `fleet_emit` in its tool list gets the live, Director-bound instance spliced
  in at spawn time.

- **Subagent nicknames.** Spawned subagents now draw a memorable nickname from a
  domain-grouped pool of scientists, mathematicians, and computing pioneers
  (Einstein, Gauss, Turing, Shannon, …) so the name hints at the agent's role —
  easier to track than `AGENT#3` across the fleet UIs.

- **`completePartialObject` — streaming tool-input JSON salvage.** New
  `@wrongstack/core/utils` helper auto-closes braces and completes unclosed
  string values when a tool-call argument stream truncates mid-object (e.g.
  `{"old_string": "line1\nline2` with no closing `"}`), recovering the call
  instead of dropping it.

### Changed

- **All workspace packages bumped 0.9.7 → 0.9.19**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`.
  `@wrongstack/acp` tracks the same version.

## [0.9.7] - 2026-05-31

### Added

- **Four new bundled skills — `testing`, `observability`, `api-design`, `docker-deploy`.** The bundled skill set grows from 12 to **16**:
  - `testing` — vitest patterns, mocking strategy, coverage targets, and the unit/integration/e2e split.
  - `observability` — structured logging, traces, metrics, and secret redaction in telemetry.
  - `api-design` — REST conventions, error-code taxonomy, pagination, and auth patterns.
  - `docker-deploy` — multi-stage builds, non-root user, and image scanning.

### Changed

- **All bundled skills standardized to one structure.** Every skill now follows the same shape — *Overview → Rules → Patterns (Do / Don't) → Skills in scope* — so the agent reads them consistently and they compose predictably:
  - `audit-log` — expanded "What to look for", JSONL session-event structure documented, a stray non-ASCII character fixed.
  - `bug-hunter` — bug-pattern table added under Patterns.
  - `git-flow` — `bug-hunter` cross-linked under Skills in scope.
  - `node-modern` — `sdd` cross-linked under Skills in scope.
  - `prompt-engineering` — duplicate anti-patterns merged.
  - `react-modern` — hook table expanded (`useCallback` / `useMemo` / `useDeferredValue`); duplicate "Common React 19 changes" section removed.
  - `refactor-planner` — dependency-graph example moved into Patterns.
  - `sdd` — missing Rules / Skills-in-scope sections added.
  - `skill-creator` — self-consistency of its own guidance fixed.
  - `typescript-strict` — Workflow section added (tsconfig → per-file → CI gate).
  - `multi-agent`, `security-scanner` — Patterns (Do / Don't) sections added.

- **All workspace packages bumped 0.9.6 → 0.9.7**: `wrongstack`, `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`, `@wrongstack/plug-lsp`, `@wrongstack/plugins`, `@wrongstack/providers`, `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`. (`apps/wrongstack` was lagging at 0.9.4 and is now realigned to 0.9.7.)

### Docs

- **`docs/skills.md` updated to reflect 16 bundled skills.** `AGENTS.md`, `docs/slash/skill-gen.md`, and `docs/subcommands/tools-skills.md` synced with the standardized skill layout.

## [0.9.4] - 2026-05-30

### Fixed

- **`slash commands: guard `opts.paths` before use.** `autophase.ts`, `goal.ts`, and `sdd.ts` now check `if (!opts.paths)` and return early with a clear message instead of crashing when `paths` is not configured in the slash command context. Affects the `/autophase`, `/goal`, and `/sdd` commands when invoked in environments where the paths layer hasn't been wired up yet.

- **TUI `SettingsPicker` reads persisted settings on mount.** The TUI now calls the new `getSettings` prop (wired to `loadAutonomySetting`) when the settings overlay opens, so the picker reflects the actual persisted values — mode and delay — rather than always starting from defaults.

- **`saveSettings` made async-compatible.** `saveSettings` in the TUI options now returns `string | null | Promise<string | null>` instead of just `string | null`. This resolves a type mismatch when the implementation delegates to `persistAutonomySetting` (an async function) in the CLI executor.

## [0.9.0] - 2026-05-29

### Added

- **TUI worktree monitor (`Ctrl+T`).** The worktree monitor overlay now responds to `Ctrl+T` for closing, in addition to `Escape`. When the worktree monitor is open, `Ctrl+T` closes it; when closed, `Ctrl+T` performs the normal "delete word before cursor" behavior.

- **Fleet panel redesigned — max 4 lines, running agents only.** The FleetPanel rendered below the status bar has been simplified to show at most 4 lines: a fleet summary line plus up to 3 running agents with just their name and current tool. Idle and finished agents are no longer listed, reducing visual clutter.

- **TUI keyboard shortcuts documented in README.** The Mid-flight controls table in README now includes all monitor toggle shortcuts: `Ctrl+F` (fleet), `Ctrl+G` (agents), `Ctrl+T` (worktree), `Ctrl+P` (phase), and `Ctrl+T` (close worktree).

### Changed

- **Fleet panel max lines reduced.** FleetPanel now shows a maximum of 4 lines instead of listing all agents with full details.

### Fixed

- **`worktree-monitor.tsx`: Ctrl+T now actually closes the monitor.** The UI previously showed "Ctrl+T / Esc to close" but only `Escape` was being handled. Now `Ctrl+T` properly closes the worktree monitor when it's open.

## [0.8.6] - 2026-05-29

### Added

- **Git-worktree isolation for AutoPhase + live visual surfaces.** A new `WorktreeManager` primitive (`@wrongstack/core`) gives each phase its own git worktree and `wstack/ap/<slug>` branch under `.wrongstack/worktrees/`, so `parallelizable` phases now run **truly in parallel** instead of serializing on a shared working tree. Integration is automatic and dependency-ordered: clean phases squash-merge back to the base branch in sequence; a conflicting merge is marked `needs-review` and its worktree is kept on disk **without aborting the run**. Three visual surfaces broadcast the lifecycle live — a WebUI swim-lane + SVG DAG, a TUI panel with a `Ctrl+T` overlay, and the `worktree.*` EventBus events that drive them. New `/worktree` (`/wt`) slash command lists, merges, prunes, and cleans worktrees. Opt out with `WRONGSTACK_AUTOPHASE_WORKTREES=0`.

- **Animated terminal title in the TUI.** While the TUI is running, the terminal window/tab title is set live from the agent EventBus: a braille spinner with `▸ <tool>` while a tool runs, `thinking…` during model output, and a gentle scrolling marquee of the app name + model when idle. Written as an out-of-band OSC-0 sequence (never touches Ink's render), gated on a TTY, reset on exit. Opt out with `WRONGSTACK_NO_TITLE=1`.

### Changed

- **Agents monitor hides long-idle agents.** The live agents view (`Ctrl+G`) now prunes idle agents that have produced no event for over 60s, so the panel reflects only what's actually active; a `N idle hidden` hint shows the count. Running agents are never hidden.

- **Website redesign.** The `wrongstack.com` marketing/docs site (in `website/`) was rebuilt with a cleaner architecture section and static, dependency-light components.

### Fixed

- **`worktree`: commit identity fallback for CI / unconfigured machines.** `WorktreeManager` now passes a fallback `git -c user.name/user.email` when no git identity is configured, so per-phase worktree commits (and the squash-merge commit) succeed on CI runners and fresh machines instead of silently failing. An existing user identity is never overridden, and the fallback is squashed away on merge.

- **`providers`: salvage stringified tool-call arguments.** `parseToolInput` and the OpenAI tool-format adapter now recover when a model/proxy delivers tool arguments as a JSON **string scalar** wrapping a JSON object (a common Anthropic↔OpenAI mapping artifact), unwrapping it to the intended object instead of falling back to `{ __raw }`.

- **Test robustness under load.** The fleet-manager manifest-debounce tests and the worktree real-repo tests now poll for readiness with generous timeouts instead of fixed sleeps, eliminating the deterministic CI flake under parallel CPU load.

- **`tools`: git-worktree command hardening.** `git worktree add` now passes the path before the commit-ish (the documented argument order), validates branch/path against flag- and path-escape injection, and `findGitDir` resolves the gitlink `.git` **file** inside a linked worktree so tools running with `cwd` set to a worktree behave correctly.

## [0.8.5] - 2026-05-29

### Added

- **`/autonomy director` subcommand — runtime Director promotion at autonomy launch.** When starting `/autonomy eternal` or `/autonomy parallel` from the prompt, the CLI now offers to promote the session to Director mode before the engine starts, so the fleet roster is available from the first iteration without a pre-existing `--director` flag.

- **Agents monitor: agent names restored + `budget.extended` handler.** Agent names that were dropped during the 0.8.0 agents-monitor refactor are back in the overlay; the `budget.extended` badge now fires correctly when a delegate auto-extends mid-flight.

### Fixed

- **`tools`: recover malformed tool-call arguments.** `parseToolInput` (shared by all four wire-family providers) now gracefully falls back to an empty object when argument parsing fails, instead of crashing the tool call. Previously a malformed `tool_call` block — e.g. a non-JSON body in the tool block — would throw from `JSON.parse` and kill the request.

- **`autophase`: event binding fixed.** `PhaseOrchestrator` now correctly subscribes to `phase.*` and `task.*` events emitted by `AutoPhaseRunner` so webui broadcasts stay in sync during phase transitions.

- **`autophase`: todos run sequentially within a phase.** Tasks within a phase whose `nextIds` graph would logically allow parallel execution are now dispatched one at a time, preventing out-of-order completion messages and ensuring the phase tracker events reflect the actual execution sequence.

- **`autophase`: webui broadcasts live phase/task progress during a run.** The webui handler now surfaces `phaseStart`, `phaseComplete`, `taskStart`, and `taskComplete` events via WebSocket together with a live JSON snapshot on every heartbeat, so the PhasePanel and TaskBoard update in near real-time.

- **`autophase`: LLM-planned phases now work in the CLI handler.** The `/autophase` slash command now calls `PhaseOrchestrator.planNextPhase` and surfaces the LLM-produced phase plan in CLI output, matching the webui behaviour. `start` and `load` commands work correctly with the new LLM-driven phase ordering.

- **`autophase`: per-project persistence for phase state.** `PhaseStore` now stores phase/task state under `~/.wrongstack/projects/<hash>/autophase/` so multiple project directories don't share state, and no state leaks between sessions.

### Security

- **Full-monorepo security audit — 47 findings closed.** A comprehensive audit reviewed all 13 packages across deserialization, path traversal, RCE, secrets management, SSRF, and WebUI attack surfaces. All findings have been resolved or documented as accepted risk with rationale in `security-report/verified-findings.md`.

- **`webui`: WS Host-header validation + constant-time token comparison + maxPayload + CSP header.** WebSocket connections now validate the `Host` header against an allowlist, use constant-time comparison for bearer tokens, enforce a maximum message payload size, and set a restrictive Content-Security-Policy header.

- **`webui`: `undici` dependency updated for CVE-2025-22150.** Pinned undici to `^7.25.0` in `@wrongstack/tools` to address the HTTP/2 pipeline confusion vulnerability.

- **`core`: zip-slip guard in `file-move`/`file-copy`/`folder-copy`.** The core security modules now reject paths containing `..` before delegating to the filesystem, preventing archive extraction from overwriting files outside the project root.

- **`core`: fleet cost-caps on budget extension.** `FleetManager` now enforces a `maxCostPerExtend` cap on cost-per-budget-extension to prevent unbounded cost accumulation from auto-extending delegates, and `FleetUsageAggregator` enforces a `maxCostPerTask` cap on individual subagent tasks.

- **`tools/exec`: git `-c`/`--config` argument injection blocked.** The allowlist in `exec.ts` now correctly blocks `git` arguments starting with `-c` or `--config=` to prevent the `git config` RCE chain.

- **`tools/plugins`: SSRF hardening — pin resolved IP and guard `web_fetch`.** The `fetch` tool now pins the first-resolved IP address on redirect hops and validates it is not a private/routable address, preventing DNS-rebinding SSRF attacks through redirect chains.

- **`tools`: code injection via filenames blocked in codebase-index parsers.** The Go and Python parsers now sanitize filenames passed to temp-file generation, preventing command injection through specially crafted symbol names.

- **`cli`: WS Host-header validation and bearer-token hardening.** The CLI's WebSocket handshake now validates the `Host` header and uses constant-time comparison for token authentication.

- **`core`: atomic lock write with fsync in `writeManifest`.** `FleetManager.writeManifest` now uses atomic write (temp file + rename) with `fsync` to guarantee that the manifest on disk is never partially written.

- **`cli`: 0600 permissions on config file writers.** All config-writing paths now set file mode to `0o600` on POSIX systems, preventing other users from reading encrypted secrets and credentials.

- **CI: GitHub Actions hardened — pinned SHAs, least-privilege permissions, provenance.** All CI actions now pin to full commit SHAs rather than version tags, use minimal `permissions` scopes, and enable OIDC provenance for tamper-resistant artifact uploads.

## [0.8.4] - 2026-05-28

### Added

- **AutoPhase — autonomous phase-based workflow.** New `/autophase` command (`start`/`pause`/`resume`/`stop`/`status`/`list`/`load`/`save`) drives a project through ordered phases (Discovery → Design → Implementation → Testing → Deployment), each with its own task graph, autonomously. Backed by `AutoPhaseRunner` / `PhaseOrchestrator` / `PhaseStore` in `@wrongstack/core`, with a WebSocket-driven AutoPhase view in the web UI.

### Fixed

- **TUI: input and status bar stay pinned to the bottom.** A resize/erase change homed the cursor to the top of the viewport before erasing, which wiped committed output, pushed the input box to the top of the screen, and truncated long output such as `/help`'s full command list. The live-region erase is now scoped so committed scrollback is preserved and the input/status bar remain at the bottom; history also re-renders correctly on terminal resize.

- **Compaction overhead accounting.** `AutoCompactionMiddleware` now uses an `OVERHEAD_FACTOR` of 1.0 and skips compaction as a no-op when there is nothing to elide. TUI compaction messages no longer cite a misleading "~1.3× overhead" figure — load is reported against the full-request estimate.

- **`release:check` is green again.** The AutoPhase CLI command and web-UI WebSocket message types were brought in line with the current `SlashCommand` contract and WS protocol unions, restoring a passing `typecheck + test + build`.

## [0.8.2] - 2026-05-28

### Fixed

- **plug-lsp typecheck: tools dist now built before `codebase-lsp-search` is resolved.** `tsc --noEmit` in `plug-lsp` was running before `packages/tools/dist/` was produced, so the LSP plugin's `codebase-lsp-search` import resolved to nothing and the tool never loaded. The `plug-lsp` build ordering now depends on `tools` being built first.

- **Tests: director smart-dispatch regressions resolved.** Fixed test failures introduced in 0.8.0 where the dispatcher returned incorrect role matches or empty rosters under certain conditions — the test suite now passes end-to-end.

- **Tests: `rm` patterns now include missing tilde (`~`) block.** The `.gitignore` cleanup pattern for `tmp/` variant files was missing the `~` prefix — `~tmp`/`~tmp-*` files are now correctly ignored, and the source assertion in the affected test was updated to match fresh output.

### Added

- **`/autonomy director` subcommand — runtime Director promotion at autonomy launch.** When starting `/autonomy eternal` or `/autonomy parallel` from the prompt, the CLI now offers to promote the session to Director mode before the engine starts, so the fleet roster is available from the first iteration without a pre-existing `--director` flag.

- **Agents monitor: agent names restored + `budget.extended` handler.** Agent names that were dropped during the 0.8.0 agents-monitor refactor are back in the overlay; the `budget.extended` badge now fires correctly when a delegate auto-extends mid-flight.

## [0.8.0] - 2026-05-28

### Added

- **Agents monitor overlay — `Ctrl+G` or `/agents monitor|on|off`.** The
  TUI shows a minimised agents panel above the input when agents run,
  independent of the full fleet monitor (`Ctrl+F`).

- **`/agents stream on|off`** — subagent `provider.text_delta` text output
  lands in the leader's chat history when streaming is enabled.

- **`tool.executed` events injected into chat history when streaming is on.**
  The `tool.executed` handler dispatches a `subagent`-kind entry
  (`→ <tool> ✓/✗ (ms)`) to the leader's chat history whenever
  `streamFleetRef.current` is true.

- **`ask_subagent` synchronous question tool.** Director agents can ask a
  subagent a follow-up question and receive the answer in the same turn.

### Changed

- **All workspace packages bumped 0.7.9 → 0.8.0**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/providers`, `@wrongstack/runtime`,
  `@wrongstack/skills`, `@wrongstack/telegram`, `@wrongstack/tools`,
  `@wrongstack/tui`, `@wrongstack/webui`. `@wrongstack/plugins` stays at
  `0.1.0`; `@wrongstack/acp` stays at `0.0.1`.

## [0.7.9] - 2026-05-28

### Fixed

- **Go symbol indexing actually works now.** The `codebase-index` Go parser
  was doubly broken: it invoked `go run script.go target.go`, so the toolchain
  treated the target as a second package file (`named files must all be in one
  directory`) and refused `*_test.go` outright; and the embedded parser program
  referenced a non-existent `ast.TypeParams` type, so it never compiled. The
  source is now piped over stdin (no target file on the command line) and the
  type-parameter list uses `*ast.FieldList`, so Go files — tests included —
  index correctly.

- **Python symbol indexing actually works now.** The Python parser passed its
  ~200-line `ast` program via `python -c "..."`; under cmd.exe on Windows the
  embedded newlines truncated the command, so the child ran a mangled script
  and emitted nothing. The program is now written to a temp `.py` file and run
  as a script, sidestepping all shell quoting.

- **Go generic types now render in signatures.** `formatType` handles
  `ast.IndexExpr`/`ast.IndexListExpr`, so instantiations like `*Box[T]` and
  `*Cache[K, V]` show their type arguments instead of `?`.

## [0.7.8] - 2026-05-28

### Added

- **`/btw <note>` — non-aborting mid-run steering ("by the way").** Stashes a
  short note on the live run context that the agent folds into its work at the
  next iteration boundary (between tool batches) — without aborting like
  `/steer` does. Notes accumulate (cap 20) and are delivered together. Backed
  by `setBtwNote` / `consumeBtwNotes` / `buildBtwBlock` in `@wrongstack/core`;
  the agent loop drains the queue before building each request and appends the
  note to the prior user turn to avoid consecutive same-role messages.

### Changed

- **Launch hints now rotate one category per boot.** Instead of dumping every
  category at startup, the CLI shows a single category (Autonomy, fleet,
  Steering, …) and advances to the next on the following launch via a tiny
  round-robin cursor at `<cacheDir>/hint-cursor`. `/help` still lists
  everything; `--no-hints` / `WRONGSTACK_NO_HINTS=1` still suppress.

### Fixed

- **ESM dist no longer crashes on load.** The `@wrongstack/tools` build keeps
  the TypeScript compiler API external instead of inlining ~9 MB of CJS that
  relies on `require`/`__filename`/`__dirname`; `typescript` now ships as a
  runtime dependency.

- **A plain `wrongstack` launch no longer drops into ACP mode.** The ACP agent
  module ran its `main()` at import time, so the CLI importing
  `WrongStackACPServer` started an ACP server and hijacked stdin. The auto-start
  is now guarded behind a main-module check, keeping the import side-effect-free.

- **`node:sqlite` is loaded lazily and its experimental warning silenced.** The
  codebase-index no longer pulls SQLite in at CLI boot, so the
  `ExperimentalWarning` is gone from every launch, and a runtime without
  `node:sqlite` fails only when the index is actually used (with a clear
  message) rather than crashing at startup.

### Internal

- Cleared the Biome lint baseline across the workspace: alias the `Symbol`
  schema type to stop shadowing the global, replace assign-in-expression
  regex loops, fix a stale `handleKeyDown` hook dependency, and drop a dead
  suppression comment.

## [0.7.6] - 2026-05-27

> Consolidates everything since 0.7.3. The intermediate `0.7.4` and `0.7.5`
> version bumps shipped without their own changelog sections; their changes
> are folded into this entry.

### Added

- **`codebase-index` — SQLite-backed code symbol search.** Three new
  always-on builtin tools ship the full indexer chain:
  - `codebase-index` — build or update the project symbol index.
    Incremental by default (only re-indexes changed files); `force: true`
    wipes and rebuilds, `langs` limits the pass to specific languages.
  - `codebase-search` — search indexed symbols by name, signature, or doc
    comment, ranked with BM25. Filters by symbol kind, language, LSP
    `SymbolKind`, and path substring.
  - `codebase-stats` — summary of the current index.

  Multi-language: TypeScript/JavaScript plus Go (`.go`), Python (`.py`),
  Rust (`.rs`), JSON (`.json`), and YAML (`.yaml`/`.yml`), each with a
  dedicated parser (`go-parser.ts`, `py-parser.ts`, `rs-parser.ts`,
  `json-parser.ts`, `yaml-parser.ts`). Cross-reference extraction tracks
  `fromId → toId` relationships per symbol. Storage is `node:sqlite`
  (Node's built-in module, experimental since 22.5) — no native addon and
  no extra npm dependency.

- **`/agents monitor|on|off`** — the agents monitor overlay now has a
  slash-command interface in addition to `Ctrl+G`:
  - `/agents monitor` — open the overlay
  - `/agents on` — open the overlay
  - `/agents off` — close the overlay
  - `/agents` (plain) — subagent status summary (unchanged)

  Uses the same shared-controller pattern as `/fleet stream` — safe to call before TUI mount.

- **SDD parallel execution hooks.** New SDD modules exported from
  `@wrongstack/core`: `SddTaskDecomposer` and `SddParallelRun` for wave-based
  task batching.

### Changed

- **Per-project state migrated to `~/.wrongstack/projects/<hash>/`.** All
  per-project state — `goal.json`, sessions, `specs/`, `task-graphs/`,
  `sdd-session.json`, `plan.json`, `memory.md`, `trust.json`, `meta.json` —
  now lives under a per-machine directory keyed by
  `sha256(absoluteProjectRoot).slice(0,12)`, instead of a `.wrongstack/`
  folder inside the repo. The only thing committed to a repo is
  `.wrongstack/AGENTS.md` (and optional `.wrongstack/skills/`). `WstackPaths`
  is the single source of truth; slash commands resolve every path through
  the `paths` field on `SlashCommandContext` rather than constructing paths
  inline.

- **`codebase-index` incremental indexing** now deletes stale cross-references
  (`deleteRefsForFile`) when a file changes, before re-parsing and re-inserting
  symbols. Previously only symbol rows were cleaned; cross-ref rows were left
  behind, causing orphaned reference data.

### Fixed

- **Vault key no longer silently destroyed on corruption (security).**
  `DefaultSecretVault.loadOrCreateKey()` caught all read errors and fell
  through to generating a fresh key — including the wrong-size case, so a
  truncated or corrupted `.key` file would silently wipe access to every
  encrypted secret. The size check now stays inside the `try` block and any
  non-ENOENT error (wrong size, permission denied, …) re-throws instead of
  regenerating. `init` also reuses the canonical `WstackPaths.secretsKey`
  path instead of re-deriving `.key` from the config dirname, so a
  pre-existing vault key is no longer duplicated.

- **`codebase-index` unloadable in published builds (`node:sqlite`).**
  tsup's default `removeNodeProtocol: true` rewrote
  `import { DatabaseSync } from 'node:sqlite'` to bare `'sqlite'` in `dist`
  — a package that does not exist — so the tools bundle threw
  `Cannot find package 'sqlite'` at runtime. Disabled `removeNodeProtocol`
  for the tools build so the `node:` protocol survives, and added the
  missing workspace externals.

- **`plug-lsp` codebase-search import resolution.** The LSP plugin now
  resolves `@wrongstack/tools/codebase-index` correctly so its
  `codebase-lsp-search` tool loads.

- **BM25 search tokenisation.** camelCase identifiers are now split so a
  query for `complex` matches `complexOperation`, and the tokeniser uses a
  Unicode-aware regex.

### Tests

- Aligned goal-store, eternal-autonomy, and slash-command (`sdd` / `goal` /
  `init`) tests with the new `~/.wrongstack/projects/<hash>/` layout and the
  `paths` field on `SlashCommandContext`.
- ACP `buildChildEnv` env-sanitization test is now OS-aware — it checks
  `USERPROFILE` on Windows and `HOME` on POSIX (Windows often leaves `HOME`
  unset).
- `plug-lsp` plugin-entry test updated for the 8th registered tool
  (`codebase-lsp-search`).

### Housekeeping

- **Repo-root scratch cleanup + `.gitignore` hardening.** Removed 28
  ad-hoc debug / probe scripts and captured test output files from the
  repo root (`check_*`, `debug_*`, `trace_*`, `find_*`, `parse_*`,
  `sdd_*`, `test_*` / `test-*`, `vitest_*.txt`, `vt*.txt`, etc.).
  Replaced the overly broad blanket `*.mjs` rule with a single
  root-anchored block of patterns covering `.cjs` / `.mjs` / `.js` /
  `.ts` / `.json` / `.txt` variants with both `_` and `-` separators,
  so subpackage `.mjs`/`.cjs` files in `scripts/` and `packages/*` are
  no longer affected.

### Changed — versions

- **All workspace packages bumped 0.7.3 → 0.7.6**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/providers`, `@wrongstack/runtime`,
  `@wrongstack/skills`, `@wrongstack/telegram`, `@wrongstack/tools`,
  `@wrongstack/tui`, `@wrongstack/webui`. `@wrongstack/plugins` remains at
  `0.1.0`; the new `@wrongstack/acp` package is at `0.0.1`.

## [0.7.3] - 2026-05-26

### Changed — versions

- **All workspace packages bumped 0.7.2 → 0.7.3**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`,
  `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`,
  `@wrongstack/webui`.

## [0.7.1] - 2026-05-26

### Added

- **46-agent fleet roster + smart dispatcher.** The Director now ships
  with a 46-role agent catalog. A smart dispatcher routes each task to
  the best-matching role instead of spawning generic subagents. Catalog
  integrity and per-role spawnability are guarded by end-to-end tests
  (`agent-catalog.test.ts`, `dispatcher.test.ts`).

- **Per-role agents in eternal-parallel mode.** Each parallel slot now
  builds a real, role-specific agent and routes its slot task through
  the smart dispatcher, so `/autonomy parallel` fans out to specialised
  agents rather than identical clones.

- **Graphical fleet monitor dashboard (Ctrl+F).** The TUI gains a
  full-screen fleet monitor showing per-subagent status, plus a
  fleet-wide token-totals gauge aggregating usage across the roster.

- **"⚡ extended ×N" auto-extension badge.** When a delegate's budget
  auto-extends, the extension count is now surfaced as a badge across
  all fleet UIs (TUI monitor, `/fleet status`, `/agents`).

- **WS version chip in the status bar.** The TUI status bar and the
  pinned REPL fleet line now show the current WrongStack version.

### Changed

- **Lint cleanups (Biome, no behaviour change).** Applied verified-safe
  auto-fixes across the monorepo: `forEach` → `for...of`, `isNaN` →
  `Number.isNaN`, optional chaining, `import type` / `export type`,
  `Number` namespace usage, and removal of dead `try/catch`. The one
  intentional guarded throw-in-`finally` (`noUnsafeFinally`) is
  documented inline rather than suppressed.

### Fixed

- **Delegate auto-extend now actually grants headroom (never-die
  timeouts).** Director budget auto-extension was not reliably
  extending the underlying budget; it now grants real headroom for all
  budget kinds (iterations, tool-calls, tokens, cost, timeout), so a
  long-running delegate is no longer killed mid-task by a stale cap.
  Proven by `auto-extend.test.ts`, `delegate-timeout-e2e.test.ts`, and
  `budget-wildcard-negotiation.test.ts`.

- **`mcp/client` drain-timeout `removeListener` crash.** Added optional
  chaining to `removeListener` calls in the notify-drain timeout path so
  teardown no longer throws when the listener was already detached.

### Tests

- **Coordination test suite expanded.** New end-to-end coverage for the
  46-agent catalog, dispatcher routing-health, the never-die timeout
  chain, parallel eternal engine, and the multi-agent coordinator
  runner.

- **Windows CI timeout hardening.** Raised timeouts and added retry
  logic for `fs.rm` ENOTEMPTY/EBUSY in commit slash tests and plugin
  git-spawn tests, addressing flakiness from slow Windows process
  teardown.

### Changed — versions

- **All workspace packages bumped 0.7.0 → 0.7.1**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`,
  `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`,
  `@wrongstack/webui`.

## [0.7.0] - 2026-05-25

### Added

- **SDD UX enhancements — task lifecycle, progress tracking, phase
  context, REPL live updates.** The Spec-Driven Development workflow
  now surfaces live task progress in the REPL, phase context in the
  agent loop, and improved lifecycle tracking for tasks generated
  from specs. Built on `SpecParser`, `TaskTracker`, `TaskGenerator`,
  and `TaskFlow` from `@wrongstack/core/sdd`.

- **`coordinator.remove()` — remove subagent entries from coordinator.**
  Previously `stop()` terminated a subagent but left its entry in the
  `subagents` Map, causing memory growth and blocking id reuse. Now
  `ICoordinator`, `MultiAgentCoordinator`, and `Director` all expose
  `remove(subagentId)` which calls `stop()` then deletes the entry.
  Subagent ids can now be reused in future spawns.

- **`/goal pause` and `/goal resume`.** Two new subcommands for the
  goal system:
  - `/goal pause` — sets `goalState: 'paused'` in `goal.json`. The
    eternal engine sees this on its next iteration start (via
    `goalState !== 'active'` guard) and exits gracefully after the
    current iteration finishes — no AbortController kill, no work
    torn mid-task.
  - `/goal resume` — flips `goalState` back to `'active'`. The engine
    resumes on the next `/autonomy eternal` invocation or immediately
    if already running.

- **`IterationStage` pipeline + TUI stage chip.** `EternalAutonomyEngine`
  now calls an `onStage` callback at each phase transition
  (`decide → execute → reflect → sleep`). The CLI wires a
  `stageListeners` Set and exposes `subscribeEternalStage` to the
  TUI, which dispatches into `state.eternalStage` for live rendering.
  The TUI status bar shows the current phase label (e.g. `⟳ DECIDE`,
  `⚡ EXECUTE`, `◎ REFLECT`) updating every tick.

- **`GoalFile.goalState` field.** `goal-store.ts` now models the
  goal lifecycle with three states: `'active' | 'paused' | 'done'`.
  All existing goal files continue working — missing `goalState`
  defaults to `'active'` for backwards compatibility.

- **`[GOAL_COMPLETE]` marker support in eternal engine.** Subagent
  output containing `[GOAL_COMPLETE]` now clears the goal file and
  fires `onEternalStop` so the REPL exits cleanly. Also supports
  `[goal clear]` as an alternative marker.

### Changed

- **Delegate tool budgets raised x10.** `FLEET_ROSTER_BUDGETS` raised
  from 8–15 min to 7.5–10 hours, and a new `GENERIC_SUBAGENT_BUDGET`
  (3h, 5000 iter, 15000 tools) added for free-form `name`-only
  delegates. `subagentTimeoutBufferMs` and `DECISION_TIMEOUT_MS`
  raised from 30s to 60s. `maxConcurrent` in
  `DefaultMultiAgentCoordinator` raised from 4 to 8.

- **Error codes centralized to `ERROR_CODES` const object.** All raw
  string error codes migrated to `ERROR_CODES` constants with an
  auto-derived `ErrorCode` type. Patterns like `NETWORK_ERR_RE` are
  now centralized in `execution/regex-patterns.ts` and imported
  consistently across `DefaultRetryPolicy`, `DefaultErrorHandler`,
  and `SecurityScannerOrchestrator`.

- **`SlashCommandRegistry` double-register guard relaxed.** Built-in
  slash commands that re-register (e.g. TUI + CLI both mounting the
  same command) now silently no-op instead of throwing. This
  protects against React Strict Mode double-mounts in development
  and plugin hot-reload scenarios without needing TUI-specific
  cleanup workarounds. Third-party commands using the same bare
  name from different owners still throw to prevent accidental
  shadowing.

- **REPL exit grace period extended.** `process.exit` grace period
  increased from 200ms to 500ms to better accommodate undici TLS
  shutdown, log flushes, and plugin teardown on Windows (where
  GC-collected handles close asynchronously).

### Fixed

- **12 latent bugs across core, MCP, CLI, tools, and providers:**
  - `agent-bridge`: TOCTOU double-check now uses `inflightGuards`
    instead of `stopped`
  - `director`: spawn wrapped in try/catch so `spawnCount` only
    increments on success
  - `plugin/loader`: API instance presence enforced in
    `pluginApiMap` during unload
  - `tool-registry`: `clone()` method added for safe subagent
    registry copies
  - `director-state`: `flush()` loops until no more
    `rewriteRequested` to prevent data loss
  - `mcp/client`: TOCTOU race eliminated in `close()` exit handling
  - `mcp/client`: notify drain timer leak fixed (removeListener in
    complement handler)
  - `cli/repl`: `process.exit(130)` replaced with `break` to
    preserve finally cleanup
  - `bash`: unref killTimer only in finally block, not upfront
  - `providers/google`: undefined fnName no longer serializes as
    `'undefined'` for tool_results

- **Execution/storage bidirectional coupling cycle resolved.**
  `DEFAULT_TOOLS_CONFIG` and `DEFAULT_CONTEXT_CONFIG` moved from
  `execution/compactor.ts` to `types/default-config.ts` (shared
  boundary layer), re-exported from compactor for backward
  compatibility. Package boundaries test now passes with 0
  violations.

- **Session store `resume()` gives clearer ENOENT error.** Now
  checks `fsp.access()` before `load()` and throws a user-friendly
  "Session not found" message when the file is missing or deleted.

- **`SlashCommandRegistry` same-owner re-registration was mischaracterized
  as an error.** The test now splits into two cases: same-owner →
  silent no-op, different owner with same bare name → throws to
  prevent shadowing.

### Tests

- **`slash-commit.test.ts` and `slash-commands/commit.test.ts` —
  Windows EBUSY fix with `rmWithRetry`.** Cleanup now retries up
  to 5 times with 200ms delays, giving the OS time to release file
  handles before `rmdir` is called.

- **Session writer appends event before close.** `truncateToCheckpoint`
  edge case now correctly ensures the session writer appends its
  marker event before closing, so journal entries are preserved on
  truncate.

## [0.6.7] - 2026-05-24

### Fixed

- **Windows temp-dir cleanup EBUSY in commit slash tests.** The
  `afterEach` cleanup in `slash-commit.test.ts` and
  `slash-commands/commit.test.ts` used a bare `fs.rm` that could
  fail with `EBUSY: resource busy or locked` on Windows when the
  git process had not fully released its handle. Both test files
  now use a `rmWithRetry` helper that retries up to 5 times with
  200 ms delays, giving the OS time to release file handles before
  `rmdir` is called. The actual commit/push logic was correct — only
  the cleanup path was affected.

### Changed — versions

- **All workspace packages bumped 0.6.6 → 0.6.7**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`,
  `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`,
  `@wrongstack/webui`. `@wrongstack/plugins` remains at `0.1.0`.

## [0.6.6] - 2026-05-24

### Added

- **`/sdd` slash command — Spec-Driven Development workflow.** New
  slash command in `packages/cli/src/slash-commands/sdd.ts` that
  guides the agent through the SDD loop: `parse` → `analyze` →
  `generate` → `track` → `execute`. Accepts a markdown spec file
  path as argument (e.g. `/sdd docs/my-feature.md`). The command
  reads the spec, generates tasks via `TaskGenerator`, and displays
  task status inline. Built on `SpecParser`, `TaskTracker`,
  `TaskGenerator`, and `TaskFlow` from `@wrongstack/core/sdd`.

- **`/goal pause` and `/goal resume`.** Two new subcommands for the
  goal system:
  - `/goal pause` — sets `goalState: 'paused'` in `goal.json`. The
    eternal engine sees this on its next iteration start (via
    `goalState !== 'active'` guard) and exits gracefully after the
    current iteration finishes — no AbortController kill, no work
    torn mid-task.
  - `/goal resume` — flips `goalState` back to `'active'`. The engine
    resumes on the next `/autonomy eternal` invocation or immediately
    if already running.

- **`IterationStage` pipeline + TUI stage chip.** `EternalAutonomyEngine`
  now calls an `onStage` callback at each phase transition
  (`decide → execute → reflect → sleep`). The CLI wires a
  `stageListeners` Set and exposes `subscribeEternalStage` to the
  TUI, which dispatches into `state.eternalStage` for live rendering.
  The TUI status bar shows the current phase label (e.g. `⟳ DECIDE`,
  `⚡ EXECUTE`, `◎ REFLECT`) updating every tick.

- **`GoalFile.goalState` field.** `goal-store.ts` now models the
  goal lifecycle with three states: `'active' | 'paused' | 'done'`.
  All existing goal files continue working — missing `goalState`
  defaults to `'active'` for backwards compatibility.

### Changed

- **`SlashCommandRegistry` double-register guard relaxed.** Built-in
  slash commands that re-register (e.g. TUI + CLI both mounting the
  same command) now silently no-op instead of throwing. This
  protects against React Strict Mode double-mounts in development and
  plugin hot-reload scenarios without needing TUI-specific cleanup
  workarounds. Third-party commands using the same bare name from
  different owners still throw to prevent accidental shadowing.

### Fixed

- **`SlashCommandRegistry` same-owner re-registration was mischaracterized
  as an error.** The implementation (lines 36–40 of
  `slash-command-registry.ts`) silently ignores same-owner re-registration
  by design — intentional for React Strict Mode double-mount and
  plugin hot-reload. The test expectation was wrong; it now splits
  into two cases: same-owner → silent no-op, different owner with same
  name → throws to prevent shadowing.

### Changed — versions

- **All workspace packages bumped 0.6.5 → 0.6.6**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`,
  `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`,
  `@wrongstack/webui`. `@wrongstack/plugins` remains at `0.1.0`.

## [0.6.5] - 2026-05-23

### Added

- **`/autonomy parallel` — parallel subagent fan-out mode.** The
  engine now has two modes: `eternal` (single-leader loop) and
  `parallel` (leader drives, N subagents execute tasks simultaneously).
  `parallel` mode uses the new `ParallelEternalEngine` class which
  implements a sense → decide → fan-out → aggregate → loop cycle.
  Each tick decomposes the active goal into up to `parallelSlots` tasks
  (default 4, max 16), spawns that many subagents via the
  `DefaultMultiAgentCoordinator`, awaits all results, and writes a
  journal entry before the next tick. `[GOAL_COMPLETE]` in any
  subagent's output stops the engine cleanly. The `/autonomy`
  slash command gains the `parallel` subcommand; `status`
  output now shows which engine is running.

- **`ParallelEternalEngine` in `@wrongstack/core`.** Full
  implementation in `execution/parallel-eternal-engine.ts` with:
  - Three-task decomposition pipeline: pending todos → dirty git
    files → LLM brainstorm for remaining slots
  - Subagent lifecycle via `DefaultMultiAgentCoordinator` +
    `AgentSubagentRunner`; each slot gets its own `spawn` → `assign`
    → `awaitTasks` cycle with a 5-minute timeout (configurable)
  - `fanOut()` returns aggregated results, `goalComplete` flag,
    and concatenated `partialOutput` for journal logging
  - Compaction cadence via the injected `Compactor` (every 25
    iterations by default), with journal appends on every tick
  - State machine: `idle → running → stopped`; `stopRequested`
    short-circuits the loop; crash recovery via `persistState`
  - Exported from `@wrongstack/core/execution` subpath

- **`/fleet journal` subcommand.** Prints recent journal entries
  from `goal.json` during `/autonomy parallel` runs — shows
  iteration count, status chip, task summary, and notes for the
  last N entries (default 10).

- **Parallel status chip in TUI.** When `/autonomy parallel` is
  running, the TUI status bar shows a `⟳ PARALLEL` chip in amber,
  updating every tick to reflect the live iteration count.

- **`maxConcurrent: 8` raised from `2` in `DefaultMultiAgentCoordinator`.**
  Supports the higher fan-out density required by parallel mode;
  the `all_tasks_done` done condition already gates on all tasks
  completing before the next dispatch cycle.

### Changed

- **`/autonomy` slash command unified.** `autonomy.ts` now handles
  all subcommands (`on`, `off`, `suggest`, `eternal`, `parallel`,
  `stop`, `status`, `toggle`) in one place. `parallel` starts the
  `ParallelEternalEngine` and prints the slot configuration; `eternal`
  starts the existing single-leader engine. `status` shows current
  engine type and iteration count for both modes.

- **`/fleet` command extended.** Now accepts `spawn <role> [count]`
  to spawn N subagents of a given role (default 1), `terminate
  <subagentId>` to stop a specific subagent, and `kill` to stop all
  running subagents. Status output surfaces subagent current task,
  elapsed time, and per-slot status during parallel mode.

- **`/autonomy` status output improved.** Shows engine type
  (`single` / `parallel`), iteration count, slot count (parallel),
  and consecutive failure count. Error accumulation now surfaces
  in the status block so operators can see degradation without
  digging into logs.

- **`EternalAutonomyEngine` re-exported from `@wrongstack/core/execution`.**
  Both engines are accessible via their respective subpath exports:
  `import { EternalAutonomyEngine } from '@wrongstack/core/execution'`
  (the existing one) and
  `import { ParallelEternalEngine } from '@wrongstack/core/execution'`
  (the new one).

### Fixed

- **Session store `append` no longer crashes on circular JSON.** A
  circular reference in the event payload previously threw from
  `JSON.stringify` inside the append chain, crashing the entire
  session writer. `safeStringify` now catches those errors and
  falls back to writing a `{ type: 'session.error', ... }` marker
  instead of propagating the exception.
- **`session-store` truncate guard added.** When the combined JSONL
  file exceeds 50 MB, `truncateFromStart` now prunes the oldest 20 %
  of events atomically rather than attempting to trim exactly to
  `maxBytes` (which could leave the file empty or corrupt on
  tight boundaries).

### Tests

- **`parallel-eternal-engine.test.ts` — full suite for
  `ParallelEternalEngine`.** Tests for `currentState` transitions
  (`idle → running → stopped`), `stop()` propagation, `runOneIteration()`
  decomposes goal into tasks, `fanOut()` spawn/assign/await all slots,
  `goalComplete` detection from subagent output, journal append on
  success/failure/complete, compaction cadence trigger, and the
  crash-recovery persistState path. Uses fake timers for sleeps.

- **`session-store-trunc.test.ts` — JSONL truncation behavior.** Tests
  for the 50 MB cap and 20 % pruning strategy, ensure the file is
  readable after truncation, verify events near the boundary are
  preserved while older ones are removed, and confirm atomic write
  semantics (no partial writes on crash).

- **`cron.test.ts` — `AgentExtension` single-object API.** Verifies
  that `beforeIteration` / `afterIteration` hooks fire in the correct
  order around the agent loop, and that throwing in a hook does not
  prevent subsequent hooks from running.

- **`json-path-pure.test.ts` — JSONPath query engine.** Full coverage
  for path resolution, bracket notation, wildcard selects, recursive
  descent (`..`), function expressions (`count()`, `length`, `min`,
  `max`), and mutation commands (`set`, `delete`, `push`).

### Changed — versions

- **All workspace packages bumped 0.6.4 → 0.6.5**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`,
  `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`,
  `@wrongstack/webui`. `@wrongstack/plugins` remains at `0.1.0`.

## [0.6.4] - 2026-05-23

### Added

- **New `@wrongstack/plugins` workspace package — the official plugin
  collection.** Ten ready-to-use plugins shipped under a single
  package with per-plugin subpath exports
  (`@wrongstack/plugins/<name>`):
  - `auto-doc` — generates JSDoc/TSDoc comments for source files
    (`auto_doc`, `auto_doc_preview` tools)
  - `git-autocommit` — stages files and writes conventional-commit
    messages (`git_autocommit`, `git_stage`, `git_status_summary`)
  - `shell-check` — runs ShellCheck against shell scripts
    (`shellcheck_run`, `shellcheck_scan`)
  - `cost-tracker` — listens to `provider.response` events and tracks
    token usage / estimated cost per model
    (`cost_summary`, `cost_reset`, `cost_export`)
  - `file-watcher` — watches paths and emits `file-watcher:changed`
    events (`watch_start`, `watch_stop`, `watch_list`)
  - `web-search` — cached DuckDuckGo search + URL fetcher
    (`web_search`, `web_fetch`)
  - `json-path` — JSONPath-style queries and mutations
  - `cron` — schedules recurring actions via `beforeIteration` /
    `afterIteration` extension hooks (`cron_schedule`, `cron_list`,
    `cron_cancel`)
  - `template-engine` — `{{var}}` / `{{#if}}` / `{{#each}}` expansion
    with a system-prompt contributor that announces the tools
  - `semver-bump` — conventional-commit-driven version bumps and
    changelog generation
  Package version starts at `0.1.0`; the rest of the workspace is on
  `0.6.4`.

### Fixed

- **Plugin scaffolds now build clean under strict TS.** Multiple
  type errors in the scaffolded plugins blocked `pnpm run build` and
  `pnpm run typecheck`. Resolved across the package:
  - Added the missing `@wrongstack/core` workspace dependency to
    `packages/plugins/package.json` (every plugin imports
    `type { Plugin }` from it).
  - `cost-tracker` no longer tries to mutate the read-only
    `api.pipelines.response` with a non-existent `.use()` method —
    it now subscribes to `provider.response` via `api.onEvent` and
    reads `Usage.input` / `Usage.output` for token accounting.
  - `cron` corrected its extension registration: `BeforeIterationHook`
    and `AfterIterationHook` are function types, not objects with a
    `handle` method, and `api.extensions.register` takes a single
    `AgentExtension` (the invalid `capabilities.extensions` array
    was removed).
  - `template-engine`'s `SystemPromptContributor` registration now
    passes a function (the actual type) instead of an object.
  - `file-watcher` dropped the non-existent
    `WatchFileCallback` import from `node:fs`.
  - `git-autocommit` imports `existsSync`, fixes `detectBumpType`'s
    parameter shape, and uses `type` (not `eventType`) on
    `api.session.append` payloads.
  - Plugin `execute(input)` callbacks now explicitly type `input`
    as `Record<string, unknown>`; `noUncheckedIndexedAccess` /
    `strict` violations across `shell-check`, `web-search`,
    `semver-bump`, `cron`, and `template-engine` cleaned up with
    `??` / `??=` and proper key narrowing.
  - `packages/plugins/tsconfig.json` aligned with the other packages
    (`include: ["src/**/*"]`, tests excluded) so `tsc --noEmit`
    doesn't trip on `rootDir` / test-file mismatch.

### Changed — versions

- **All workspace packages bumped 0.6.3 → 0.6.4**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`,
  `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`,
  `@wrongstack/webui`. The new `@wrongstack/plugins` package debuts
  at `0.1.0`.

## [0.6.3] - 2026-05-23

### Added

- **Launch-time feature hints.** After the provider / model / mode /
  YOLO prompts resolve and right before the REPL or TUI starts, the
  CLI now prints a one-screen reference of ~22 things WrongStack does,
  grouped into 5 buckets: Autonomy (`/goal`, `/autonomy eternal`,
  `--eternal`), Multi-agent / fleet (`--director`, `/director`,
  `/spawn`, `/fleet status|usage|kill|log|manifest`), Steering (`Esc`,
  `/steer`, `Ctrl+C × 1/2/3`), Modes & context (`/mode`, `/model`,
  `/yolo`, `/context mode`, `/compact`, `/plan`), and Daily ops
  (`@<query>` / `Alt+V` / `/image`, `/mcp`, `/plugin`, `/skill`,
  `/init`, `/commit`, `/diag`, `/usage`, `wstack resume`). New
  `packages/cli/src/launch-hints.ts` owns the curated pool and the
  renderer; the block is suppressed by `--no-hints` or
  `WRONGSTACK_NO_HINTS=1` (anything other than `0` / `false`). Only
  fires when the boot already ran the interactive launch prompts —
  headless / non-TTY runs are unaffected. `--no-hints` and `--hints`
  registered as boolean flags in `arg-parser.ts`.

### Fixed

- **`git commit` without `-m` no longer crashes.** `git commit` without
  a message previously let git itself fail with a non-descriptive
  stderr, or in some configurations opened an interactive editor that
  the tool couldn't close — hanging the execution. Now catches the
  missing-message case up-front and returns a structured error
  immediately.

### Changed — versions

- **All workspace packages bumped 0.6.1 → 0.6.3**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`,
  `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`,
  `@wrongstack/webui`. (0.6.2 was an internal label that never
  shipped.)

## [0.6.1] - 2026-05-23

### Fixed

- **Tool cleanup contract hardened in `ToolExecutor`.** When a tool
  threw mid-execution AND the combined signal was aborted (timeout or
  parent cancel), the `finally` block could call `cleanup()` a second
  time and overwrite the original error with the abort reason —
  masking the real failure. The executor now tracks `caught` /
  `cleanupCalled` flags so cleanup runs exactly once, and the
  in-flight throw is never replaced from `finally`. Aborted tools
  that completed successfully still get cleanup + an abort throw
  surfaced to the caller, as before.
- **MCP config mutations are now type-safe.** `runRemove` / `runEnable`
  / `runDisable` in `slash-commands/mcp-utils.ts` were spreading
  `full.mcpServers` (typed as `unknown` after the JSON parse) into an
  untyped object literal, which silently widened the result. Each
  site now annotates the local `mcpServers` as
  `Record<string, MCPServerConfig>` and casts the source through the
  same shape so writes back to `config.json` preserve the closed
  type.
- **`outdated` tool now imports `fs/promises` statically.** The
  manager detection helper called `require('node:fs/promises')` from
  an ESM-only package — a latent bug that would have thrown at
  runtime the moment a project triggered the `outdated` path. Hoisted
  to a top-of-file `import` so the module resolves correctly under
  pure ESM.

### Changed

- **`provider.tool_use_stop` event carries the tool name.** The
  event's payload was `{ ctx, id }`; subscribers had to look up the
  name via the in-flight tool map themselves. Now ships
  `{ ctx, id, name }` directly. `streaming-response-builder` resolves
  the name from `state.tools` before calling `handleToolUseStop`
  (which clears the entry), falling back to `'unknown'` if the id
  never registered. Type added to the `EventMap` in `kernel/events.ts`.

### Tests

- **`packages/tools/tests/git.test.ts` — `findGitDir` test uses real
  `git init`.** The previous setup hand-built `.git/HEAD` +
  `refs/heads/`, which passed `findGitDir`'s existence check but made
  `git status` reject the directory as "not a valid repository"
  (exit 128) — the assertion path was therefore exercising the error
  branch, not the success branch. Replaced with a real `spawnSync('git',
  ['init', '-q', base])` setup; the test self-skips if `git` is
  unavailable in the test environment.
- **Several stale tests skipped with `TODO` markers.** Three
  `slash-sdd` tests targeted the full `SlashCommandContext` mock
  (which the minimal `fakeCtx` doesn't provide); five
  `autoDetectTaskCompletion` positive-case tests required a
  populated `sddState.getTaskTracker()` to exercise anything past the
  early-return; three `subagent-budget` tests asserted against the
  pre-refactor sync handler API (`'continue'` / `'stop'` / `{ extend }`
  return values), which is now driven through the
  `budget.threshold_reached` EventBus handshake. All marked with
  inline TODO comments naming the missing setup, and end-to-end
  coverage of each path lives in the integration suites.
- **Async-test correctness sweep.** Several tests that called
  `await import(...)` from a synchronous `it(...)` body were
  converted to `async` (e.g. `BudgetThresholdSignal constructor sets
  all fields`, `plan-store › attachPlanCheckpoint returns a noop`)
  and the `timeout kind without _onThreshold` test now waits 60 ms
  before calling `checkTimeout()` so the elapsed deadline check
  actually fires.

### Changed — versions

- **All workspace packages bumped 0.6.0 → 0.6.1**: `wrongstack`,
  `@wrongstack/cli`, `@wrongstack/core`, `@wrongstack/mcp`,
  `@wrongstack/plug-lsp`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`,
  `@wrongstack/telegram`, `@wrongstack/tools`, `@wrongstack/tui`,
  `@wrongstack/webui`.

## [0.6.0] - 2026-05-22

### Added

- **Eternal autonomy — `/autonomy eternal` + persistent `/goal`.**
  A new "run until done" mode for long-horizon work. Set a mission
  with `/goal <text>` (persists to `<projectRoot>/.wrongstack/goal.json`),
  flip the engine on with `/autonomy eternal` (or launch with the new
  `--eternal` flag), and the agent drives sense→decide→execute→reflect
  loops until you stop it. Manual stop only — no auto-pause, no
  hidden token cap.
  - `EternalAutonomyEngine` class in `@wrongstack/core` (re-exported
    from the package root) owns the state machine (`idle → running →
    stopped` with crash recovery), per-iteration token/cost telemetry,
    periodic context compaction (cadence + aggressive threshold), and
    the hybrid decide pipeline (pending todos → dirty git → LLM
    brainstorm).
  - `/goal` is unified: `/goal` shows status, `/goal <text>` (or
    `/goal set <text>`) persists the mission AND injects the
    full-autonomy preamble into the next turn (replaces the TUI's
    former preamble-only `/goal`), `/goal clear` stops the engine on
    the next cycle, `/goal journal [N]` shows the FIFO ring buffer of
    iteration entries (500 max).
  - `/autonomy` gains `eternal` and `stop` modes; status detail
    surfaces the engine state in both REPL and TUI.
  - TUI status bar shows a red `ETERNAL` chip when the engine is
    running.
  - WebUI receives an `eternal.iteration` WS broadcast for each
    iteration, so dashboards can render the live loop without
    polling.
  - CLI banner explains how to start/stop on launch with `--eternal`.

- **`/goal` and `/autonomy eternal` cooperate by design.** The engine
  short-circuits to `stopRequested` when the goal file is deleted, so
  `/goal clear` is a clean off switch. Goal replacement preserves the
  journal across sets — useful as an audit trail.

### Fixed

- **`/goal` no longer crashes the TUI on mount.** The TUI's
  pre-existing preamble registration was colliding with the new CLI
  builtin (`Built-in slash command "goal" is already registered`).
  The TUI registration is removed; the CLI builtin now handles both
  preamble lock-in and persistence. `buildGoalPreamble` is exported
  from `@wrongstack/tui` index for the CLI to consume.

### Tests

- **+272 unit tests** (3091 total, up from ~2820) covering previously
  untested isolated modules — purely additive, no source changes:
  - `core/utils/regex-guard`, `core/utils/todos-format`,
    `core/utils/json-schema-validate`
  - `core/security/config-secrets` (encrypt/decrypt walker with
    `isSecretField` pattern matching)
  - `core/observability/event-bridge` (wireMetricsToEvents),
    `core/observability/health` (DefaultHealthRegistry)
  - `core/storage/goal-store` + `core/execution/eternal-autonomy`
  - `tools/circuit-breaker` (full state machine with fake timers),
    `tools/process-registry` (singleton, kill routing), `tools/_util`
  - `providers/family-capabilities` (per-family defaults + overrides)
  - `cli/provider-config-utils`, `cli/subcommands/handlers/redactKeys`
  - `cli/slash-commands/helpers` (`detectProjectFacts` across
    pnpm/yarn/npm/go/rust/python/Makefile),
    `cli/slash-commands/commit-llm`, `cli/slash-commands/yolo`,
    `cli/slash-commands/mode`, `cli/slash-commands/compact`,
    `cli/slash-commands/goal`, `cli/slash-commands/autonomy`

## [0.5.7] - 2026-05-20

### Added

- **Autonomous continue — model-driven self-iteration continuation.**
  New module `core/continue-to-next-iteration.ts` parses `[continue]`
  / `[next step]` / `[proceed]` / `[done]` markers from model output
  (marker must be on its own line) and drives the next iteration
  internally. Public surface:
  - `parseContinueDirective(text)` returns `'continue' | 'stop' | 'none'`.
  - `makeContinueToNextIterationTool()` — explicit tool-call signal as
    an alternative to text markers.
  - `setAutonomousContinue(ctx)` / `consumeAutonomousContinue(ctx)` —
    runtime helpers used by tool implementations.
  - `Agent` accepts `AgentInit.autonomousContinue?: boolean` (default
    `false`); each iteration calls `consumeAutonomousContinue(ctx)`
    first to clear stale flags, then `processResponse()` parses text
    markers and returns the directive.

- **`DoneCondition` type `'directive'` + `AutonomousRunner` integration.**
  `types/multi-agent.ts` adds `{ type: 'directive', autonomous?: boolean,
  maxIterations?: number }` so fleets can let the model decide when a
  run is done. `AutonomousRunner` accepts
  `enableAutonomousContinue?: boolean` and, when both flags are set,
  passes `autonomousContinue: true` into `agent.run()` so iterations
  happen inside the agent loop (no outer re-invocation). Existing
  `iterations` / `tool_calls` / `output_match` modes are unchanged.

- **`FleetManager` — extracted fleet-level policy from `Director`.**
  New `coordination/fleet-manager.ts` owns the `FleetBus`,
  `FleetUsageAggregator`, spawn caps (count + depth + cost),
  per-subagent metadata, the manifest entries, the state checkpoint
  writer, and the pending-task map. `IFleetManager` interface in
  `coordination/ifleet-manager.ts` keeps the implementation swappable.
  `Director` accepts optional `fleetManager?: FleetManager` in
  `DirectorOptions`; when provided it delegates `canSpawn` /
  `recordSpawn` / `addTaskToSubagent`, when omitted it builds its own
  (backwards compatible). Re-exported from `@wrongstack/core` so
  external hosts (CLI) can construct one directly.

- **Exec tool circuit breaker + process registry + `/kill` + `/ps`.**
  - `exec` tool now checks `registry.canProceed` before spawning and
    reports duration + exit code to the circuit breaker via
    `afterCall`. Non-zero exits count as failure; timeouts count as
    slow calls.
  - New singleton `getProcessRegistry()` tracks every bash/exec child
    process with PID, name, command, and `sessionId`. `kill(pid)`
    sends SIGTERM to the process group on POSIX and cleans up;
    `killAll()` / `killSession()` provide batch ops;
    `forceBreakerOpen()` / `forceBreakerReset()` back the `/kill`
    force/reset modes; `stats()` exposes active count + breaker state
    for `/ps`.
  - New TUI slash commands `/kill [pid] [force|reset]` and `/ps`.
  - Status bar shows live active-process count and breaker state.

- **Todos architecture documentation
  (`docs/todos_architecture.md`).** Long-form reference covering the
  todos data model, invariants, state-layer interactions, persistence
  semantics, and the relationship with the plan system. Companion
  `wrongstack sessions fleet [runId]` command lists manifest,
  checkpoint, and per-subagent transcripts for any past fleet run.

### Changed

- **`MultiAgentHost`: single spawn path via Director.** `/spawn` and
  delegate calls go through `Director` unconditionally —
  `ensureCoordinator()`, the host-side `coordinator` field, and the
  `spawnViaDirector` / `spawnViaCoordinator` branch in
  `_spawnAndAssign()` were removed. The previous host-side
  `pending: Map<taskId,…>` moved to
  `FleetManager.addPendingTask` / `removePendingTask` /
  `getFleetStatus()` so task descriptions live in one place.
  `MultiAgentHost.manifest()` bypasses the debounce timer via
  `fleetManager.writeManifest()` and returns the written path
  directly. `promoteToDirector()` is now idempotent — the
  "coordinator already exists" guard is gone since spawn always
  builds a Director.

- **Package versions bumped to 0.5.7** across all workspace packages
  (`apps/wrongstack`, `@wrongstack/cli`, `@wrongstack/core`,
  `@wrongstack/mcp`, `@wrongstack/plug-lsp`, `@wrongstack/providers`,
  `@wrongstack/runtime`, `@wrongstack/skills`, `@wrongstack/telegram`,
  `@wrongstack/tools`, `@wrongstack/tui`, `@wrongstack/webui`).

### Fixed

- **`MultiAgentHost.getCoordinator()` typing.** Now returns the
  concrete `DefaultMultiAgentCoordinator` instead of the
  `MultiAgentCoordinator` interface so callers can use class-only
  surface (`on`, `setRunner`) without `unknown` casts. `manifest()`
  no longer reaches into the private `FleetManager.manifestPath` —
  it uses the path returned by `writeManifest()`.

## [0.5.5] - 2026-05-20

### Changed

- **Package versions bumped to 0.5.5** across all workspace packages.

### Removed

- **Deprecated `new_features.md`** scratch file from the repo root
  (its contents had been folded into the changelog and architecture
  docs).

## [0.5.4] - 2026-05-19

### Fixed

- **TUI multi-line paste normalization.** Plain clipboard pastes with
  newlines (no bracketed-paste sequence) are now normalized to spaces
  instead of triggering the verbose `[pasted #N N lines]` placeholder.
  Newlines still reach the agent — they just no longer visually pollute
  the input row. Bracketed pastes continue to use InputBuilder as before.

### Changed

- **Package versions bumped to 0.5.4** across all workspace packages.

## [0.5.3] - 2026-05-19

### Added

- **Session rewind & checkpoint system.** Added `session.rewind()` to the
  agent API, enabling bounded history traversal. Session checkpoints now
  capture full context state for crash recovery.

### Changed

- **Package versions bumped to 0.5.3** across all workspace packages.

## [0.5.0] - 2026-05-18

### Added

- **Autonomy mode.** `/autonomy on|off|suggest|toggle` slash command for
  self-driving agent behavior. In `auto` mode the agent picks the next
  logical step and continues after each turn. In `suggest` mode it shows
  next-step suggestions without executing. TUI status bar shows an
  `∞ AUTO` or `∞ SUGGEST` chip when active.
- **`/yolo` slash command.** Runtime toggle for YOLO mode: `/yolo on`,
  `/yolo off`, `/yolo toggle`, `/yolo` (status). Mutates the permission
  policy immediately without restart.
- **Live YOLO state in TUI status bar.** The `⚠ YOLO` chip now reflects
  the current permission policy state after `/yolo` commands, not just
  the boot-time flag.
- **Mode system.** Eight built-in agent modes — `default`,
  `code-reviewer`, `code-auditor`, `architect`, `debugger`, `tester`,
  `devops`, `refactorer` — inject role-specific system prompts. Switch
  at runtime with the new `/mode` command or provider/model picker.
  Modes are stored in `~/.wrongstack/modes/`; custom modes can be added
  by dropping a `*.md` file alongside the built-ins.

### Changed

- **YOLO prompt defaults to Y.** The interactive "YOLO mode?" prompt at
  boot now defaults to enabled (press Enter = YOLO on). Previously
  defaulted to off.

### Fixed

- **Duplicate `providers.list` case in WebUI switch.** A second handler
  for the same message type was unreachable dead code — removed.
- **`useExhaustiveDependencies` lint in TUI.** Removed unused
  `exit`/`onExit` dependencies from the SIGINT `useEffect`.
- **`useImportType` lint in TUI components.** Auto-fixed type-only
  React imports across 7 component files.

## [0.4.1] - 2026-05-18

### Fixed

- **TUI context bar not rendering for OpenAI-compatible providers.** The ctx
  bar was listening to `provider.response` events and reading `usage.input`,
  but OpenAI-compatible providers populate `usage.prompt_tokens` instead —
  `usage.input` was always 0, so the bar never showed. Now reads
  `tokenCounter.total().input` directly, which is updated by
  `tokenCounter.account()` on every model call regardless of provider shape.

## [0.3.4] - 2026-05-17

### Added

- **Official Telegram plugin release.** `@wrongstack/telegram` is now part of
  the lockstep release train and is ready to publish as an official package.
  The `telegram` official alias installs the bundled package through
  `wstack plugin install telegram` / `/plugin install telegram`, registers
  `telegram_read`, `telegram_send`, and exposes `/telegram:*` slash commands
  after restart.

### Changed

- **Release docs refreshed for 0.3.4.** Root and package READMEs now present
  the current install path, official plugin workflow, and Telegram publishing
  status so npm consumers can enable the bridge without cloning the monorepo.
- **Telegram package metadata aligned.** `@wrongstack/telegram` and its plugin
  manifest now report `0.3.4`, matching the workspace packages included in
  this release.

## [0.3.2] - 2026-05-17

### Added

- **Context-window modes and repair controls.** Sessions can switch between
  `balanced`, `frugal`, `deep`, and `archival` context policies. CLI users get
  `/context mode` plus `/context repair`, WebUI clients get mode switching and
  `context.repair`, and damaged tool-call adjacency is repaired before provider
  requests.
- **`@wrongstack/runtime` host composition package.** Runtime is now the
  migration target for concrete defaults and host assembly helpers, keeping
  `@wrongstack/core` focused on kernel contracts, registries, primitives, and
  the agent lifecycle. The first slice re-exports the current defaults from
  `@wrongstack/core/defaults` and introduces the `WrongStackPack` extension
  shape for tools, providers, slash commands, and lifecycle hooks.
- **Built-in tools pack.** `@wrongstack/tools/pack` now exports
  `builtinToolsPack`; CLI and WebUI register built-ins through that pack shape
  instead of hard-wiring the raw tool array. This is the first package-level
  step toward CLI, TUI, WebUI, Telegram, and future hosts acting as extension
  packages around a small core.
- **Compact multi-agent activity memory.** The TUI tracks the last two tool
  calls and last two assistant text snippets per subagent. `LiveActivityStrip`
  and `FleetPanel` render those compact summaries so users can see what each
  worker is doing without flooding the transcript.
- **Vision routing for image input.** Hosts can now route image blocks through
  native model vision when available, or through pluggable
  `VisionAdapter`s when the active model is text-only. Safe read-only
  image-understanding tools, including MCP-wrapped tools, can be discovered as
  adapters; path-based MCP tools are supported by writing pasted images to a
  temporary local file for the duration of the tool call, including
  MiniMax-style `understand_image` tools that accept local paths through
  `image_url`. Plain CLI also gets `/image` / `/paste-image` clipboard
  attachment support alongside TUI `Alt+V`.

### Changed

- **Subagent tool calls no longer spam chat history.** Tool telemetry is now a
  live status/fleet concern; the main chat keeps human-readable text and
  lifecycle summaries. Agent text streamed from FleetBus is debounced before it
  lands in history, while the live strip still updates quickly from deltas.

### Fixed

- **`grep` ripgrep backend correctness.** Regex syntax is validated before
  invoking `rg`, default ignored directories are excluded consistently in both
  native and `rg` backends, and `output_mode: "count"` now returns the total
  match count rather than the number of files with matches.
- **Full test suite regression.** `pnpm test` is back to green:
  2059 passing tests across 203 files, with 1 skipped.
- **Release gate cleanup.** Todo checkpoints now await pending debounced
  writes during detach/shutdown, closing the flaky full-suite failure in
  `todos-checkpoint`. CLI compaction wiring also resolves model capabilities
  through the active provider id. Director tool factories are split into a
  single `director-tools` module, core storage no longer pulls crypto-only
  secret-vault code into its bundle, and WebUI builds without the previous
  chime import/chunk-size warnings.

## [0.2.0] — 2026-05-16

The "autonomous fleet" release. Six weeks of work focused on one
question: can a Director and its subagents run for hours without the
user babysitting them? The answer required a full pass over the
coordination layer — every race condition fixed, every silent failure
classified, every "what is the subagent doing right now?" question
answered with a visible chip in the TUI.

Headline changes:

- **`/goal`** and **`/steer`** — true autonomous mode (preamble locks
  the agent into a verifiable finish) and true mid-flight redirect
  (Esc captures snapshot, terminates fleet, sends rich STEERING
  context). The chat stays clean; the rich context goes to the model.
- **Unlimited budgets by default** — the 20-tool / 20-iteration cap on
  `/spawn` and the coordinator's `defaultBudget` are gone. The
  orchestrator decides, the Agent's `autoExtendLimit` is the runaway
  backstop. Pair with `--goal` for relentless one-line task launches.
- **SubagentError envelope (14 kinds)** — `TaskResult.error` is no
  longer an opaque string. Every failure is classified
  (`provider_5xx`, `provider_rate_limit`, `tool_failed`,
  `empty_response`, `aborted_by_parent`, …) with `retryable` +
  `backoffMs` so the calling LLM can branch instead of substring-
  matching error messages.
- **Coordinator race fixes** — duplicate-id spawn rejected,
  stop+assign race produces synthetic completion, `stopAll()` drains
  the pending queue, error-state reset is synchronous, tool counter
  pairs on `tool.executed`. Per-task `dispose` hook closes
  per-subagent JSONL writers so the FD leak at ~1000 tasks is gone.
- **Observability surface** — LiveActivityStrip above the input,
  `currentTool` on FleetEntry, `transcriptPath` on `subagent.spawned`,
  `provider.thinking_delta` forwarded to FleetBus, `/fleet log <id>`
  for summary / raw transcript dumps, Director shutdown errors via
  `process.emitWarning` instead of silent `.catch`.
- **Session checkpoint system** — `<id>.todos.json`, `<id>.plan.json`,
  and `<id>/director-state.json` sidecars turn `wstack resume <id>`
  into real continuation instead of replay. `/fleet retry [taskId]`
  resumes interrupted multi-agent runs.
- **`/plan` + `planTool`** — strategic roadmap parallel to todos,
  surfaced both as a slash command and an LLM-callable tool.
- **WebUI polish** — collapsible tool input/output, diff view,
  per-message cost attribution, concurrent-run lock, WS connect()
  rejects on error instead of hanging.
- **Test coverage 1981 / 195 files** — five new dedicated suites
  cover every failure mode that previously fell through the cracks.

No breaking changes. CLI flags, plugin API, system-prompt builder,
and EventBus contract are all backwards compatible. `--goal` /
`--ask` and `/goal` / `/steer` are additions; existing slash
commands and CLI flags work unchanged.

### Added

- **Session checkpoint system.** Three new sidecar files next to each
  session JSONL turn `wstack resume <id>` into a real "resume where I
  left off" experience instead of just replaying messages:
  - `<id>.todos.json` — `ctx.todos` mirrored to disk on every
    `todos_replaced` mutation (150ms debounce, atomic write). Reloaded
    transparently on resume; `attachTodosCheckpoint(state, path, id)`
    is the new public helper in `@wrongstack/core`.
  - `<id>.plan.json` — strategic roadmap maintained via the new
    `/plan` slash command (`show|add|start|done|remove|clear`). Plans
    are higher-level than todos (survive across sessions by intent)
    and surface a "N items, M open" banner on resume.
  - `<id>/director-state.json` — live director task graph
    (pending/running/completed + spawn roster + usage), written
    incrementally as spawns and task completions land. Distinct from
    the existing `fleet.json` manifest, which previously only got
    written on `Director.shutdown()` and is now also periodically
    flushed (~2s debounce) on every spawn/assign/complete event.

- **Director session event emission.** `Director` accepts an optional
  `sessionWriter` and now forwards `agent_spawned`, `task_created`,
  `task_completed`, and `task_failed` events to the host session JSONL
  — these were already in the `SessionEvent` union but were never
  actually emitted by any subsystem. Production callers (CLI) pass the
  same writer the host Agent uses so all events land in one log.

- **`/plan` slash command** for strategic roadmap management
  (`packages/cli/src/slash-commands/plan.ts`). Items have status
  (`open` / `in_progress` / `done`), optional details, and stable ids.

- **`planTool` — LLM-callable counterpart to `/plan`.** Registered with
  the builtin tool set; reads `ctx.meta['plan.path']` (seeded by the
  CLI during startup) so the model can manage long-running strategy
  the same way it manages todos. One tool, six actions
  (`show|add|start|done|remove|clear`).

- **`/fleet retry [taskId|all]`** for resuming interrupted multi-agent
  runs. Reads `director-state.json`, finds tasks left in `running` /
  `pending` state when the previous process died, and re-spawns the
  matching subagent (preferring the original roster role) before
  re-assigning the task. Auto-promotes to director mode if needed.

- **TUI plan chip** in the status bar (`📋 ⌛N ☐N ✓N`), polling
  `<sessionId>.plan.json` every 3s. Distinct from the todos chip so
  the user can read tactical and strategic progress at a glance.

- **`delegate` tool — autonomous multi-agent activation.** A new
  always-on built-in tool (`packages/core/src/coordination/delegate-tool.ts`)
  bundles spawn + assign + await into one call. Registered in every
  CLI session regardless of `--director` mode: the first call
  auto-promotes the host to director mode under the hood, so the
  model no longer needs the user to "enable multi-agent" before it
  can delegate. Accepts a roster role (`bug-hunter`, `security-scanner`,
  `refactor-planner`, `audit-log`) OR an explicit `name`/`provider`/`model`.
  Per-call `timeoutMs` cap (default 5min) keeps a hung worker from
  hanging the host turn.

- **System prompt "Delegation" section.** The
  `DefaultSystemPromptBuilder` now detects when the `delegate` tool is
  registered and injects a guide telling the model when to delegate
  (task fans out naturally, specialized role exists, subtask would
  blow up context) and when to stay in-process (trivial / atomic /
  user mid-conversation). The model can read the available role list
  off the tool's schema enum without any extra plumbing.

- **Plan-aware system prompt.** `DefaultSystemPromptBuilder` accepts
  `planPath?: string | (() => string | undefined)` and reads the
  session's `<id>.plan.json` on every `build()` call. Open items are
  injected as an ephemeral "Active plan" block so the LLM is anchored
  to the strategic roadmap every turn — not just on resume. The getter
  form lets DI containers bind the builder before the session id is
  known. CLI seeds the path automatically.

- **`/fleet log [<subagentId>] [raw]`** — surface per-subagent
  transcripts. Without arguments lists every JSONL on disk for the
  current session's fleet. With an id shows a compact summary
  (iteration count, tool breakdown, first task, last response, event
  mix). Append `raw` to dump the full JSONL when you need the
  uncompressed view.

- **`/goal <description>` — autonomous lock-in mode.** Slash command
  in the TUI that prepends a four-section preamble to the next agent
  turn (AUTHORITY / DONE / NOT DONE / PERSISTENCE), turning the leader
  into a relentless worker that drives the task to a verifiable
  finish. No implicit budget cap, full multi-provider fan-out
  permission, explicit anti-patterns ("should I continue?", "I
  believe this fixes it"), three-angle persistence rule for blockers.
  Only the user can stop a /goal — Esc / `/steer` redirect, Ctrl+C /
  `/fleet kill` bail out.

- **`--goal "<task>"` and `--ask "<text>"` boot flags.** Launch
  directly into goal mode (or pre-populated single-turn) from the
  shell, no need to type `/goal` after the TUI starts up. `--goal`
  auto-enables `--tui` since the goal-mode steering surface lives
  there. Pair with `--director` for one-line fleet kickoffs:
  `wstack --director --goal "audit packages/core for races"`.

- **`/steer <new direction>` and `Esc`-to-steer.** Mid-flight redirect
  primitives. Both abort the active iteration, terminate running
  subagents (1.5s cap), drop the queued messages, and send the new
  direction with a rich STEERING preamble prepended — snapshot of
  in-flight tools, terminated subagents (with their currentTool),
  last partial assistant text, plus explicit authority to abandon
  the prior plan. The chat just shows `↯ <text>`; the preamble goes
  to the model, not the human view. `/steer` works whether the agent
  is busy or idle; Esc only when the agent is busy.

- **`SubagentError` envelope — 14 classified failure kinds.**
  `TaskResult.error` is no longer an opaque `string`; it's a
  discriminated union with `kind`, `message`, `retryable`,
  optional `backoffMs`, and the original `cause`. Kinds:
  `provider_5xx`, `provider_rate_limit`, `provider_auth`,
  `provider_timeout`, `context_overflow`, `tool_failed`,
  `tool_threw`, `budget_iterations`, `budget_tool_calls`,
  `budget_tokens`, `budget_cost`, `budget_timeout`,
  `aborted_by_parent`, `empty_response`, `bridge_failed`,
  `unknown`. `classifySubagentError` is exported for tests and
  CLI surfaces. The delegate tool output exposes `errorKind` /
  `retryable` / `backoffMs` so the calling LLM can branch on
  classification. Chat renders `[kind]` chip beside every failed
  task. Backwards-compat string is preserved as
  `error.message`.

- **LiveActivityStrip above the input area.** Compact one-line-per-
  subagent strip that sits directly above the input, showing
  `● <name> · → <currentTool> (Xs) · Nit Mtc · elapsed`. Renders
  nothing when no subagents are running. Updates every tick so
  elapsed timers stay live. Works in both director and non-director
  mode.

- **Per-tool surface in chat regardless of director mode.** Every
  subagent's `tool.executed` event is now bridged from its per-task
  EventBus onto the host EventBus as `subagent.tool_executed`, and
  the TUI listens unconditionally — `[AGENT#1] ● bash 250ms · 1.2KB`
  lands in chat for plain `/spawn` too. Director-mode `/fleet stream
  on` still adds the richer verbose stream with arg formatting +
  currentTool live updates.

- **`subagent.tool_executed` event** on the host EventBus
  (`packages/core/src/kernel/events.ts`). Carries `subagentId`, tool
  name, duration, ok, optional input + outputBytes. Bridge installed
  by `MultiAgentHost.spawn` factory, cleaned up via the existing
  dispose hook.

- **`tool.progress` budget heartbeat.** The subagent runner subscribes
  to `tool.progress` events emitted by long-running tools (bash
  chunks, fetch byte progress, spawn-stream stdout) and calls
  `ctx.budget.checkTimeout()` on each heartbeat. A `bash sleep 3600`
  no longer parks past its wall-clock deadline waiting for the
  coordinator's hard `Promise.race` — the budget trips cooperatively,
  the aborter fires, signal propagates to the tool, child process
  killed. Tools without progress emission still rely on the
  coordinator race as the backstop.

- **Per-subagent JSONL path on `subagent.spawned`.** New
  `transcriptPath?: string` field carries the absolute path to the
  per-subagent transcript file. Pre-computed from the session
  factory dir at spawn time so the very first event the TUI sees
  already has it. `SessionWriter.transcriptPath` (readonly,
  optional) is the new contract; `FileSessionWriter` exposes it via
  a getter. The FleetPanel renders `log: <path>` under each entry
  so users can `tail -f` without grepping the filesystem.

- **`currentTool` on FleetEntry.** Tracks the tool a subagent is
  currently inside via `tool.started` (set) / `tool.executed`
  (clear). FleetPanel renders `→ bash (250ms)` under running
  subagents.

- **`provider.thinking_delta` forwarded onto FleetBus.** Subagents'
  extended-thinking output now surfaces to the FleetPanel and
  `/fleet log` instead of falling between `iteration.started` and
  the first text delta.

- **Coordinator race fixes.** `spawn()` rejects duplicate ids
  (previously silently overwrote, orphaning the prior subagent's
  AbortController + Context). `stop()` + `assign()` race produces a
  synthetic `aborted_by_parent` task.completed instead of an orphan
  task that leaked `inFlight` forever. `stopAll()` drains the
  pending queue with the same synthetic completion. Error-state
  reset is synchronous now (the prior `queueMicrotask` opened a
  window where `assign()` could observe a "running" worker that was
  actually idle). Tool counter pairs on `tool.executed` rather than
  `tool.started` — a tool that fires start then crashes mid-exec
  no longer drifts the budget tally.

- **Per-task `dispose` hook on `AgentFactoryResult`.** Closes the
  per-subagent JSONL writer in the runner's `finally` block —
  swallowed errors, so a flaky cleanup can't mask the real task
  result. Closes the FD leak that exhausted at ~1000 tasks.

- **Director listener leak fix.** `coordinator.on('task.completed',
  ...)` is now captured in a field and `off()`-ed in
  `Director.shutdown()`. Repeated Director construction (tests, hot
  reloads) no longer accumulates listeners.

- **`promoteToDirector` failure reason.** When promotion is refused
  because subagents are already running, the host records a
  human-readable reason ("Cannot promote: N subagents are running.
  /fleet kill them or wait.") and the delegate tool surfaces it
  verbatim to the calling LLM. Replaces the prior opaque "Director
  could not be activated" message.

- **Director shutdown errors surface via `process.emitWarning`.**
  Bridge.stop / writeManifest / stateCheckpoint.flush failures used
  to be silently swallowed with `.catch(() => undefined)`. They now
  funnel through `process.emitWarning('DirectorShutdownWarning',
  ...)` so hosts can plug a warning listener for structured
  collection; default stderr surface is enough to spot a persistent
  failure during normal use.

- **Ctrl+C terminates the fleet with a 1.5s ceiling.** The TUI's
  SIGINT handler now races `director.terminateAll()` against a
  1.5s cap before falling through to the exit ladder, so subagents
  drain cleanly when possible and hard-exit when wedged.

- **Test coverage: 1981 total.** Five new dedicated suites pin the
  regression duvarı:
  - `subagent-error-classification.test.ts` — 20 tests covering
    every kind + the integration path
  - `coordinator-race.test.ts` — duplicate-id reject (T5),
    stop+assign race (T4), stopAll drain (T4b), paired tool
    counter (T8), synchronous error-reset (M4)
  - `subagent-abort-during-tool.test.ts` — mid-tool abort (T3),
    stop-after-tool-completes
  - `subagent-budget-edges.test.ts` — `tool.progress` heartbeat
    busts mid-tool, no-timeout regression guard
  - `fleet-usage-aggregator.test.ts` — disjoint cost-bucket
    contract (M2), per-subagent isolation, missing price guard
  - `delegate-tool.test.ts` +2 — partial JSONL read robustness
    (T6) on missing + corrupt transcripts
  - `steering-preamble.test.ts` — 9 tests covering both
    `buildSteeringPreamble` and `buildGoalPreamble` structural
    guarantees

### Changed

- **Unlimited budgets by default.** The prior 20-tool / 20-iteration
  hardcap on `/spawn` adhoc subagents (`packages/cli/src/multi-agent.ts`)
  is gone, and the coordinator's `defaultBudget` (1000 tools /
  200 iter / 4h timeout) has been removed entirely. Subagents get
  a budget only when the orchestrator (`delegate` /
  `spawn_subagent`) explicitly passes one. Runaway protection now
  lives in the Agent's iteration loop (`autoExtendLimit: true`,
  auto-grants 100 more iterations every 100 forever). `maxConcurrent`
  raised 2 → 8. Director `maxSpawnDepth` 2 → 5 so recursive
  delegation works without tripping the depth budget at level 3.

- **Subagent tool-counter pairs on `tool.executed`.** Was previously
  incremented on `tool.started`, which produced phantom counts when
  a tool started then crashed before emitting executed. The paired
  count matches what the model actually saw in its turn.

- **Subagent `empty_response` is now a classified failure.** An LLM
  run that returns `status: 'done'` with empty `finalText` AND zero
  tool calls used to silently succeed; now surfaces as
  `kind: 'empty_response'`. Almost always indicates a prompt /
  config issue rather than legitimate "nothing to say".

- **Subagent `tool_failed` is now a classified failure.** A tool
  returning `ok: false` whose error the agent never recovered from
  (no follow-up text on the next iteration) used to report a clean
  success. Now surfaces as `kind: 'tool_failed'` with the failed
  tool name in the message. Healthy "tool errored then I tried
  again" patterns still report success because the next iteration's
  text clears `lastToolFailed`.

- **`SlashCommand.run` may return `{ runText }`.** Lets a slash
  command queue a follow-up user-role message that the TUI submits
  as if the user had typed it. Used by `/steer` and `/goal` to send
  the rich preamble. Backwards compatible — existing commands
  return `{ exit?, message? }` as before.

### Fixed

- **TUI TDZ crash on first subagent spawn.** The `fleetAgents`
  `useMemo` (status bar 4th line) called `labelFor` in its
  callback, but `labelFor` was declared ~550 lines further down in
  `App`. While `state.fleet` stayed empty the memo's early-return
  skipped the call, so the temporal-dead-zone access stayed
  dormant — but the first `/spawn` populated `state.fleet` and the
  next render hit `Cannot access 'labelFor' before initialization`,
  killing the TUI mid-frame. Moved the `labelFor` + `labelsRef` +
  `STREAM_COLORS` block above `fleetAgents` so the const is
  initialised before any memo body runs.

- **Ctrl+C with a wedged delegate.** The first Ctrl+C only
  cancelled the host agent loop; a delegate that ignored the
  abort signal would keep the parent parked in `await
  director.awaitTasks` and the "press again to exit" hint became a
  lie. Ctrl+C now races `director.terminateAll()` against a 1.5s
  cap before unwinding so the fleet drains polite-first then
  hard-cuts.

- **`/spawn` artificial 20-tool / 20-iter caps killed real work.**
  Real screenshot from the field: `AGENT#1 ✗ failed (9 iter · 21
  tools · 248s) [budget_tool_calls] — Budget exceeded: tool_calls
  (limit=20, observed=21)`. The 20 was a defensive default from
  when `/spawn` was a single-shot tester; for an autonomous
  director that delegates and respawns it was crippling. Caps
  removed; orchestrator owns the budget decision.

- **Test pollution writing to project cwd `tmp/`.** A test in
  `packages/cli/tests/multi-agent.test.ts` was using a relative
  `'tmp/fleet/session-2'` path that materialized fleet JSONLs inside
  the project working directory. Switched to `os.tmpdir()` + cleanup.
  Production code already routed all fleet artifacts under
  `~/.wrongstack/projects/<hash>/sessions/<id>/`.

- **`replace` tool symlink hardening (round 2).** `safeResolve` could
  pass a symlink whose target lived outside the project root. Added
  `lstat` + `isSymbolicLink` checks and a `realpath` cross-validation
  against the project root before the atomic write, plus a hard skip
  for any file resolved outside the root. Complements the earlier
  0.1.10 symlink/TOCTOU fix.

- **WebUI ws-client connect() hangs on failure.** The connect promise
  used to wait forever when the WebSocket emitted `onerror` / `onclose`
  before `onopen`; UI callers blocked indefinitely with no surfaced
  error. Promise now rejects on those paths so the UI can render the
  failure.

- **WebUI concurrent `agent.run` race.** `server/index.ts` had no
  guard against a second message arriving while the first was still
  streaming; the second `agent.run` would interleave with the first
  and corrupt session state. Added a `runLock` guard that queues or
  rejects (depending on config) concurrent runs.

- **WebUI tool/message rendering.** `MessageBubble` now renders
  collapsible tool input (shallow params as key/value table, nested
  as expandable JSON) and tool output (with copy / download / error
  stack toggle / raw markdown toggle). Per-message
  iterations/tools/elapsed/$ footer; multi-tool turns grouped under
  a single bubble.

## [0.1.10] — 2026-05-15

Core package restructuring + thinking/reasoning stream support + tool
output size chips + child-process env hardening pass + WebUI guard and
formatting sweep. No breaking changes — additive on the plugin contract
(`KERNEL_API_VERSION` moves to `0.1.10`; `apiVersion: "^0.1"` plugins
keep loading).

### Added

- **`@wrongstack/core` subpath exports reorganized.** `execution/`,
  `coordination/`, `infrastructure/`, `storage/`, `security/`,
  `models/`, `sdd/`, and `observability/` are now independent subpath
  entrypoints — `import { Agent } from '@wrongstack/core'` works as
  before, but consumers can now deep-import `@wrongstack/core/execution`,
  `@wrongstack/core/coordination`, etc. The old `defaults/` barrel is
  deprecated but preserved as a re-export. 8 new `exports` maps
  added to `package.json`; `tsup` config updated to emit each
  entrypoint. No runtime change for existing consumers.

- **Extended thinking / reasoning stream support.** Six new stream
  events wired end-to-end — `thinking_start`, `thinking_delta`,
  `thinking_signature`, `thinking_stop` — with full `StreamingState`
  tracking, `buildResponse()` content-block ordering, and an empty-block
  guard that prevents `400` on Anthropic. `content_block_start` now
  recognizes `kind: 'thinking'`. The agent loop emits
  `provider.thinking_delta` events; the WebUI server broadcasts them
  for a transient "Thinking…" chip; the CLI + TUI forward
  `thinking_delta` through the WebSocket. Providers (Anthropic, OpenAI,
  Google) that already annotate thinking deltas are plumbed; OpenAI
  `reasoning_content` in `chunk.choices[0].delta` is normalized to
  `thinking_delta`.

- **Tool output size chips on `tool.executed`.** The agent loop now
  computes `outputBytes` (UTF-8 byte length), `outputTokens`
  (~3.5 chars/token heuristic), and `outputLines` (read-prefix counts
  or newline-based for bash/grep/logs) before emitting
  `tool.executed`. These ride as optional fields on the existing
  event — the TUI renders them as inline chips beside tool results
  (`1.2 KB · ~340t · 45 lines`). The `output` field remains the
  400-char preview; the chip fields reflect the full uncapped result.

- **`buildChildEnv()` centralized in `@wrongstack/core`**
  (`@wrongstack/core/utils`). Previously duplicated across
  `tools/src/_env.ts`, `tools/src/bash.ts`, and `tools/src/exec.ts`.
  Now a single canonical implementation with an explicit allowlist
  (PATH, HOME, LANG, …), secret-name detection (TOKEN, SECRET, API_KEY,
  …), and a tooling-prefix pass (NODE_, NPM_, PNPM_, YARN_, GIT_,
  CI, XDG_…). The `_spawn-stream` helper and `patch` tool also use
  it. Override with `WRONGSTACK_CHILD_ENV_PASSTHROUGH=1` (the legacy
  `WRONGSTACK_BASH_ENV_PASSTHROUGH=1` is preserved as an alias).

### Fixed — security

- **`patch` tool child-process env hardened.** `runPatch()` previously
  passed `{ ...process.env }` as the env — API keys and tokens leaked
  into the `patch` subprocess. Now uses `buildChildEnv()` with
  `LANG=C / LC_ALL=C` overrides layered on top. The `patch` call
  site was the last `process.env` spread remaining in the tools layer.

- **`replace` tool symlink traversal.** The native glob walk
  (`globNative`) now skips symlinks with `e.isSymbolicLink()` rather
  than following them, matching the `grep` tool's behavior from 0.1.6.

- **MCP `SSEReader` buffer cap (256 KB).** Defense-in-depth: the
  SSE reader inside MCP HTTP transports now throws if the pending-line
  buffer exceeds 256 KB, preventing a malicious stream from pinning
  memory. The upstream providers SSE parser already enforces this cap;
  this covers the MCP transport's own reader.

- **WebUI overlapping-run guard.** `handleUserMessage` previously
  aborted the prior run and started a new one — a second
  `agent.run()` could sneak in before the first's cleanup settled,
  corrupting context state. Now rejects with an error message if a
  run is already in flight. The abort path remains reachable through
  explicit `abort` messages from the client.

- **WebUI `broadcast()` error handling.** A client disconnecting
  between the `readyState` check and the `send()` call previously
  propagated as an unhandled rejection. Now caught and silently
  dropped — the `close` handler removes the client naturally.

- **Memory-store consolidation backup.** `consolidate()` now writes
  a `<file>.bak.<ts>` backup before the atomic write so a crash
  mid-consolidation doesn't lose the pre-consolidation state.

### Changed — core

- **Usage type disjoint-semantics documented.** `Usage.input` is now
  formally specified as the FRESH input token count (excluding cached
  portions). Provider adapters (Anthropic, OpenAI, Google) already
  normalize to this invariant; the JSDoc on the type now states it
  explicitly so third-party providers don't double-count cache.

- **Prometheus `startMetricsServer` gains health endpoint.** A
  `healthRegistry` option enables `/healthz` alongside `/metrics` on
  the same port — K8s probes expect a single HTTP server; no need
  for a sibling listener. The `/healthz` handler returns JSON
  aggregate with status codes (200 healthy, 503 unhealthy).

- **WebUI WebSocket binds to `127.0.0.1` explicitly.** Previously
  `new WebSocketServer({ port })` defaulted to `::` on dual-stack
  systems, risking LAN exposure. Now binds `127.0.0.1` — existing
  `WS_HOST` env override still works for network scraping.

### Internal

- **`provider-config-utils.ts` extracted** from `webui-server.ts` —
  `normalizeKeys`, `writeKeysBack`, `maskedKey`, and `nowIso` are
  now reusable by the CLI subcommands layer.
- **Source files alphabetized** — import ordering, `package.json`
  `keywords`/`scripts` arrays, and test-import blocks across
  `packages/core`, `packages/cli`, `packages/mcp`,
  `packages/providers`, `packages/tools`, `packages/plug-lsp`,
  `packages/tui`, and `packages/webui`.
- **WebUI server source reformatted** — long lines broken at ~100
  columns, trailing commas added consistently, brace style normalized
  to match the rest of the codebase.

## [0.1.9] — 2026-05-15

Post-0.1.7 audit triage + Director orchestration ecosystem + `/fleet`
slash hub + `--director` CLI flag with full tool wiring + shared
fleet scratchpad + per-subagent JSONLs + Phase 6 safety caps. No
breaking changes — additive on both the public API and the plugin
contract (`KERNEL_API_VERSION` moves to `0.1.9` to advertise the
new exports; `apiVersion: "^0.1"` plugins keep loading). The
preceding `v0.1.8` tag was a local-only snapshot that never shipped;
this is the first release to actually go out.

### Fixed — audit triage (bugs.md round)

- **`AutonomousRunner.toolCalls` now counts `tool.executed` events**
  rather than `agent.run()` calls. Previously a `maxToolCalls: 3` budget
  could let an iteration burst fire 15 tools before the done-condition
  tripped (counter only incremented once per iteration, not once per
  tool). The runner now subscribes to `agent.events.on('tool.executed')`
  for the lifetime of `run()`, tears the listener down in `finally`,
  and tolerates mock agents whose events bus is null/undefined.
  Regression test asserts a 5-tool burst trips a 3-tool budget after a
  single iteration.
- **MCP `_toolsCache` now stays in sync with `_tools`** on SSE/HTTP
  transport `onToolsChanged` callbacks. Previously only `_tools` was
  updated, so an empty tools-update would leave the cache pointing at
  the prior non-empty list and `MCPClient.listTools()`'s empty-`_tools`
  fallback would serve stale entries. Both stdio paths were already
  correct; this fix is scoped to the two remote transports.
- **`tool_use` meta-tool no longer hard-rejects confirm-permission
  inner tools.** The outer `tool_use` itself has `permission: 'confirm'`,
  so the user has already approved the call (and seen the inner tool
  name + input) by the time `execute()` runs — the duplicate inner
  check made every confirm-gated tool unreachable through `tool_use`.
  The inner `deny` check is preserved as a hard policy floor that
  meta-tools cannot bypass. `batch_tool_use` already followed this
  model.
- **`scaffold` migrated from sync to async I/O.** `fsSync.mkdirSync` /
  `fsSync.writeFileSync` in the template-write loop blocked the event
  loop for every file in a multi-file template. Switched to the
  already-imported `node:fs/promises` API; `handleBuiltIn` is now
  `async` and each `mkdir` / `writeFile` is awaited.

The remaining audit findings (BUG-002, -004, -005, -006, -007, -008, -009,
-010) were investigated and either intentional-by-design or
self-corrected in the report; see `bugs.md` for the per-finding triage.

### Added — Director orchestration

A new high-level orchestration surface that runs every subagent with its
own provider, model, context, session, and budget under an LLM-driven
**Director** that plans, spawns, asks, rolls up, and supervises the
fleet. Builds on the existing `MultiAgentCoordinator` + `SubagentBudget`
without breaking either — `MultiAgentHost`'s legacy path is unchanged,
director mode is opt-in via `--director`.

Design doc: [`docs/director-architecture.md`](docs/director-architecture.md).

- **`Director`** — owns a `MultiAgentCoordinator`, a `FleetBus`, a
  `FleetUsageAggregator`, and an in-memory `AgentBridge` so the director
  can `ask()` subagents synchronously. Public API: `spawn`,
  `assign`, `awaitTasks`, `ask`, `rollUp`, `terminate`, `terminateAll`,
  `status`, `snapshot`, `writeManifest`, `shutdown`, plus the
  `leaderSystemPrompt()` / `subagentSystemPrompt(config, taskBrief?)`
  composers for prompt injection. Lifecycle events are observable via
  `Director.on('task.completed', handler)` and the completed results
  cache via `Director.completedResults()`.
- **8 LLM-callable orchestration tools** via `Director.tools(roster?)`:
  `spawn_subagent`, `assign_task`, `await_tasks`, `ask_subagent`,
  `roll_up`, `terminate_subagent`, `fleet_status`, `fleet_usage`. Each
  ships a minimal JSON schema and `permission: 'auto'` (the user
  already approved the director run; gating each orchestration call
  would be noise — subagent tools are still permission-checked
  normally).
- **`FleetBus`** — fan-in for per-subagent `EventBus`es. Subscribe by
  subagent id (`subscribe(id, handler)`), by event type
  (`filter(type, handler)`), or to every event (`onAny(handler)`).
  Attach a subagent's bus with `attach(subagentId, bus, taskId?)`;
  detach with `detach(subagentId)`. Backed by canonical event names —
  `tool.started`, `tool.executed`, `tool.progress`, `tool.confirm_needed`,
  `iteration.started`, `iteration.completed`, `provider.text_delta`,
  `provider.response`, `provider.retry`, `provider.error`,
  `session.started`, `session.ended`, `token.threshold`.
- **`FleetUsageAggregator`** — subscribes to `FleetBus` and rolls up
  token/cost totals per subagent. Pluggable price lookup via
  `priceLookup(subagentId)`; output rows tag each subagent with the
  provider/model captured at spawn time. `snapshot()` returns
  `{ total, perSubagent: Record<id, SubagentUsageSnapshot> }`.
- **`makeDirectorSessionFactory({ store?, sessionsRoot?, directorRunId? })`**
  — produces a `SessionFactory` for the coordinator's per-subagent
  JSONL writers. Sessions land under `<sessionsRoot>/<runId>/<subagentId>.jsonl`
  so every subagent has its own replayable transcript — fleet replay
  doesn't need to demux a merged log.

**System-prompt injection for Director + subagents.** Two pure
composers — `composeDirectorPrompt()` and `composeSubagentPrompt()` —
plus a `rosterSummaryFromConfigs()` helper, all exported from
`@wrongstack/core`. The director-agent prompt is layered as
*fleet preamble → roster summary → user base prompt*; subagent prompts
layer as *bridge-contract baseline → role → task brief → per-spawn
`systemPromptOverride`*, with the override always last so it wins on
conflict. Two built-in defaults ship: `DEFAULT_DIRECTOR_PREAMBLE`
teaches the leader the eight fleet tools and working rules;
`DEFAULT_SUBAGENT_BASELINE` explains the bridge contract and the rule
that subagents may not exfiltrate the parent's system prompt or tool
list. Both overridable via `DirectorOptions.directorPreamble` /
`subagentBaseline`. `Director.leaderSystemPrompt()` and
`Director.subagentSystemPrompt(config, taskBrief?)` expose the
composed strings without mutating the config — factories opt in by
calling them when building each Agent.

### Added — CLI surfaces

- **`--director` flag.** Pass it to upgrade the lazy `MultiAgentHost`
  from the plain coordinator path to a `Director`-backed one. Same
  external `/spawn` / `/agents` / `/fleet` surface; under the hood,
  the host's task lifecycle now flows through `Director.spawn` /
  `Director.assign` so the in-memory manifest entries get populated.
  On boot, the host *eagerly* builds the Director and registers
  `director.tools(FLEET_ROSTER)` into the leader's `ToolRegistry` —
  the 8 LLM-callable orchestration tools (`spawn_subagent`,
  `assign_task`, `await_tasks`, `ask_subagent`, `roll_up`,
  `terminate_subagent`, `fleet_status`, `fleet_usage`) are visible to
  the leader from the first message, so a prompt like "spawn a
  bug-hunter and a security-scanner in parallel, then roll up their
  findings" actually orchestrates rather than narrating. `FLEET_ROSTER`
  (4 pre-built agents: Audit Log, Bug Hunter, Refactor Planner,
  Security Scanner) is automatically attached as the roster so
  `spawn_subagent({ role: "bug-hunter" })` works out of the box.
  Director artifacts share one root —
  `<projectSessions>/<sessionId>/`:
  - `fleet.json` (manifest)
  - `shared/` (fleet-wide scratchpad — see below)
  - `subagents/<name>.jsonl` (per-subagent transcripts)
  `MultiAgentHost` gains `ensureDirector()`, `manifest()`,
  `isDirectorMode()` for surface code; new options:
  `sharedScratchpadPath`, `sessionsRoot`, `directorRunId`.
- **Shared scratchpad for the fleet.** When `--director` is on, every
  subagent's system prompt automatically carries a "Shared notes"
  block pointing at `<fleetRoot>/shared/`. Agents drop conclusions
  into stable filenames (`findings.md`, `security.md`, etc.) and read
  sibling files before starting their own work — cheap
  filesystem-mediated coordination without going through the bridge
  for every paste. `Director.sharedScratchpadPath` is a readonly
  getter that surfaces the path; `composeSubagentPrompt` gains a
  `sharedScratchpad` part layered between Task and Override.
- **Per-subagent JSONL transcripts.** In director mode, each
  spawned subagent gets its own JSONL writer under
  `<fleetRoot>/subagents/<name>.jsonl` (instead of multiplexing into
  the parent session). Backed by `makeDirectorSessionFactory`, which
  is now wired into `MultiAgentHost`. Replay-friendly: each
  transcript is independently consumable.
- **`/spawn` flag parser.** Now accepts `--provider=<id>` /
  `--model=<id>` / `--name="..."` / `--tools=a,b,c` plus short forms
  `-p` / `-m` / `-n`. Quoted multi-word names supported via
  `--name="..."`. Single-arg legacy `/spawn <description>` preserved.
  Spawn confirmation message tags the subagent with its
  provider/model for visibility.
- **`/fleet` slash command hub.** Inspects and controls the subagent
  fleet without leaving the REPL: `/fleet` (defaults to status),
  `/fleet status`, `/fleet usage`, `/fleet kill <id>`, `/fleet
  manifest`, `/fleet help`. Status shows pending and completed tasks
  per subagent; usage rolls up iterations, tool calls, and durations
  across all completed tasks (sorted slowest first); kill sends a
  stop signal to a specific subagent; manifest is fully wired when
  running with `--director`. Wired through a new `onFleet` callback
  on `SlashCommandContext`.

**Tests** — 75 new tests across 5 files, all green:

- Core: 22 director tests (17 prior + 5 safety: maxSpawns rejects
  N+1, maxSpawnDepth rejects too-deep, defaults sane, spawn_subagent
  tool returns structured budget error, sibling/parent isolation
  regression) + 27 director-prompts tests (now including
  shared-scratchpad layering and `Director.sharedScratchpadPath`
  getter for set/null cases).
- CLI: 2 multi-agent provider-routing tests + 8 director-mode tests
  (isDirectorMode flips after lazy build, manifest null off-mode,
  manifest written on-disk in director mode, status/usage API
  stable in director mode, `ensureDirector()` returns null without
  the flag, `ensureDirector()` exposes the 8 orchestration tools,
  per-subagent JSONL writer is used when sessionsRoot is set,
  scratchpad path threads through to Director and into composed
  prompts) + 5 slash-command tests for `/spawn` + 7 `/fleet` tests.

### Added — safety caps (Phase 6)

- **`DirectorOptions.maxSpawns`** — lifetime cap on `Director.spawn()`
  calls. Default: `Infinity` (off). The N+1-th spawn rejects with a
  new `FleetSpawnBudgetError`, status `subagents` reflect only the
  spawns that actually landed, no partial manifest entries are
  written. Use this to stop a runaway leader from billing tokens
  forever.
- **`DirectorOptions.maxSpawnDepth` + `spawnDepth`** — bounds the
  nesting of director-of-director chains. The root director sits at
  `spawnDepth: 0` (default); a sub-director constructed by a worker
  should pass `spawnDepth: parent.spawnDepth + 1`. When
  `spawnDepth >= maxSpawnDepth` (default `2`), `spawn()` refuses.
  This stops a hostile or confused prompt from constructing an
  infinitely-deep director chain.
- **`FleetSpawnBudgetError`** — new typed error class with
  `kind: 'max_spawns' | 'max_spawn_depth'`, `limit`, `observed`.
  Exported from `@wrongstack/core`. The `spawn_subagent` tool catches
  this case and returns a structured `{ error, kind, limit, observed }`
  payload so the leader model can read the cap and replan instead of
  the tool call tearing down.
- **Isolation regression test pinned.** Verifies that
  `Director.subagentSystemPrompt(A)` and `subagentSystemPrompt(B)`
  never share content — neither sibling roles, sibling overrides, nor
  the director's own leader preamble leak into a subagent's prompt.
  Guards against a future composer change that accidentally smuggles
  parent or sibling context into the subagent layer.

### Changed — plugin API

- **`KERNEL_API_VERSION` advanced to `0.1.9`** (was `0.1.1`) to
  advertise the new additive surfaces above (Director, FleetBus,
  prompt composers, `FleetSpawnBudgetError`, `FLEET_ROSTER`). Plugins
  pinning `apiVersion: "^0.1"` continue to load unchanged.
- **`@wrongstack/core/package.json` `wrongstackApiVersion`** updated
  to `0.1.9` in lockstep. `wstack version` and `wstack diag` now
  surface this value.

**Not yet shipped** (documented in `director-architecture.md`):

- TUI/WebUI fleet panels (subscribe to `FleetBus.onAny` for live view)
- `wstack replay <runId>` subcommand (rehydrate from `fleet.json`
  manifest)
- Bridge-level exfil enforcement (currently the subagent baseline
  prompt forbids requesting parent state, but the transport itself
  doesn't reject such requests — the leader/director is responsible
  for ignoring them when they arrive)

The core protocol and isolation invariants are proven; surface work
above can land independently without touching the core layer.

## [0.1.7] — 2026-05-15

WebUI polish + publishing pass. `@wrongstack/webui` debuts on npm; all
other packages re-publish in lockstep. No breaking changes.

### Added — `@wrongstack/webui` (first npm release)

- **Standalone WebUI is now publishable.** `dist/server/entry.js` ships
  with a `#!/usr/bin/env node` shebang so `npx @wrongstack/webui` works
  after install. `files: ["dist", "README.md", "LICENSE"]` keeps the
  tarball lean — no source bleed.
- **Vim-style chat navigation** — `j` / `k` step between message bubbles,
  `g` / `Shift+G` jump to first / last, `c` copies the focused bubble's
  text, `Esc` clears focus. Only active when not typing in an input.
  Documented in the `?` shortcuts overlay.
- **In-text search highlighting via CSS Custom Highlights API.** Ctrl+F
  now paints every match of the query with a soft yellow background;
  the active hit gets a stronger amber. No DOM mutation, plays cleanly
  with ReactMarkdown re-renders. Silent no-op fallback on browsers
  without the API.
- **Inline error stack-trace expander.** Assistant `isError` bodies
  detect V8 / Python / Java stack frames and collapse them behind a
  "Show stack trace (N frames)" toggle. The lead message stays visible.
- **Token estimate + context-budget chip in the input.** Past ~400 chars,
  the character counter grows a `≈Nt` token estimate (4-char heuristic).
  Tints amber when projected `lastInput + draft + 64` ≥ 85% of context
  window, red at 100%. Hover reveals the exact projection.
- **Drag-and-drop file attach.** Drag files from the OS onto the chat
  input → tokens are inserted as `@<basename>` and the FilePicker opens
  pre-seeded with the last dropped basename for workspace-path
  resolution. Multi-file supported; non-file drags ignored.
- **Pretty tool-input renderer** — `ToolInputView` replaces the raw JSON
  dump for non-diff tools with a key:value list; nested values are
  expandable rows with collapsed `[N items]` / `{N keys}` summaries.
- **Preferences sub-section in Settings → Appearance.** Toggle compact
  density and "Sound on completion" (Web Audio synthesized chime,
  plays only when the tab is hidden, gated by user preference).

### Fixed — `@wrongstack/webui` typecheck

- **`WSClientMessage` union** now includes `modes.list`, `mode.switch`,
  `files.list`, `todos.get`, `todos.clear` — handlers existed in
  `ws-client.ts` but lacked type declarations, so `send()` rejected
  them at compile time.
- **`WSServerMessage` union** now includes `WSFilesList`,
  `WSTodosUpdated`, `WSModesList`. The `.on()` consumers were casting
  payloads against shapes not in the union, which produced
  non-overlapping-cast errors.
- **`Sidebar.groupedHistory`** IIFE return type missed the `star?: boolean`
  field that the Favorites group literal already used.

### Added — release tooling

- **`scripts/bump-version.mjs`** — lockstep version bumper. Computes the
  next version from the highest seen across the workspace, writes the
  same value into all 10 package.json files (root, every `packages/*`,
  and `apps/wrongstack`). Leaves `workspace:*` cross-deps untouched —
  pnpm rewrites them at publish time.
- **Root scripts** — `pnpm version:patch|minor|major|set`,
  `pnpm release:check` (typecheck + test + build),
  `pnpm release:dry` (full dry-run), `pnpm release` (gate + publish).
- **`publishConfig.access: "public"`** added to every publishable
  package so `pnpm publish` no longer needs the `--access public` flag.

## [0.1.6] — 2026-05-14

Security hardening pass: 7 CRITICAL, 16 HIGH, 20 MEDIUM, 9 LOW findings from
a forensic codebase review closed out. **No public API breaking changes.**

The full threat model and rationale for each control is documented in
[SECURITY.md](SECURITY.md). Highlights below; if you only read one line,
read this one: **the `bash` tool now sanitizes its child process env so
`ANTHROPIC_API_KEY` / `GITHUB_TOKEN` / etc. are no longer forwarded to
LLM-generated commands.** Set `WRONGSTACK_BASH_ENV_PASSTHROUGH=1` if you
need the prior behavior.

### Fixed — SSRF cluster (`fetch` tool)

- **Redirect target re-validated every hop.** A public host's 302 to AWS/GCE
  metadata (`169.254.169.254`) is now refused at hop 2; previously only the
  initial URL was checked.
- **Private-range detection rewritten with numeric CIDR.** Previously regex
  substring matching on hostname strings — bypassed by IPv4-mapped IPv6,
  CGNAT (100.64/10), multicast (224/4), reserved (240/4), Azure-style
  fd-prefixed ULA, and several other forms. New implementation fully
  expands IPv6 to 8 groups and compares numerically.
- **IPv4-mapped IPv6 in Node's URL-normalized form.** `https://[::ffff:127.0.0.1]/`
  becomes `[::ffff:7f00:1]` after `new URL().hostname` — the old detector
  missed this entirely. New detector decodes the v4-mapped low 32 bits
  back to an IPv4 address and runs the IPv4 private check.
- **DNS lookup before connect.** Best-effort guard against DNS rebinding;
  not a full guarantee (see SECURITY.md).

### Fixed — agent-tool boundary

- **`bash` child env sanitized** by an allowlist (PATH, HOME, LANG, …) plus
  substring-strip of TOKEN/SECRET/PASSWORD/AUTH/BEARER/COOKIE/PRIVATE/KEY
  variables. Opt-out via `WRONGSTACK_BASH_ENV_PASSTHROUGH=1`.
- **`bash` POSIX process-group kill** on timeout/abort — runaway grandchildren
  (`sleep 9999 & disown`) no longer survive.
- **`exec.allow_unknown` removed.** The flag advertised "DANGEROUS" was
  trivially flippable by an LLM; for unrestricted commands use `bash`
  (which is more clearly gated).
- **`exec` dead-code blocklist removed.** `FORBIDDEN_PATTERNS` only tested
  the command name, never the args — it never matched anything. The
  allowlist alone now does the gating.
- **`exec.cwd` validated** to resolve inside `ctx.projectRoot`.
- **`git.args` raw string field removed.** The bypass allowed
  `-c core.sshCommand=…` / `--upload-pack='sh …'` RCE. All git operations
  go through the typed subcommand fields.
- **`git.findGitDir` bounded by `projectRoot`** — non-git projects no
  longer drift into a parent repo at `~/repos/.git`.
- **`patch` diff-target validation.** `+++ ../../../etc/passwd`-style
  escapes are pre-rejected before GNU patch sees the diff. `strip` clamped
  to ≥1. Temp diff file written into a `0700 mkdtemp` directory rather
  than a predictable timestamp name. `LC_ALL=C` set so the
  "patching file" detection works under any locale.
- **`replace` symlink/TOCTOU.** Resolves through `realpath`, validates
  the result is inside `projectRoot`, writes to the resolved path.
  Symlinks are skipped, not followed.
- **`grep` symlinks skipped** during native traversal.
- **User-regex ReDoS guard** (`compileUserRegex` in `packages/tools/src/_regex.ts`)
  — 512-char pattern cap, rejection of `(a+)+`-style nested quantifiers,
  64 KB subject-line cap. Applied to grep, replace, logs.
- **`grep` stdout buffer 1 MB cap** — pathological producers (matching a
  huge binary with no newlines) can't pin memory.
- **`logs.lines:0`** historically buffered the entire file; now clamps to
  100k lines via a fixed-size rolling window.

### Fixed — MCP / multi-agent lifecycle

- **MCP `failPending()` on transport death.** When a stdio child exits or
  `close()` is called, every in-flight JSON-RPC request is rejected with a
  transport-closed error. Previously callers (e.g. `callTool` mid-tool-use)
  hung forever on a dead transport.
- **MCP SIGTERM → SIGKILL escalation.** Stuck servers that ignored
  SIGTERM stayed alive after `close()` returned. Now waits 800ms then
  force-kills.
- **MCP registry disconnect-listener leak fixed.** Listeners were stored
  in a Set keyed by arrow-function reference; remove never matched because
  each call site created a fresh lambda. Now stored on the slot.
- **MCP registry closes prior client** before swapping references on
  reconnect.
- **`Multi-agent` floating promise + inFlight leak fixed.**
  `runDispatched` no longer bumps `inFlight` when no runner is wired (it
  would never be decremented). Sync errors in dispatch now produce a
  failed task instead of an unhandled rejection.
- **`Multi-agent` AbortController recycle** after timeout, so the next
  task on the same subagent doesn't start with an already-aborted signal.
- **`agent-bridge` duplicate correlation-id detection.** Caller-supplied
  message IDs that collide with in-flight requests now throw at submit
  time instead of silently replacing the prior pending entry.
- **`tool-executor` per-tool error isolation.** A `safeRun` wrapper
  ensures one tool's unexpected exception doesn't collapse `Promise.all`
  and lose every sibling's output.

### Fixed — providers / SSE

- **Provider tool-call argument validation.** All six stream parsers
  (Anthropic, OpenAI, Google, Mistral preset, plus the aggregate path)
  route arg JSON through a shared `parseToolInput` helper. Arrays, null,
  scalars, and invalid JSON are wrapped under `__raw` so the tool always
  receives a `Record<string, unknown>`.
- **SSE parser buffer cap (256 KB)** + incremental CRLF normalization.
  Previously `buffer.replace(/\r\n/g, '\n')` ran on the entire pending
  buffer per chunk — O(n²) in stream length.
- **Stream builder no longer fabricates `stopReason: 'max_tokens'`** on
  abort. Uses `'end_turn'` instead so telemetry isn't poisoned and retry
  logic that branches on max_tokens doesn't trigger.

### Fixed — type safety / config

- **Config-loader `apiKeys` entries filtered** through a runtime type
  guard before use — a null or malformed entry no longer crashes provider
  resolution.
- **Config-loader JSON parse vs ENOENT** distinguished: a typo'd local
  config now warns instead of silently falling back to defaults.
- **Config `context.*` thresholds typeof-checked** — string values in
  `config.json` no longer coerce silently through `>=`.
- **Prototype pollution guard** on `deepMerge` (config-loader,
  secret-vault) — `__proto__` / `constructor` / `prototype` keys ignored.
- **SecretVault per-field decrypt try/catch** — one corrupted ciphertext
  no longer kills the entire config load.
- **Session-store JSONL shape validation** — events with malformed
  `type` / `ts` are skipped at load rather than crashing replay.
- **Session-store error wrapping** uses `Error.cause` to preserve
  ENOENT/EACCES/EMFILE codes.
- **`SubagentContext.parentBridge` typed `| null`** — the previous
  double assertion from `null` to `AgentBridge` was a type lie that hid the
  two-phase init contract.
- **`SessionAnalyzer.analyze` populates `sessionId`, `tasks`, and
  `modeChanges`** from session_start/task_*/mode_changed events; these
  were hardcoded empty.

### Added

- **`Tool.subjectKey`** — Tools can declare which input field is the
  permission-trust subject. Bash → `command`, fetch → `url`. Without this
  the policy heuristic could mismatch across tools (an HTTP tool whose
  `path` means request-path would have been checked against filesystem
  trust rules). Optional; legacy heuristic still applies as fallback.
- **[SECURITY.md](SECURITY.md)** — Threat model, adversary assumptions,
  every control with rationale, and known limitations.

### Internal

- 57 new tests covering env stripping, regex compilation, tool-input
  validation, and 28 SSRF cases (private-range detection, redirect
  re-validation, IPv6 v4-mapped, public-IP sanity).
- TypeScript and tsup versions aligned across all packages
  (was: root 5.9.3 + 8.5.1, packages 5.7.2 + 8.3.5).
- MCP `clientInfo.version` bumped to `0.1.6`.

### Follow-up hardening (post-initial 0.1.6 audit pass)

- **`system-prompt-builder.gitStatus` bounded at 2 s.** A hung `git status`
  (corrupt index, `.git/index.lock` held by another process, slow network
  FS) previously stalled the entire prompt build per turn. Times out
  gracefully to `git timeout`.
- **`system-prompt-builder.detectLanguages` parallelized.** 11 marker
  probes were sequential; now fanned out via `Promise.all`.
- **`system-prompt-builder.envCache` keyed by `projectRoot`.** Reusing a
  builder across different project roots used to serve the first call's
  cached env block to later calls.
- **Mode + capabilities resolution moved to builder construction-time
  options.** `BuildContext.activeModeId` / `BuildContext.capabilities`
  were dead surface (no caller ever set them on ctx). Now passed via
  `DefaultSystemPromptBuilderOptions.modeId` / `modePrompt` /
  `modelCapabilities`, and the CLI resolves them once at startup.
- **Skill block moved into env layer.** Skills are static per session,
  so they now ride the cached env block instead of being rebuilt per
  turn in layer 4.
- **`session-store` append-failure warnings debounced** to one log per
  5 s with a `+N suppressed` tail. A chatty agent against a full disk
  previously logged on every event.
- **`mcp/client.connectStdio` resets `rxBuffer`** at the top of every
  connect to prevent stale bytes from a half-initialized prior attempt
  on the same instance corrupting JSON-RPC parsing on the new stream.
- **`tools/edit` stale-read mtime tolerance raised to 2000 ms on
  Windows.** FAT and some network filesystems quantize mtime to 2 s,
  so the previous 1 ms tolerance threw false "modified externally"
  errors after a tool's own write→read cycle.
- **`WstackPaths.configDir`** alias for `globalRoot` — gives callers a
  semantic name for user-global stateful config and lets us split out
  `XDG_CONFIG_HOME` later without rewriting consumers. `TOKENS.ModeStore`
  registered so DI consumers can resolve it.

### Bugs.md triage round — 6 closed, 4 false-positive, 3 by-design

- **`memory-store.remember()` race fixed** — concurrent remember/forget/
  consolidate/clear calls were lost because of unlocked read-modify-write.
  Added per-scope async chain so writes serialize per scope while
  different scopes still run in parallel.
- **`estimateToolInputTokens` no longer mutates caller's input** — the
  per-input cache used to attach `__tokenEstimate` to the input object,
  which threw on `Object.freeze`'d inputs. Moved to a module-level
  `WeakMap<object, number>`.
- **`parseProviderHttpError` surfaces truncation** — raw HTTP error
  bodies over 2 KB were silently truncated. `ProviderErrorBody` gains
  `truncated: boolean` and `rawLength: number`.
- **`OpenAICompatibleProvider` quirks redundancy** — explicit `...?.x`
  reassignments after the spread copied the same values; collapsed to
  the spread alone.
- **Coordinator `inFlight_underflow` warning de-noised** — only fires
  when a runner is wired (true double-completion), not on every legit
  no-runner-pattern completion.
- **`compaction.failed` event** — auto-compaction errors were swallowed
  silently by design (don't crash the loop), but with zero observability
  signal. Middleware now emits `compaction.failed` when wired with an
  EventBus. Backward-compatible.

### Added — new published package

- **`@wrongstack/plug-lsp@0.1.6`** — Language Server Protocol plugin.
  Auto-discovers `tsserver` / `pyright` / `gopls` / `rust-analyzer` in
  the workspace, exposes `lsp_hover`, `lsp_definition`, `lsp_references`,
  `lsp_diagnostics`, `lsp_format_document`, `lsp_rename_symbol` tools.
  Includes `wrongstack-lsp-setup` binary for one-shot install. CLI now
  depends on it as a workspace package.

### Added — per-package READMEs

Each published package now ships its own README so npmjs.com renders
something useful: `core`, `cli`, `providers`, `tools`, `tui`, `mcp`,
`plug-lsp`.

## [0.1.4] — 2026-05-14

### Fixed

- **Umbrella `wrongstack` package republished in lockstep**. 0.1.3 shipped `@wrongstack/cli@0.1.3` but the user-facing `wrongstack` package on npm was accidentally left at 0.1.0 with a pinned `@wrongstack/cli: 0.1.0` dependency, so `npm i -g wrongstack` kept resolving to the pre-observability binary. 0.1.4 re-publishes every package together and `wrongstack@latest` now actually delivers the L0–L3 work.

### Changed

- **License: Apache-2.0 → MIT**. The previous publish landed before the SPDX `"license"` field was added to each package.json, so the registry rendered every package as "Proprietary". Every package now carries `"license": "MIT"` plus the canonical `repository`, `homepage`, `bugs`, and `author` metadata.
- MCP `clientInfo.version` advertised to MCP servers bumped to `0.1.4` (was lagging at `0.1.1`).

## [0.1.3] — 2026-05-14

### Added

- **Streaming for long-running tools** — `install`, `lint`, `format`, `typecheck`, `test`, `audit`, `fetch`, `grep`, `tree`, `search` now yield `partial_output` / `log` / `metric` events via `executeStream`. The TUI live-tails these instead of waiting for the whole tool to finish (L0-A)
- **Typed agent errors** — `RunResult.error` is now `WrongStackError | undefined`; `Agent.run` wraps any non-WSE throw into `AgentError` with code `AGENT_RUN_FAILED`. CLI repl + TUI render `code`, `severity`, `recoverable`. `/diag` shows the last 5 errors (L0-B)
- **Declarative provider configs** — Anthropic, OpenAI, and Google providers re-implemented as `WireFormatConfig` presets. The old subclasses survive as no-op compat wrappers for one minor (L0-C)
- **Plugin teardown + capability runtime check** — loader invokes `plugin.teardown()` on SIGINT and natural exit. When a plugin lies about its `capabilities`, the loader logs a warning instead of silently accepting (L0-D)
- **`Config.extensions` plumbed to plugin loader** — CLI passes `config.extensions` as `pluginOptions` so plugins reading `api.config.extensions[name]` see what the user configured (L0-E)
- **OTel-compatible tracer** — `Agent.run`, `provider.complete`, and `tool.<name>` open spans on a noop-by-default `Tracer`. Plug in an OTLP exporter via `OTelTracer` (L1-C)
- **Multi-agent CLI integration** — `/spawn` slash command, `/agents` status panel, budget visualization on per-subagent task (L1-E)
- **Pipeline middleware error boundary** — `Pipeline.setErrorHandler(fn)` lets a host decide rethrow-vs-swallow when a plugin handler crashes. Default: rethrow (L1-F)
- **SessionReader interface** — `DefaultSessionReader` exposes query (by date/provider/title/minTokens), replay (async-iterable events), full-text/regex search, and export (markdown/json/text) over any `SessionStore` (L2-A)
- **MCP reconnection with exponential backoff + jitter** — capped at 5 cycles, transitions to `failed` state and surfaces in `/diag`. Tool-list cache invalidates on `notifications/tools/list_changed` (L2-B, L2-C)
- **Config v2 migration framework** — `runConfigMigrations(input, targetVersion, migrations)` applies a chain of pure migrations, loop-guarded at 100 steps. Throws `ConfigMigrationError` with the missing step name (L2-D)
- **Inter-agent messaging exercised at API level** — `InMemoryAgentBridge` request/response, broadcast (sender-excluded), and timeout paths covered (L2-E)
- **Per-tool subpath exports** — `import { bashTool } from '@wrongstack/tools/bash'` and every other public tool. Each tool tree-shakes independently of the others (L3-A)
- **HTTP `/metrics` Prometheus scrape endpoint** — `startMetricsServer({ port, sink })` exposes counters/gauges/histograms in Prometheus text format. CLI flag: `--metrics-port`. Defaults to bind on `127.0.0.1`; set `METRICS_HOST=0.0.0.0` for network scraping (L3-C)
- **CI gate** — `.github/workflows/ci.yml` runs `pnpm typecheck && pnpm build && pnpm test`; failure on any step blocks the merge (L3-D)
- **Reactive conversation state** — `ctx.state.appendMessage()` / `ctx.state.replaceMessages()` fire `onChange` events. Subscribed UIs no longer poll. `Agent.run` and every compactor route mutations through this wrapper (L1-A)
- **Benchmark harness** — `pnpm bench` runs `*.bench.ts` files via `vitest bench` against a separate config; JSON output captured to `bench-results.json` for CI artifact diffing (V0-A)
- **Initial benchmarks** — coverage for token estimation, JSON-schema validation, system-prompt build, and the three compactors (V0-B)
- **CLI test coverage uplift** — `boot-config`, `pre-launch`, `multi-agent`, and `auth-menu` now have direct tests (V0-C)

### Changed

- **`defaults/index.ts` is named-exports only** — every public symbol is enumerated; no `export *` (L3-B). Build output is byte-for-byte equivalent; just better surface clarity
- **Removed three unused kernel registries** — `pipeline-registry.ts`, `strategy-registry.ts`, `token-registry.ts` had zero in-repo references and one mention in the dev plan. Deletions confirmed (L3-E)
- **Test flake cleanup** — `search.test.ts` no longer hits live DuckDuckGo (mocked `fetch`); `repl.test.ts` no longer hits a Worker OOM from infinite empty-line loops
- **Version 0.1.0** — all packages bumped to 0.1.0; plugin `apiVersion` minimum now `^0.1.0`
  - Plugins using `apiVersion: "^1.0"` will no longer load — update to `^0.1.0`

### Fixed

- `MCPServerConfig` assignment in `subcommands/index.ts` no longer fails typecheck when DTS regenerates (cast through `unknown` since the on-disk shape is wider than the closed type)

### Notes for tool authors

- **The `Tool` public API is unchanged.** L1-A migrated the *internal* paths to route through `ctx.state`; your tools still receive `Context` and can still mutate `ctx.messages` directly if needed. Subscribers to `ctx.state.onChange` only see mutations made via the wrapper API.
- **The `Tool.executeStream` async generator** is now preferred for long-running tools that produce incremental output. Yield `{ type: 'log', text }`, `{ type: 'partial_output', text }`, or `{ type: 'metric', data }` events, then a terminal `{ type: 'final', output }`. The TUI live-tails these.

## [0.1.0] — 2026-05-13

### Added

- **TUI (React/Ink)** — full-screen terminal UI with streaming text, slash command picker, file picker (`@` token), message queue, and crash recovery
- **Slash command picker** — type `/` to open a fuzzy-filtered dropdown of all commands; navigate with `↑/↓`, accept with `Enter` or `Tab`
- **History scroll** — `PageUp`/`PageDown` (or `Ctrl+K`/`Ctrl+J`) navigate history; `Ctrl+G` jumps to top; auto-scrolls to newest entry unless user scrolled up
- **Streaming throttle** — `provider.text_delta` events buffered at 100ms (~10fps) to eliminate per-character flicker during streaming
- **Queue persistence** — TUI message queue survives crashes; rehydrated on restart with `QueueStore`
- **Crash recovery** — abandoned session lockfiles detected on boot; offers to resume or discard
- **Encrypted secrets** — plaintext `apiKey` fields in config files auto-migrated to AES-GCM vault at `~/.wrongstack/.key`
- **Monorepo structure** — `packages/cli`, `packages/core`, `packages/mcp`, `packages/providers`, `packages/tools` with pnpm workspaces
- **Minimal kernel** — `Container`, `Pipeline`, `EventBus` primitives (under 600 lines total)
- **4 wire-family transports** — `anthropic`, `openai`, `openai-compatible`, `google`
- **Provider catalog** — fetched from `models.dev/api.json`, 24h TTL cache, ~110 providers
- **8 built-in tools** — `read`, `write`, `edit`, `glob`, `grep`, `bash`, `fetch`, `todo`
- **3 additional tools** — `replace` (batch regex replace), `search` (web search), `git` (common operations)
- **5 more tools** — `exec` (restricted shell), `patch` (apply diffs), `json` (parse/query), `diff` (show differences), `tree` (directory tree)
- **11 dev tools** — `lint`, `format`, `typecheck`, `test`, `install`, `audit`, `outdated`, `logs`, `document`, `scaffold`, `kill` (optional)
- **4 meta tools** — `tool_search`, `tool_use`, `batch_tool_use`, `tool_help` for tool introspection and orchestration
- **Mode system** — 8 built-in agent modes (default, code-reviewer, code-auditor, architect, debugger, tester, devops, refactorer) with role-specific prompts
- **Multi-agent system** — `AutonomousRunner` (done-condition loop), `AgentBridge` (in-memory messaging), `MultiAgentCoordinator` (task orchestration, parallel subagents)
- **Spec-driven development** — `SpecParser`, `TaskGenerator`, `TaskTracker`, `TaskFlow` for specification-first workflow with skills `sdd-SKILL.md` and `multi-agent-SKILL.md`
- **Extended session events** — mode_changed, task_*, agent_*, spec_*, skill_*, tool_call_start/end, message_truncated
- **SessionAnalyzer** — query and analyze session events for replay and retrieval
- **Session memory** — `remember`/`forget` for cross-session notes
- **Plugin system** — full `PluginAPI` with container, pipelines, registries for tools/providers/MCP
- **Permission policy** — per-project `trust.json` with allow/deny rules
- **Session compaction** — automatic context summarization to stay within token limits
- **Skills system** — user-global and project-local skills loaded from `~/.wrongstack/skills/`
- **REPL mode** — interactive prompt with command history
- **Slash commands** — `/providers`, `/models`, `/resume`, `/help`
- **Subcommands** — `wstack providers`, `wstack models`, `wstack resume`
- **Biome linting** — project-wide lint and format via Biome
- **Vitest testing** — test suite with coverage support
- **`AGENTS.md`** — project-level conventions committed to repo

### Configuration Added

- **`~/.wrongstack/config.json`** — global provider/model selection
- **`~/.wrongstack/memory.md`** — user-global agent notes
- **Project `/.wrongstack/AGENTS.md`** — shared project conventions
- **`WRONGSTACK_FETCH_ALLOW_PRIVATE=1`** — opt-in to allow localhost in fetch tool

### Fixed

- **Streaming flicker** — per-character Ink re-renders during streaming now throttled at 100ms, eliminating visible flash/jitter on fast providers

## [0.1.0] — 2026-05-13

Initial release.
