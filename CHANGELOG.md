# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

[Browse older releases](docs/changelog/README.md)

## [Unreleased]

## [1.8.34] — 2027-01-01

### Changed

- Agora: a message typed in the terminal while the agent is busy is delivered as a by-the-way note. The send mode picker no longer opens in host mode.
- Kanban: ready child tasks start before standalone tasks, and parent tasks start last. Priority decides within each group.

### Fixed

- TUI: a note sent during a run is read before the run ends. A message with an image, or one too many notes, is queued instead. A message is dropped when the session changed while a prompt was open.
- SDD: a live run is no longer treated as abandoned, and the same task graph cannot be started twice. Review decisions reach the live run, and the board shows pause, resume and crashed runs correctly.
- SDD: a change requested in review is applied with the full spec, plan and tasks. Split tasks keep their requirements, and plain sentences are not run as commands.
- Security: reads of sensitive files are recognized in more command forms, such as `true;cat .env` and `cat.exe .env`, and wildcard paths are checked against folder rules.
- Security: HQ refuses an expired browser token at dashboard start, applies the enqueue permission to restricted sessions and rejects an old password that changed during the check.
- Security: HQ removes secrets from path arguments, and an approval with an invalid lifetime expires at once.
- Security: an operation that governance does not know is always refused.
- Security: names such as `__proto__` in settings, servers, models, headers and stored records are kept as plain data.
- ACP: wrapped MCP tool calls are checked under their real tool name, and malformed or contradictory ones are refused. Closing a session waits for running work and leaves nothing behind.
- SAGE: recovery and consolidation keep memories with a different scope, session or audience apart.
- HQ dashboard: every health problem of a machine is shown, failed tools stay failed, and invalid usage numbers are left out of totals.
- Worktrees: a project opened through a symlink or junction finds its worktrees and holds.
- Atlas: the canvas keeps updating during a steady stream of events, links of collapsed groups are counted, and filters and selection stay valid.
- Code index: deleting the symbols of a file also removes their references, and a search without usable words still returns matches.
- Loom: a loop that could run without end through its exhausted or stalled step is rejected, and pruning needs a valid cutoff.
- Goals: a failed phase reopens when its work is unblocked, and an empty goal is not reported as complete.
- Tech stack: `~> 0.8` in Ruby projects allows 0.9, releases without an SDK constraint are kept, and Kotlin Gradle settings files are detected.
- MCP servers: an empty repeated `--token` counts as missing, and an invalid `--port` is rejected.
- Sessions: cleanup deletes nothing when the retention age is not a valid number.
- Providers: token counts stay correct when a provider sends empty usage fields.
- Mailbox: a message to one specific agent, such as `worker#1234`, is matched to that agent.
- Web UI: slash commands from plugins are found in uppercase too.
- Settings: more limits, timeouts and counters that are not usable numbers fall back to safe values.

## [1.8.33] — 2027-01-01

### Fixed

- Rewind: a file whose saved content held a secret is reported as not kept, and redacted text is never written back. Only checkpoints of the active branch are listed.
- Security: a project config can no longer drop your protected settings by setting a whole section to null.
- Security: HQ accepts a login only against the password in force after the check, and closes dashboards whose browser token was revoked.
- Security: an Agora job that calls `git.exe` through a Windows path is recognized as a shared git write.
- Security: when a plugin is removed, its sign-in handler is always removed too.
- HQ: idle terminals stay for the whole keep-alive window, and stored events come before new ones.
- Providers: tool arguments with code fences or leading comments are read correctly, and thinking signatures that arrive first keep their metadata.
- Tech stack: more TOML, lockfile and requirements forms are read correctly, reports that wait for delivery are kept, and each conversation gets a report once.
- Atlas: navigation and selection survive an index update.
- Desktop editor: the caret, moving and indenting lines, block comments, automatic quotes and search are correct at empty lines, at the end of a file and next to emoji.
- LSP: a workspace edit that would split a character is refused.
- Telegram: an aborted response is reported as aborted, and HTTP client errors are not retried.
- MCP: forgetting a server also removes its tools.
- Architecture decisions: all accepted checks are evaluated, up to 256 instead of 32.
- Previews, summaries and reports no longer end in half of an emoji.
- Stopping work: work whose signal is already aborted does not start, and closed clients leave no timers behind.
- Settings: limits and timeouts that are not usable numbers fall back to safe values, also in Loom and SDD runs.
- Web UI: activity texts that were still in English are translated into German, Spanish, French, Italian and Brazilian Portuguese.

## [1.8.32] — 2026-12-31

### Added

- Rewind: the TUI timeline and the web UI preview a checkpoint and ask whether to restore files, the conversation or both. `wstack rewind` has `--preview-history-to` and `--history-to` for the conversation alone.
- `/mode learn`: guided practice with hints and feedback.
- `/linear`: look up a Linear issue, or import it to a Kanban board after you confirm a preview. It reads `LINEAR_API_KEY` from the environment.
- Docs: a contributor tour follows one prompt through the code.

### Changed

- TUI: pickers, panels and tool cards share one look and fit narrow terminals.
- TUI: grouped tool rows show the read range, first match, command output or failure. Repeated successes are folded, and failures always stay visible.
- TUI: without a Nerd Font, the statusline uses text labels.

### Fixed

- Rewind: `/rewind` accepts only a plain checkpoint number, redo after a conversation-only rewind leaves files alone, and rewind, redo and clear run one at a time.
- Code index: a failed rebuild keeps the last good index, and `codebase-stats` reports when the index was updated. Hybrid search keeps exact names first.
- Security: a relative hook path no longer passes the allowlist by its file name alone, and an example value no longer hides a real secret later on the same line.
- Security: the WebSocket library is updated to `ws` 8.23.4, which fixes four denial-of-service flaws.
- Stopping work: aborts reach hooks, provider streams, goals, SDD runs, Loom, companions, browser sessions and memory tools promptly. Closed HQ, ACP, MCP, LSP and storage clients leave no timers or streams behind.
- Providers: Kiro streams reject truncated headers, and tool arguments keep code fences that are part of their content.
- Tools: grep reports truncation only when paths were left out, and rounded integers are rejected.
- Tech stack: scans that wait for delivery are not pruned, and Gradle settings, pubspec and tsconfig changes are noticed.
- HQ: an aborted request is no longer shown as a network error, and events are ordered by time.
- Settings: invalid intervals, limits and timeouts fall back to safe values.

## [1.8.31] — 2026-12-30

### Added

- Tech stack: a finished analysis is delivered to the chat that started it, as information that the agent does not act on by itself.
- Tech stack: proposed npm upgrades can be checked with the npm installed on your computer, and transitive packages are listed.
- `/techstack --apply --major` includes major upgrades. Without `--major` they are left out and counted.

### Changed

- Tech stack: `/techstack` and the web UI read the same stored scans. The newest 100 scans of a project are kept.
- Tech stack: Python upgrades and exact Rust versions stay in the plan as manual items, because the package tools would not write them as declared.
- Model and intake data is validated with `@oxog/vld` instead of zod.

### Fixed

