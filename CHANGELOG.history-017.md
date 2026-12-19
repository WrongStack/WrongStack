# Changelog history — Volume 017: 1.7.33 to 1.7.20

[Current changelog](CHANGELOG.md) · [History index](docs/changelog-history.md)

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

[Older entries](CHANGELOG.history-016.md)
