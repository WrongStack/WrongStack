# Changelog history — Volume 018: 1.8.2 to 1.7.34

[Current changelog](../../../CHANGELOG.md) · [History index](../README.md)

## [1.8.2] — 2026-12-07

`wstack up`, Desktop updates from `wstack update`, installers that run on
macOS and Linux, signed Linux in-app updates, and ACP sessions that reset with
the conversation.
See the [full release notes](../../releases/1.8.2.md).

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
See the [full release notes](../../releases/1.8.1.md).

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
See the [full release notes](../../releases/1.8.0.md).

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
See the [full release notes](../../releases/1.7.39.md).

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
project tools in place. See the [full release notes](../../releases/1.7.38.md).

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
[full release notes](../../releases/1.7.37.md).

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
  [`docs/slash/tribunal.md`](../../slash/tribunal.md). CLI, TUI and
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

[Older entries](../../changelog/history/volume-017.md)