- Tech stack: applying an upgrade asks for approval and then runs. It keeps the `^`, `~` or exact form that package.json declares, starts one new analysis at the end instead of one audit per package, and names each failure with its reason.
- Tech stack: installed versions, licenses and security fixes are read correctly for more npm, Bun, pnpm, Python, Gradle, Dart, Rust, Swift, Maven, Ruby and Hex projects. An exported SPDX file no longer contains the path of your project.
- Tech stack on Desktop: large scans open, and trends without data say "Not reported".
- Tech stack audits: text that a manifest carries as a package name or version stays marked as data in the task of the agent, and every changed package is listed.
- Sessions: a resumed session is no longer shown as ended, and cleanup removes a session only when every copy of its transcript is old.
- SAGE: feedback mixed with other changes is refused as a whole, and open challenges are kept.
- Shared projects: an edit made at the same time as a remote conflict resolution is kept.
- Tools: broken JSON schemas and queries are reported, and YAML output keeps special values.
- Code index: more Rust, Go, PHP, Ruby, Kotlin, C#, shell, Lua, JSON and YAML declarations are found.
- TUI: tables inside code fences stay as written, and wide characters no longer hide the rest of a cell.
- Web UI and Desktop: updates and terminal output that arrive during other work are kept, notices from the host have a readable label, and closed side panels leave no shadow on the page.
- GitHub tasks: reviews and check suites reach the agent.
- Providers: Copilot and Codex quota windows without a limit are not shown, and usage counts are more accurate.
- Usage history: negative values are rejected, and sessions without an id are kept apart.
- Kanban and SDD: disabled tests count as skipped, and markup inside inline code in a spec is kept.

## [1.8.30] — 2026-12-29

### Fixed

- Memory: when WrongMemory is offline, session startup checks the adoption marker and local database before switching the project to local storage. Failed recovery restores the marker and preserves the configured mode.
- Web UI: resetting a terminal clears pending output from the previous session. Output split across messages stays intact. File lists and structured suggestions retain their contents.
- Providers: quota windows and reset times now reflect the correct model family.
- CLI and tools: invalid worker counts, page cursors and turn limits are rejected. JSON queries handle equality, projections, array indexes and character counts correctly.
- HQ and Desktop: empty history requests stay empty and background polling is bounded.
- Project tools: version comparisons handle large release numbers, and version bumps recognize breaking changes in commit footers.

## [1.8.29] — 2026-12-28

### Added

- Agents: the web UI, Desktop, the TUI and `/fleet list` show for each role whether it is chosen automatically or only by name, and which skills it needs. The new `accessibility-review` skill covers reviews without a browser.
- HQ: the list of roles for a new agent comes from the computer that runs it.

### Changed

- Agents: a task without a role now goes only to one of the 20 permanent roles or to a role of your project. Specialists such as `database` or `android` start when you name them, and do not start without the skills they need.
- `context` advises about memory but no longer writes it, and `security-scanner` interprets reports instead of scanning.
- Flags without a usable value are refused: `--keep` and `--days` of `loom prune`, `--days` of `automation prune`, `--ttl` of `hq token create`, `--hq-token-ttl` of `hq serve`, and the sizes of `models add`.

### Fixed

- `loom prune --keep 5` kept one run and removed the others. `automation prune --days=` removed the data of all finished runs.
- `hq token create --ttl` without a value created a token that never expires, and `-c` created a browser token instead of a client token.
- Switches such as `up --no-open`, `up --no-hq`, `hq enroll --replace` and `bench --keep-sandbox` took the next word as their value, so `up --no-open status` started the servers.
- `wstack remote`: a download that was cut off no longer blocks every later connection.
- `up status --host ::1` works. `providers --all` lists every provider family. `export` reports the size in bytes. `models add --tools=false` is honored.
- `tools run`: a repeated list field keeps all values, also when one starts with `[`.
- `modeldiag eval` and `bench`: answers of reasoning models are read, a partial ranking keeps every model, and category names are accepted.
- Bench: SWE-bench patches keep changes to files with non-ASCII names, rows without a verdict are not graded twice, and one failed copy no longer stops the run.
- Goals: dependencies stay correct when a planned task is dropped, nested Elixir projects are checked, and a pull request title is not cut inside an emoji.
- `/kanban add Don't …` keeps the apostrophe and the column. `/memory --tag` and `--path` also find entries older than the first page. `/next` no longer offers a suggestion that you already chose.
- Kanban: the board list is read again only after a change, and test results show suites that failed to load and files with non-ASCII names.
- Loom: a command that cannot start and an HTTP answer without an end are reported instead of hanging.
- Council: the last vote after a long explanation counts.
- Git panel: discarding a staged rename restores the old file. Linked worktrees leave no links behind when one fails.
- VibeUI: a session you were opening is opened after a reconnect. Desktop: a busy engine keeps its waiting requests in order.
- SAGE: removing the audience of a memory works from the panel, and the file drawer shows only the newest answer.
- Tech stack: Gradle coordinates in any order, `enforcedPlatform`, CDATA and `>` in XML attributes are read.
- Code index: escaped JSON keys and plain YAML values are read as written.
- A negative retry delay from a provider no longer means a wait of years.

## [1.8.28] — 2026-12-28

### Added

- Desktop: the project page shows a calendar with the commits of each day of the past year, over all branches.

### Changed

- The agent answers a direct question without a separate assessment, and says in one short sentence between steps what it learned or changed.
- TUI: tool results use the full width of the card, line numbers and paths are aligned, a path that repeats is shown once, and results of `pwsh` look like those of the other shells.
- VibeUI: a tool call without a result in a session that no longer runs is shown as interrupted, not as running.

### Fixed

- `dep-guard`: installs such as `pip --quiet install x` and `pip3.11 install x` skipped every check. Redirections, archives, quoted paths, option values and GitHub shorthands are no longer read as package names.
- `license-audit-gate` and `dependency-vulnerability-gate`: installs run through `pwsh` are audited too. Global and dry-run installs are no longer always blocked by the license check, and `npm-shrinkwrap.json` is recognized.
- `commit-validator`: a valid commit message from a heredoc or with an escaped quote is no longer blocked.
- `security-hotspot-scanner`: ordinary `function (` and `regex.exec(x)` are no longer reported.
- `api-compatibility-gate` and `schema-evolution-guard`: more export forms are seen, comments are ignored, and optional fields are not reported as required.
- `spec-linker`: automatic fixes no longer rewrite URLs, and patterns with a directory match.
- `test-generator` and `auto-doc`: default exports, `const enum`, generic parameter types and decorators give valid output.
- `accessibility-auditor`: tags over several lines are checked, and `>` inside an attribute no longer gives false errors.
- `template-engine`: conditions inside a loop use the values of the current item.
- `session-recap` returns the requested number of events also when the transcript has damaged lines. The other analysis plugins read more manifests, changelogs, diffs and error formats correctly.
- Tech stack: Poetry dependency tables, Gradle catalogs in any order, Maven properties in artifact ids, all Conan sections, and Git or path sources in Python, Dart and Ruby are read. Packages that pnpm links locally are not looked up in the registry, and an abandoned Composer package is deprecated, not yanked.
- WebUI, VibeUI and Desktop: queued prompts keep the order in which you sent them, also with attachments. A prompt that you remove while its turn starts does not run, and the queue continues after a start that failed.
- WebUI: only a paused goal can be resumed, and two windows that ask for a goal assessment at the same time both get their answer.
- Brain: a failed digest no longer blocks recovery after an outage, circuit breaker settings are checked and applied, and a changed answer no longer changes the cache.
- `/brain`: a ledger that cannot be read is reported as such, `/brain rules clear` with extra words is refused, and questions keep their spacing.
- `/next`, `/plan` and `/fork`: invalid numbers and unknown items give an error instead of a wrong selection.
- `/shadow`: `--reason=` keeps the whole text, and `/shadow model default` follows the leader again.
- Kanban sync: notes keep their author and date on this device, and a description or type that a peer cleared is cleared here too.
- Automation: a GitHub event for a tag no longer matches a branch filter.
- A model answer in a code fence with a space before its label is read as JSON.
- HQ: versions with other labels no longer change the order of releases.

## [1.8.27] — 2026-12-27

### Changed

- Windows: the background services restrict their connection file once instead of twice while you wait for them, and the project glossary (`domain-terms.md`) once instead of on every update. Fewer `icacls` processes start.
- Sign-in: the redirect address you paste is hidden while you type, in the terminal, TUI, WebUI, VibeUI, Desktop and HQ. It holds a one-time code. The steps are clearer, and the sign-in cards fit narrow windows.
- Sign-in in WebUI, VibeUI and Desktop: when WrongStack waits for a pasted address, the attempt ends after ten minutes. Start again for a new link.
- Code map: tabs and layout buttons work with the keyboard and screen readers, small text is larger, and cards in the Relations layout no longer overlap.
- SAGE: the memory library search also finds a memory by its id, summary, tags, and the path, symbol or command it is anchored to. A memory that may never reach the model carries a badge.
- TUI: an idle terminal does less work. Hidden sidebar meters are not measured, unchanged mailbox updates do not redraw, and a Git status refresh checks the repository settings once instead of twice.
- Kanban: the board list is read again only after a board has changed.

### Fixed

- ACP agents on Windows: an agent that was found outside `PATH`, such as Antigravity, now starts as well. A native `.exe` is started directly instead of through `cmd.exe`, and an npm shell script no longer hides the Windows launcher next to it.
- `prompt-firewall`: on a busy computer, secrets in a long conversation are masked as well. A pattern that ran out of time was skipped at once, and the last ones on the list (AWS keys, plain password assignments) were skipped first.
- Running sessions no longer lose their background services because one wrong read of the connection key made WrongStack replace it. The key is read a second time in another way before it counts as damaged.
- WebUI and VibeUI: after a message with large pictures, a window that loses its connection for a moment catches up with the running answer again. The pictures used to push it out of the list of missed updates.
- Windows: a secret file no longer inherits the access that its folder gives to another account, for example a sandbox group.
- Two messages with the same text but different pictures are both answered. A repeated message also runs at once when the previous run stopped at its iteration limit.
- An error message of a failed run is masked before it reaches events and traces.
- A session list without a limit no longer stops at 100 matches, and the replay of a very long session shows it from the beginning.
- SAGE: a memory with an absolute ban stays out of the context after it is restored, and an already deleted memory can still get that ban.
- Sign-in: sending the pasted address twice exchanges the code only once.
- Code map: an index update that arrives during the first load is no longer lost, and a full index run always refreshes the ranking.
- `/codebase-map`: the freshness check counts replaced files and refuses a damaged manifest.
- TUI Kanban: a slow background service no longer collects waiting refreshes.

## [1.8.26] — 2026-12-26

### Added

- `/kanban` also lists SDD and Goal runs that have no board, with their state, progress and what waits for you.
- VibeUI: **Spec runs** lists the running and finished SDD runs of the project, shows their tasks, and lets you accept a task in review or send it back with a note.
- Tech stack: the Trends tab of the WebUI shows dependency health: affected and unchecked dependencies, policy blocks, and what changed with each analysis.
- Tech stack: a project rulebook (`.wrongstack/techstack.rulebook.json`) limits upgrades: bans, pins and deferrals are respected.
- Tech stack: reports name the parents of an indirect dependency, and a parent release that pins a fixed version.

### Changed

- Goal: commits on the Goal branch name the phase, the goal and the finished tasks instead of a random id.
- Tech stack: an upgrade for a vulnerability is suggested only when a published, compatible version covers every reported advisory. Other items ask for your review.
- Tech stack: the inventory of large projects is much faster (10,000 dependencies: 10.7 seconds before, 0.04 seconds now, measured once on Windows).
- Desktop: opening a conversation no longer starts a second engine in the background. An engine is prepared only for a stopped conversation that you open, and waits three minutes instead of twenty.

### Fixed

- SDD: when a failed task is split into smaller ones, its unfinished work is no longer merged into your project.
- SDD: a cancelled task stays cancelled. Retry, delete and split wait until its last step has ended.
- Goal: a phase with a blocked task or a task in review no longer counts as completed.
- Goal: stopping a Goal while it commits no longer lets the merge go on.
- Goal: a check command can no longer get past the list of allowed programs with quotes, or go on in the background with `&`.
- Worktrees: a checkout whose `.git` file leads to another repository is refused, and a leftover checkout with your own branch in it is kept.
- Loom: a check with `onError: fail` stops the run, a cancel right after a pause is honoured, and pruning keeps the child runs of an active run.
- Loom: a run that another process still drives is watched after a restart, not started a second time.
- Goal: two windows that open the same stored Goal at once share one copy of it.
- Browser: the pages of WrongStack are refused under every name of their address, and an aborted start leaves no browser context open.
- WebUI: text and thinking keep their order while an answer streams, and a queued message that is sent again is reported as queued.
- WebUI server: malformed `Host` and `Origin` headers are refused.
- HQ: behind a proxy, a client can no longer claim an HTTPS connection to use the vault, and messages that arrive in pieces are read.
- HQ: an operator who signed in can assign a card again that a person had closed. Without a sign-in, or with an access token, it is still refused.
- MCP: a redirect to another site no longer receives the session id or cookies, and a redirected POST follows the HTTP rules.
- Fleet: the number of running tasks stays right when the start of a task fails, and a run whose last task was replaced ends.
- `/next` no longer offers lines of JSON, code or an acknowledgement as next steps.
- HQ: a refused connection no longer keeps an expired or revoked session alive.
- MCP: removing a server also closes its connection, and refused HTTP answers no longer keep one open.
- `/security scan`: an answer with thousands of brackets no longer stalls the scan, and a cut file no longer ends in half a character.
- Plugins: a package folder whose name starts with two dots is recognised as installed by WrongStack.
- `/security scan`: a secret followed by a comment such as `// test` is reported, and so are secrets with special characters.
- Lint, format and test tools refuse files that lead out of the project through a link.
- Sandbox: `exec` in a container gets its folders without stray quotes, and a command line keeps `$(…)` as text on Linux and macOS.
- Secrets are masked in more places: quoted `Authorization` values, long passwords in URLs, passwords with a quote inside, and `KEY=value` pairs between commas or braces.
- TUI: a paste that is too large ends also when its end marker arrives in two pieces, and 8-bit escape characters are removed from shown text.
- Text shown in a terminal can no longer hide an escape sequence that comes together only after the visible ones are removed.
- LSP: a language server that exits while a message is sent no longer brings the session down, and an edit without a valid position is refused.
- Tech stack: Elixir packages are read only from the dependency lists, and a broken entry in `package.json` or a lock file no longer stops the scan.
- Requirement intake: new suggestions replace the answered ones first, and text with line breaks stays inside its own fact.
- Agent learning: the limit of lessons in one session counts each lesson, not each answer.
- WebUI: two settings changed in the same moment are both saved, the file search ignores upper and lower case, and code pasted after a first line of text is recognised.
- Automatic review: a change inside a multi-line text is reviewed and not taken for a comment, and `echo "run tests"` no longer counts as a check that ran.
- `wstack` mailbox MCP: a second `--token` without a value no longer keeps the earlier token.
- VibeUI: the Loom line above the message box is styled and lined up with it. It was bare text at the edge of the window.
- Sandbox on Windows: a program in a folder with a space starts, and an `&` in its arguments or in a folder name no longer starts a second command.
- HQ: a broken board file is set aside instead of overwritten, and secrets in paths and cookies are removed.
- Kanban: a failed task without a retry limit is no longer shown as "Retry available", and a deleted board takes its events along.
- Providers: Kiro stops retrying when its sign-in cannot be renewed, and a stream that breaks off ends instead of waiting.
- Fleet: a corrected result keeps the cost of its own task; ACP permission checks also read the paths of folders and file lists.
- SAGE: a year in the answer of the model is no longer read as a score.
- Chronicle: secrets in the names of files, symbols and commands are removed.
- Telegram: a request that timed out is not sent a second time.
- Plugins: `auto-doc`, `changelog-writer`, `gitignore-guard` and `template-engine` do not write through links that lead out of the project.
- A broken per-user connection secret is replaced instead of leaving predictable service names.
- Shared records: a note without an id becomes a conflict instead of an error, and an operation that still waits for its parent can arrive twice.
- Code index and mailbox: their services no longer drop every healthy connection when the computer wakes up.
- Code index: cancelling one index run no longer makes search report an error to everyone else.
- Code index: a client that reconnects no longer shows the state of the old connection.
- Tech stack: a check that did not run or failed no longer counts as clean, and an approved upgrade is skipped when the project policy changed after the plan was made.
- ACP: an MCP tool that an external agent reports as a command meets your MCP rules, not the shell rules. A request that claims to be both, or names two different commands, is refused. So is an MCP name that travels with a shell command in any field.
- Automatic review: only a command that really runs a check counts as one. A check named in an argument, a comment or a text does not.
- Desktop: one slow answer of the session host no longer shows an error, and long requests get the time the server allows.
- Desktop: a message box folded by hand stays folded while you type, closing the search returns to the editor, and an empty search result offers to show all sessions.
- MCP servers of WrongStack: an invalid `--port` uses a free port, also after a valid one, and lists with gaps are refused.
- Requirement intake MCP: a second `--token` without a value no longer keeps the earlier token.
- SAGE MCP: proposals outside the allowed actions and scopes are refused also when a client skips the validation.
- Kanban MCP: a watch always ends cleanly, and an invalid limit uses the default.

## [1.8.25] — 2026-12-26

### Added

- Goal: `/goal review` shows what a finished Goal changed, and `/goal merge` squashes it into its base branch. The combined result is checked in a separate checkout first, so your folder changes only when it passes. A merge asks for a key press at the terminal, so a command that the agent suggests cannot start it. `/worktree merge` and the Worktrees panel refuse a Goal branch.
- Goal: the WebUI and Desktop show what a finished Goal changed, with **Review changes**, and merge it when you select **Merge**.
- Goal: `/goal pr` publishes a finished Goal as a GitHub pull request. You see the remote, the commit and the whole text first; nothing is sent until you confirm with a key.
- The SDD board in the WebUI and the Desktop app, and a run's Kanban board, show why a task waits for review and let you accept it or send it back with a note, also after the run ended. `Run again` starts a run for the tasks that are left. The TUI board lists these tasks with the commands. The board no longer shows them as pending.
- `/sdd return <N> :: <what to change>` sends a reviewed task back; your note goes to the next attempt.
- Goal: `WRONGSTACK_GOAL_TEST_CMD` sets a shorter test command for the final check, for repositories whose full test run takes too long.
- Goal: when the final check fails, an agent gets up to two turns to repair it in a separate checkout. The repair joins the Goal only after the same check passes. Before, one failing test ended the whole Goal.
- A specification interview started from a requirement gets everything collected in it: goal, expected outcome, scope, users, constraints, context and priority. WebUI and Desktop passed on the request text only, and the terminal had no way to do it: use `/sdd new --from <id>`, which `/intake` now prints.
- The memory log (`heap.jsonl`) also records the memory of the Kanban service.

### Changed

- Goal: the final check also runs your project's tests, in the terminal, the WebUI and Desktop. It stopped at typecheck and lint, so a Goal that broke the tests ended as completed. A Goal without tests, or whose tests need more than 10 minutes, still completes and says that no tests ran.
- SDD: a command marked in an acceptance criterion (`$ npm test`, `run: …`, `verify: …`) now runs as part of the check by default, with the permissions of the worker. `WRONGSTACK_SDD_VERIFY_FROM_ACCEPTANCE=0` turns it off.
- Terminal `/sdd`: a task the agent reports as finished waits in review instead of counting as done. The next tasks go on. Accept with `/sdd done <N>`, or `/sdd done all` for every reviewed task.
- Desktop: a new SDD run or Goal works in Git worktrees by default, as in the WebUI and the CLI. The box was off, so SDD tasks changed your folder directly unless you switched it on.
- SDD and Goal: when git cannot give a task its own worktree (git not found, a damaged repository, no commit yet), the run does not start and says why. The tasks changed your folder directly before, without commits, and the run still reported success. A single task that gets no worktree fails instead. In a folder without git, `/sdd parallel` and `/goal start` say that your files change directly.
- `/security scan` reads more than the first 2000 characters of each file: 20,000, or 400,000 with `--depth deep`, so a scan can use more tokens. The report lists what was not fully read.
- A mistyped launch flag stops with a suggestion. `wstack --restrictd "fix it"` dropped the task and started without the restriction. Other unknown flags are reported.
- A mistyped command such as `wstack confg` is no longer sent to the model as a task.
- Security: with a local address allowed, the browser of an agent could open your WebUI and press its buttons, also the ones that approve the agent's work. The browser, `fetch` and `read_url_content` now refuse WebUI, VibeUI and HQ (over HTTP), whatever is allowed. Your own local servers stay reachable.

### Fixed

- WebUI, VibeUI and Desktop: a message sent just as an answer ends, or from a window that does not know a run has started, is no longer refused with "Agent is already processing a request". It waits and runs next. VibeUI also shows messages that another window queued. A message that starts a new topic, or meets a run started elsewhere, is still refused; its text is kept.
- WebUI, VibeUI and Desktop: a queued message stays yours after a reload. The chat showed "Runtime context updated" in its place. Messages queued before this version keep the old text.
- VibeUI: after a reconnect it no longer says "Session is already active" in place of a notice you may still need.
- WebUI, VibeUI and Desktop: a message written in one window of a chat now appears in its other windows, also after a lost connection. They showed only the answer before.
- Worktrees: a test or a command of the model that removes or rewrites the `.git` file of its worktree no longer makes WrongStack commit, switch or discard your unsaved work in the project itself. Git runs in a worktree only while it is still the one that was made for the task. A merge that changes nothing is not checked twice, unless a commit hook rewrote the files after the check.
- Worktrees: cleanup also collects the temporary merge folder that a killed run left behind, unless someone worked in it.
- SDD: in an npm, yarn or bun workspace, tasks are checked with their own packages. The check used the packages of the main checkout, so it passed when the task had broken a shared library.
- SDD: a verification command no longer receives your API keys and other credentials.
- SDD: a task whose packages are installed in its own worktree no longer fails when it is merged. The merged result was checked in a temporary folder without them.
- Kanban: reading a board no longer fails when the Kanban service stops, crashes or is updated at that moment. The read is sent once more. A change that may already be stored is never sent twice.
- Kanban: an "out of memory" or "disk I/O error" now says how much memory the Kanban service used, how long it ran and how large its database is.
- Kanban: sessions keep their board connection when the computer wakes from sleep. The Kanban service counted the sleep as silence and dropped every client, and requests that were waiting failed with "timed out".
- SDD: tasks that finish at the same time are merged one after the other. Only the first was accepted before; the finished work of the others was thrown away and done again by the model, or failed. If someone else commits to the branch meanwhile, only the merge and its check repeat.
- Windows: `pnpm`, and any other `.cmd` program that looks for files next to itself, starts when it is called by name. MCP servers, hooks, language servers and the dependency audit that use it failed with "The system cannot find the path specified".
- SDD: when the acceptance judge gives no clear answer or cannot be reached, the task keeps its work and waits for your review. It failed and lost the work, or passed because a command written by the model had passed. A run in which only reviews are left ends as `review`, not as `failed`.
- Kanban: cards of a session show when they last changed. They were dated 1970, two of five cards in a real project. Existing cards of a session you resume are corrected.
- SDD: the acceptance check of a parallel run compares the criteria with the files the task really changed. It read only the worker's own report, so a task could pass on a claim. A task that alone covers a requirement now gets its criteria; most planned tasks had none and were not checked at all.
- Loom: `issue-to-pr` starts only when the working tree has no uncommitted changes, and names the files otherwise. It committed all of them, also unfinished work and files such as `.env.local`, and they could reach the pull request.
- Telegram: the "Session ended" notification arrives when you close WrongStack. The connection was closed before it was sent.
- Telegram: a photo, file or voice message no longer disappears without a word. The agent gets its caption and a note that it cannot open the attachment.
- Telegram: when a message is cut because it is too long, the agent is told and can send the rest. Editing an unread message replaces it. An approval you give in Telegram is no longer reported back as a long tool.
- VibeUI notices a connection that went silent, for example after sleep, and reconnects. Before, it could stay on the dead connection for minutes.
- VibeUI no longer sends the next queued message into a run that is still going after a reconnect, where it was refused and lost. A refused message goes back to the input.
- WebUI and VibeUI keep text written before the conversation has loaded.
- A message written in WebUI or VibeUI while the connection was dead, also one for the queue, is no longer lost: it is sent again after the reconnect, and runs once. If the server was restarted, or more than two minutes passed, the text and its images go back to the input with a notice.
- Chronicle totals include the model calls, tokens and tool calls of subagents. They counted the leader only, which left out half of the calls in a project that works with agents. Without a filter, days recorded before this version keep their old totals.
- Chronicle shows the real 95th percentile of model call times. Without a filter it showed the longest call, up to eight times as much.
- A filtered Chronicle view opens much faster: a day of 40,000 events took 17 seconds, now about one.
- VibeUI shows an approval or question that is still open again after a reconnect. It disappeared, and the run waited for an answer nobody could give.
- WebUI notices a connection that died without closing, for example after sleep, and reconnects within about 80 seconds.
- WebUI keeps trying to reconnect after a long outage, and does so at once when the computer is online again or the tab is opened. It gave up after ten attempts.
- WebUI reads the settings again after a reconnect. A change made in another window during the outage was not shown.
- WebUI closes approvals and questions of a server that was restarted. Such a question could not even be cancelled.
- Stopping one conversation no longer closes the browser of another conversation in the same project, and neither sees the other's browser.
- The agent's browser follows a link that opens a new tab, and `browser_close` with `tab: true` goes back. The click answered "ok" and the agent stayed on the old page.
- Browser actions report the dialogs, uncaught errors and downloads they caused. A "Delete?" question got Cancel without a word.
- A request that the browser's network policy refused is listed once, and other failed requests say why they failed.
- Code search finds the methods, docstrings and references in Python files when Python is not installed. It listed top-level names only.
- Code search has doc comments and complete signatures for Go files when Go is not installed or too slow to answer.
- `/techstack` names the advisories of a vulnerable package, with their real severity. Every one was reported as "high" without a name.
- `/techstack` says so when security advisories could not be checked. Such packages looked clean.
- `/security scan` no longer reports "no issues" when the model's answer was cut off, had no list, or failed. The report names those files.
- `/security scan` masks the secrets it recognises before it sends files such as `.env` and `.npmrc` to the model.
- Loom: a cron trigger no longer starts a new run while the previous one waits for an approval, unless it sets `overlap: allow`.
- Loom: a run answered in another process still gets its next approval timeout, and is taken over if that process dies.
- Loom: a trigger that is armed again no longer fires at once for the time it was disarmed.
- Loom on Windows: saving a run no longer fails while the WebUI reads it.
- Loom: a webhook request that is cut off no longer reports an internal error or keeps `loom serve` from stopping.
- Loom: file triggers ignore `node_modules` inside workspace packages.
- Kanban checks no longer count files outside the project as deleted when the project is a subfolder of its repository. A `git_diff` check could pass without any work.
- A System One check sees committed work and new files, and ignores changes from before the task started.
- `wstack acp doctor` reports a configured command that does not exist.
- The suggested Amp install includes the `amp-acp` command.
- The Connections panel fits an 80-column terminal, with its header and the restart prompt visible.
- Memory search finds text inside a word, and Chinese and Japanese text anywhere in a sentence. It only found the start of a word.
- Kanban `git_diff` and file checks work in a project whose git ignores an existing `.temp_files` folder. They could never pass there.
- Reordering a Kanban card within its column keeps its status. It unblocked blocked cards and brought archived ones back. Saving a Backlog card unchanged no longer moves it to To Do.
- Recovering stale Kanban assignments leaves accepted cards on managed boards and archived cards alone. It erased the completion date and the result.
- A Kanban card cannot become its own child, directly or through its children, when it is edited or created. Such a card could never be done.
- A Kanban metric check fails when a value is not set, is not a number, or the direction is unknown. Such a metric could pass.
- Kanban queue health no longer counts an accepted card on a managed board as running or queued because of a leftover assignment.
- Vector memory search uses the new text of a memory after maintenance merges duplicates into it. It kept the old text until the next daily sync.
- Kanban: a card you mark Done stays done on a plain board, also while its worker is still running. It went back to the queue, and a second worker could take it. The worker is told to stop.
- Kanban: a metric you set to `waived` no longer fails the metric check. A metric waived by an agent still counts.
- Kanban: only a person can waive a contract map node. An agent could waive its own obligation.
- `/kanban task metric add|set` and `/kanban task check add` work as the help describes them. They only answered with their usage line.
- Kanban: an agent cannot assign a card again that you marked Done, and a worker the Director started for it is stopped.
- Kanban: a worker you started from the WebUI stops within about ten seconds when you mark its card Done or the card goes to another worker. It went on working, and its result was dropped.
- Goal: the WebUI and Desktop use `WRONGSTACK_GOAL_VERIFY_CMD` and `tools.exec.deny` for these checks too. Only the terminal read them, and it stopped your command after 30 seconds.
- Goal: in a repository with workspace packages, the final check no longer passes on the packages of your main checkout when the Goal broke its own. The checks now see the packages of the Goal; when something is not installed or not built there, the result says so.
- Goal: checks of pnpm projects start on Windows. They failed with "cannot find the path" on every phase, whatever the code.
- Goal and worktrees: starting WrongStack from a git hook or `git rebase --exec` no longer makes work in a separate checkout change your own repository. It could drop your staged changes.
- TUI: when a Goal ends, the conversation says so and names the command that shows the result, or why it failed. Only a small panel changed before.
- SDD: a session is finished once `/sdd parallel` has completed every task. It stayed in "Task Review" at 100% and asked for `/sdd approve`.
- HQ: an SDD run no longer writes "Invalid kanban board id" to the log on every change.
- SDD: every worker and its reviewer now see what the whole work is for: the request with its goal, constraints and scope, its requirement id, and the overview of the specification. A constraint that the planner left out of a task was lost before. The reviewer still judges only the criteria of the task; if a stated constraint seems broken, the task waits for your review.
- WebUI and Desktop: before an SDD run starts in a folder without a git repository, the form says that the tasks change your files directly and commit nothing.
- SDD: a check command that was refused, was cut off or cannot fail (`true`, `echo`) no longer counts as passed.

## [1.8.24] — 2026-12-24

### Changed

- GitHub automation: a comment, review, issue or pull request starts a run only when its author owns the repository, is a member of its organization or is a collaborator. Anyone can write on a public repository, and the text becomes part of the agent's task. Add `--any-author`, or turn on the option in the automation view of WebUI or Desktop, to accept everyone.

### Fixed

- HQ names a worktree's project after its main checkout instead of the worktree folder.
- Read-only and plan mode refuse MCP tools that insert, execute, drop, push or merge. Tools with a parameter such as `offset` or `input` no longer count as writing.
- Codex models may think for up to four minutes without sending data. They were cut off after 60 seconds and started again, up to four times. A value that you set for the stream timeout still applies.
- The Kanban task manager uses the provider and model of its conversation. It combined the default provider with the conversation's model, so every review failed when the two differed.
- A Codex run no longer ends with "websocket connection limit reached (60 minutes)": the connection is replaced in time, and a response that is cut off is tried again.
- On Windows, `exec` and the test, lint and install tools accept arguments with `|`, `<`, `>`, quotes, `%` and `^` for programs installed by npm, pnpm or Bun, such as a test name filter. They used to be refused.
- A helper agent that sends the same final report again ends with it, instead of repeating it up to the loop limit.
- Questions to the user, Loom launch reviews, `telegram_approve` and tools that wait for helper agents no longer fail after five minutes. They wait for the answer, or until you stop the run.
- A question or confirmation that waits for you is shown again after you reload WebUI, VibeUI or Desktop, or open another window. A reload lost the question, and VibeUI also lost the confirmation.
- `Stop` hooks also run after a turn that you interrupt, as documented. This includes the session recap and desktop notifications.
- Shell commands that end a process no longer fail with "Failed to acquire lock after 5000ms" on a busy disk.
- `read`, `write`, `edit`, `skill` and the memory tools have 30 seconds instead of 2 to 5. A slow disk ended a write while it was being made.
- Tool scripts that a model starts side by side run one after the other. The second was refused as a script inside a script.
- The loop breaker no longer runs Git after every edit. On a busy machine each edit waited two seconds and the check did not run.
- An MCP server that does not start is reported with its exit code and its last output, for example a missing setting, instead of "stdin not writable". Started servers have 30 seconds instead of 10.
- MCP: sessions no longer lock the task journal every five seconds, which logged "MCP task recovery journal is unavailable" on a busy disk.
- A goal phase with failed tasks never counts as complete. With `stopOnFailure: false` it was merged, and phases that depend on it started.
- Memory keeps a corrected number. Remembering "retried at most 5 times" next to "retried at most 3 times" kept the old text and reported success; they are now separate memories.
- Memory search in the WebUI finds the memories that contain a text such as "C++" or a single letter. It listed every memory.
- Recovering a deleted memory that was learned again returns the active copy instead of creating a second one.
- Kanban: a heartbeat without a new expiry renews the lease, so a working agent no longer loses its card when the first lease runs out.
- Kanban: the `file_matches` check searches files larger than 64k characters to the end instead of reporting a later match as missing.
- Kanban: checking a card whose tests run longer than 30 seconds no longer fails with "Request domainCall timed out".
- Two goals that merge at the same moment wait for each other. On a slow machine the second failed with "Timed out waiting for file lock" after five seconds.
- When `/sdd` builds its own task list, the tests and documentation tasks wait for the implementation, and a requirement waits for the ones that block it.
- A goal phase or SDD task whose commit fails names the real cause, such as a rejected pre-commit hook, and where its work is kept. It reported uncommitted changes or a merge conflict.
- Telegram stays on when the network drops at startup, and connects once it is back. It was off for the whole session and blamed the bot token.
- HQ refuses a message with a blank or invalid recipient. A blank one was accepted and reached nobody.
- Sessions with `auditLevel: "minimal"` show their number of tool calls instead of 0.
- Local GGUF models found in two folders, or in two Hugging Face snapshots, show the size and part count of one copy.
- `wstack automation`: `--exclude-bots=true` and `--exclude-drafts=true` switch the condition on; both were ignored in that spelling.
- `grep` searches every path of a list such as `src,tests` or `src tests`.
- The log says why a tool failed, for example "file not found", instead of only an error code.
- The log no longer reports provider errors as failures of an extension, and `prompt-firewall` logs a finding once instead of on every request.
- `/system-prompt` says which surfaces use the saved prompt, and that a terminal launch starts with Quick unless you pass `--host-profile`.
- `/worktree` without arguments opens the worktree panel in the TUI.
- `wstack sessions` and `wstack modeldiag` fail with exit code 1 on an action that does not exist, instead of printing the default output.
- `wstack export --out` prints a normal error when the file cannot be written.
- `wstack sessions`, `projects` and `usage` print JSON with `--json`. `doctor`, `providers`, `plugin`, `config history` and `sessions fork|move|fleet` refuse the flag with exit code 1 instead of ignoring it.
- Opening several TUI panels no longer logs an event listener leak warning.
- HQ says that an account sign-in has ended when it expires or HQ restarts, and you can close it. The page waited forever.
- HQ loads the "Add provider" list again when you return to the tab after a failed load.
- Desktop: continuation limits that you type for one goal no longer change the saved budget of the next goal.
- Desktop: Project Sync shows only the error when it cannot read its status. It said that no private repository was connected.
- Desktop: Project Sync, Kanban Companion, the background engines and the agent sign-in notice are translated into all nine languages.
- The project sync runner is shown as running after an earlier one crashed.
- Opening a saved conversation in WebUI or Desktop no longer makes its model the default for new conversations.
- The WebUI removes a key, description, command or URL that you clear while editing an MCP server. It stayed in the settings.
- After the active account is deleted, its provider stays blocked until the account returns. Any settings change rebuilt it without credentials.
- Code search keeps working when the index server answers late at startup, and the first indexing run tries again.
- `wstack --json-schema` and Loom steps that ask for JSON accept an answer that ends with the end-of-turn marker WrongStack itself asks for. A valid answer was refused, which could stop a whole pipeline.
- `codebase-read-symbol` and `codebase-ast-replace` find symbols in Kotlin files. For languages without a parser, such as Lua or Dart, they say that the language is not supported.
- On Windows, the sign-in window of an ACP agent starts when the path of the agent contains a space.
- Loom looks for the CLI again after it was not found once, without a restart of the app.
- Desktop shows interrupted tool calls, and calls without output, by name and in their place in the fleet activity and office views.
- An empty session that another window already deleted is no longer logged as an error.
- WebUI and Desktop show messages whose tool data uses the keys `constructor` or `prototype`; the whole message was dropped.

## [1.8.23] — 2026-12-23

### Changed

- New profiles start with YOLO and automatic continuation off: WrongStack asks before commands and file writes, and waits for you after each turn. Both used to be on. Choices already saved in a profile stay as they are; a profile that never saved one gets the new default. Turn them on with `--yolo` and `--autonomy`, at the launch questions, or in Settings.
- Desktop settings now include a plain-language guide.
- The CLI, TUI, WebUI and Desktop warn when a session cannot be saved, also when that ends the run (a full disk, for example), and say when saving works again.

### Fixed

- The TUI can add a line to a message in every terminal: end the line with `\` and press Enter. Alt+Enter does the same where the terminal passes it on; many terminals send Shift+Enter as plain Enter, which sent the unfinished message.
- HQ shows a Git worktree under the project of its main checkout, also when the worktree carries a project ID of its own.
- The TUI starts with the saved refine countdown, multi-diff summary limit and refine language. The countdown was always 3 s, and changing any other setting wrote that 3 over the saved value. After a profile switch or a settings reset it now follows the current settings, instead of writing the old countdown into the new profile.
- TUI: resuming, forking and switching project can no longer start twice from quick key presses, and a resume that was replaced by another no longer ends the terminal.
- `wstack bench run --resume` refuses a run whose model list or number of planned attempts changed.

## [1.8.22] — 2026-12-23

### Added

- TUI: PgUp/PgDn and Home/End move through Settings.

### Changed

- TUI: bare `/todos`, `/plan`, `/queue`, `/ps`, `/goal` and `/fleet` open their panel; `/todos show`, `/plan show`, `/queue list`, `/ps list`, `/goal status` and `/fleet status` print text.
- TUI: below 100 columns the right sidebar opens only for a panel placed in it, so the chat keeps the full width.
- TUI: the todo list is called Todos everywhere; it was also shown as Tasks, Missions and Mission queue.
- TUI: switching to another project, with `/project switch` or the project picker, closes this session and opens a clean WrongStack there in the same terminal. `/project switch` used to start a second one that shared the keyboard with the first. Bare `/project` opens the picker.
- Settings that nothing read are gone: `hints`, `tools.sessionTimeoutMs`, `log.file`, `Sage.storage.projectLocal`, `Sage.embeddings`, `autonomy.notices`, `update.channel`, and options of the cost-tracker, file-watcher, semver-bump, shell-check and template-engine plugins. Configs that still hold them keep loading.
- `tools.autoThin`, `/tool autothin` and `/settings autothin*` are gone: no host passed them usage data, so they never found a tool to disable. Configs that still hold the setting load as before, and tools you disabled yourself are unaffected. The `tool.thinned` event, the auto-thin methods of `ToolRegistry`, the core usage-source exports, `AutoThinConfig` and `ChronicleMetricsStore.underusedTools()` are gone too.
- TUI: a terminal started by Agora stays in its project. Opening another project or worktree there is refused; start a new agent from Agora instead.
- Resuming a session of another git worktree opens it in a clean process there, so config, hooks, memory and skills are that worktree's.

### Fixed

- TUI: a provider error shows one card instead of two, and a failed run no longer says "Failed [warning]".
- TUI: a notice appears when an MCP server is down for good and when it is back, and for a server's own warnings and errors; none of these were shown before. Progress ticks and routine logs stay out of the chat.
- Agora: a report the host refuses is written once per reason to the log file; it was dropped without a trace.
- TUI: a project opened from the picker runs with its own settings, permission rules, hooks, MCP servers, memory and skills; those of the first project stayed in force. A switch is refused while the agent, a subagent or an autonomy engine works.
- TUI: opening another project from the live sessions panel (F10) shows it; it was started without a screen.
- MCP: a failed call shows the error code and details of the server; it could read only "Error: error".
- A shortened tool result says how many bytes and lines are missing.
- The `skill` tool gives the registered name of the MCP tools a skill mentions instead of calling them unregistered.
- Context thresholds that are only the shipped defaults no longer override the frugal and deep context modes.
- Tool result mode, the `pdf` capability of a custom model, per-role stream timeouts and the saved read and multi-diff display preferences take effect after a restart.
- Saved circuit breaker settings apply at startup on every surface, WebUI and Desktop honour `tools.autoExtendLimit`, and the reasoning summary setting reaches WebUI, ACP and subagent requests.
- `autonomy.inputHistory.enabled: false` keeps TUI prompts off disk, and `maxEntries` applies; both were ignored.
- `indexing.concepts` `concurrency`, `maxFiles` and `subsystems` apply to `/codebase-map --enrich`, and the stream timeouts of a role apply in WebUI SDD and Kanban workers.
- Skills that name or require an MCP or plugin tool are no longer left out of the system prompt and of subagents while that tool is registered.
- TUI: a project opened from a running session keeps the launch flags that narrow the run, such as `--only-tools`, `--disallowed-tools`, `--no-hooks` and `--no-yolo`. Approvals such as `--yolo` and `--allowed-tools` stay with the first project.
- TUI: a project that fails to open prints the command that takes you back.
- TUI: leaving records the end of the session again, so the next start no longer says the session never closed its log; results of reviews that finish late are kept too.
- A second worktree of a project, a project whose `.wrongstack/project.json` was removed, and a project after `wstack project rekey` start again instead of stopping with "Project state identity mismatch". Worktrees now share the main checkout's project ID, and a removed file gets the same ID back.
- A project starts again when the worktree whose project ID was recorded for it has since been removed. The main checkout's ID replaces that record, and the start prints both IDs.

## [1.8.21] — 2026-12-22

### Changed

- The launch menu highlights the surface you used last and offers its last port, so Enter starts it again. It now waits for you: the 8-second countdown is gone.
- TUI: in the approval prompt YOLO mode is now `o`, then `y`. Capital `Y` used to turn it on, so Caps Lock could do that by accident; it now only shows a hint. The buttons say that `n` lasts for the session and `d` saves a rule.
- TUI: chat cards say things in words. Memory lines show the kind and a short id instead of the full id and scores (copying still gives the full id), and a repeated or empty read no longer prints `total_lines=… encoding=…`.
- TUI: while the chat is scrolled up, the composer's frame says so and names the key that returns to the latest message: `End` with an empty draft, `Ctrl+End` with text.
- TUI: without a chosen theme the colors stay on the default palette. They used to change at random at every start and every 15 minutes; `/theme random` turns that on, and an explicit `random` setting keeps working.
- ACP: `usage_update` carries the running cost of the session, subagents included. It is left out when a call had no known price, and for a reloaded or forked session, whose earlier turns were not counted.

### Added

- TUI: `/theme github-light`, the first theme for terminals with a light background. The random rotation never picks it.

### Fixed

- Desktop: the background session host ends itself a minute after the last window, terminal and engine are gone. Each Desktop update used to leave one running until the machine restarted.
- A full disk or another failed session write no longer breaks the running turn with `undefined is not an object (evaluating 'this.log')`; the failure is logged as a warning and the turn goes on.
- ACP: when a conversation cannot be saved, the agent says so once in the chat and on stderr. It used to answer normally, and the last turn was missing after a restart.
- YOLO turned off with `--no-yolo`, `"yolo": false` or the terminal's launch question now also holds in WebUI and Desktop tabs. They ignored it and ran tools without asking. `autonomy.yolo` and `yolo` now always agree, in the terminal too: if only one of them is off, YOLO is off, and a saved YOLO+ ends with it.
- TUI in Agora: while a submitted prompt is being rewritten, the agent is reported as working, and as blocked when the rewrite failed and waits for your choice. It used to look idle.
- TUI: `/resume <session-id>` resumes that session, with or without the date folder. It used to print the session list and say nothing about the id. An unknown `/sessions` argument is now named instead of answered with the list. (#491)
- TUI: after `/new`, the session you left can be resumed again. It stayed marked as open in this TUI, and the new session was not marked as open at all.
- TUI: with the SDD board open, typing a prompt that starts with `c`, `z` or `x` no longer answers its own confirmation. In `copy`, the `c` opened the question and the `y` accepted it.

## [1.8.20] — 2026-12-22

### Changed

- Agora: a connected `agora-mesh` server no longer blocks edit and shell tools until a card is claimed. The `agora_work` card workflow is now opt-in with `mesh.sharedWork: true` in your own config.
- TUI: the agent swarm panel opens only while a subagent runs or a collab session is active. Its progress bar, which did not measure progress, is gone.
- Opening the TUI, WebUI or Desktop no longer starts every installed ACP agent, or downloads `npx` adapters for them. An agent's models and modes are read when you select it, so the first selection takes longer. The agent that leads the session is still read at launch.
- The launch menu no longer appears when a flag already says what to run: `--tui`, `--no-tui`, `--resume`, `--continue`, `--recover`, `--goal` or `--ask`.
- TUI: on the SDD board, `c`, `z` and `x` ask for confirmation before they clean up, roll back or destroy.

### Fixed

- Security: Chimera and Tribunal reviews no longer read changed files through symbolic links. A repository could use one to send a private file to the review model.
- Security: `parse5` moves to 8.1.1 for a denial-of-service advisory (GHSA-wp8c-jm64-5g84).
- `/review` starts a review again. With the Chimera plugin enabled it only printed the findings help, which is now `/review help`.
- TUI: opening a panel no longer draws one broken frame with the chat showing through it.
- Agora: unread direct mail starts a turn in an idle host run. The count Agora sends was read as "not direct".
- Agora: the project leader is found in `team_status`, also on another machine.
- Agora: a mesh connection that was given up on is tried again when a turn starts, and at growing intervals while idle.
- Agora mail notices name the full inbox tool, and `tool_use` names the full MCP tool when it is called with a bare name.
- TUI: a message sent with Queue or By the way after the run had already ended is sent as a turn. It used to wait until the next message.
- TUI: Esc closes the slash menu and it stays closed until the draft changes. F-key panels no longer open beside it.
- TUI: the first Ctrl+C stops a run even when a picker or the slash menu is open.
- TUI: `console.log` output from background work no longer draws over the screen.
- A new session is no longer reported as a damaged catalog row before its first message.
- TUI: token and memory counts just under a unit boundary read `1.0M` instead of `1000k`.
- Project sync: a board edit from another device keeps this device's board policy, tags, column colors and WIP limits, and clears descriptions removed there. A card edited there after its board was deleted here is held for review instead of blocking the sync.

## [1.8.19] — 2026-12-21

### Changed

- Project databases move from `~/.wrongstack/projects/<slug>/` to `.wrongstack/state/` on the first start. The move waits while older clients run or Git does not ignore the directory; originals stay in home for rollback.
- Model picks in the TUI, WebUI and Desktop apply at once, and a slower earlier pick no longer overwrites a later one.

### Added

- Opt-in encrypted sync of SAGE memories and project Kanban boards between machines through a private GitHub repository, with Desktop Settings → Project Sync.
- Agora host protocol 3: answer TUI approvals and questions from Agora. Agora also receives failed turns, stop signals and new sessions.

### Fixed

- Desktop reuses host connections, so heavy terminal output no longer exhausts Windows ports (`os error 10048`).
- WrongForge and ACP leaders keep streaming when the catalog has no entry for their model.
- Git calls made during the project data move no longer inherit provider keys or the vault passphrase.

## [1.8.18] — 2026-12-20

### Fixed

- MCP clients negotiate the 2025 handshake revisions and refresh connected servers without restarting them. Failed listings no longer replace a complete catalog.
- MCP settings preserve arguments containing spaces and show the difference between cached, registered and model-visible tools.
- Agora host mode requires `--from-agora`. Child processes no longer inherit the host reporting credentials.

### Added

- MCP progress, logs, catalog updates and connection recovery notices in the terminal and WebUI.
- Local image paths in TUI prompts, including quoted paths with spaces.

## [1.8.17] — 2026-12-19

### Added

- `wstack chronicle evidence <session-id>` reports local session evidence as JSON without starting Chronicle or exposing conversation text. Missing records mean unknown usage, not zero.
- Leaders can request confirmation to save a reusable project role with `create_specialist`.

### Removed

- The built-in `dead-code-scan` and `dead-code-fix` tools. Check saved workflows before upgrading.

See the [1.8.17 release notes](docs/releases/1.8.17.md) for examples and compatibility details.

## [1.8.16] — 2026-12-18

`wstack --from-agora` runs WrongStack as an Agora host that reports its own
state and wakes on new mail. Tool calls can be recorded to a tamper-evident
audit log (`session.toolAudit`), and `wstack audit` lists calls the log is
missing. The opt-in sqlite-inspector plugin reads SQLite files without changing
them. `AI!` and `AI?` comments in watched files reach the leader, and skill
commands accept `--check` and `--dry-run`. Bundled MCP presets run pinned
versions and recommend the vendors' own servers. Mailbox requests are offered
again until a turn handles them. See the
[full release notes](docs/releases/1.8.16.md).

## [1.8.15] — 2026-12-16

Following up on a Chimera review is always manual: one **Follow up** button
sends a single prompt to the reviewed session, and `autoFix` is now a legacy
setting. Desktop opens its window while the session host is still starting,
and its model picker filters again after a profile reset. See the
[full release notes](docs/releases/1.8.15.md).

## [1.8.14] — 2026-12-15

The agent can find, explain, run and report on Loom workflows from chat,
asking before every start, and `wstack loom run` accepts time and cost limits.
In the CLI and standalone WebUI the agent can read and apply supported
settings after confirmation. Accepted architecture decisions are rechecked
before a run reports success, Goal limits survive a resume, and worktree
merges are tested in a separate checkout before your branch moves. See the
[full release notes](docs/releases/1.8.14.md).

## [1.8.13] — 2026-12-14

OpenCode Go discovers its chat models again, workers get their tools on the
first request, and Kanban keeps the selected board after a reconnect.
WrongForge pauses at the leader step limit (`providers.wrongforge.maxSteps`,
default 150) instead of retrying the turn. See the
[full release notes](docs/releases/1.8.13.md).

## [1.8.12] — 2026-12-14

Maintenance release: version metadata only, with no changes to features or
commands. See the [release notes](docs/releases/1.8.12.md).

## [1.8.11] — 2026-12-13

Desktop ties confirmations to the session and project where you gave them.
WebUI keeps a tab with unsaved edits selected when its file fails to load, and
servers from `--mcp-config` keep their tool visibility across restarts.
Revising a spec invalidates the old task graph and plan. See the
[full release notes](docs/releases/1.8.11.md).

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
