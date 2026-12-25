# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

[Browse older releases](docs/changelog/README.md)

## [Unreleased]

### Fixed

- WebUI, VibeUI and Desktop: a message sent just as an answer ends, or from a window that does not know a run has started, is no longer refused with "Agent is already processing a request". It waits and runs next. VibeUI also shows messages that another window queued.
- WebUI, VibeUI and Desktop: a queued message stays yours after a reload. The chat showed "Runtime context updated" in its place.
- VibeUI: after a reconnect it no longer says "Session is already active" in place of a notice you may still need.
- WebUI, VibeUI and Desktop: a message written in one window of a chat now appears in its other windows, also after a lost connection. They showed only the answer before.
- Worktrees: a test or a command of the model that removes or rewrites the `.git` file of its worktree no longer makes WrongStack commit, switch or discard your unsaved work in the project itself. Git runs in a worktree only while it is still the one that was made for the task. A merge is also checked again when a commit hook rewrote the files after they were checked.
- Security: with a local address allowed, the browser of an agent could open your WebUI and press its buttons, also the ones that approve the agent's work. The browser, `fetch` and `read_url_content` now refuse WebUI, VibeUI and HQ (over HTTP), whatever is allowed. Your own local servers stay reachable.
- Worktrees: cleanup also collects the temporary merge folder that a killed run left behind, unless someone worked in it.
- SDD: in an npm, yarn or bun workspace, tasks are checked with their own packages. The check used the packages of the main checkout, so it passed when the task had broken a shared library.
- SDD: a verification command no longer receives your API keys and other credentials.
- SDD: a task whose packages are installed in its own worktree no longer fails when it is merged. The merged result was checked in a temporary folder without them. A merge that changes nothing is not checked twice.
- Kanban: reading a board no longer fails when the Kanban service stops, crashes or is updated at that moment. The read is sent once more. A change that may already be stored is never sent twice.
- Kanban: an "out of memory" or "disk I/O error" now says how much memory the Kanban service used, how long it ran and how large its database is.
- The memory log (`heap.jsonl`) also records the memory of the Kanban service.
- Kanban: sessions keep their board connection when the computer wakes from sleep. The Kanban service counted the sleep as silence and dropped every client, and requests that were waiting failed with "timed out".
- SDD: tasks that finish at the same time are merged one after the other. Only the first was accepted before; the finished work of the others was thrown away and done again by the model, or failed. If someone else commits to the branch meanwhile, only the merge and its check repeat.
- Windows: `pnpm`, and any other `.cmd` program that looks for files next to itself, starts when it is called by name. MCP servers, hooks, language servers and the dependency audit that use it failed with "The system cannot find the path specified".
- SDD: when the acceptance judge gives no clear answer or cannot be reached, the task keeps its work and waits for your review. It failed and lost the work, or passed because a command written by the model had passed. A run in which only reviews are left ends as `review`, not as `failed`.
- The SDD board in the WebUI and the Desktop app, and a run's Kanban board, show why a task waits for review and let you accept it or send it back with a note, also after the run ended. `Run again` starts a run for the tasks that are left. The TUI board lists these tasks with the commands.
- The Kanban board of an SDD run no longer shows a task in review as pending.
- `/sdd return <N> :: <what to change>` sends a reviewed task back; your note goes to the next attempt.
- Kanban: cards of a session show when they last changed. They were dated 1970, two of five cards in a real project. Existing cards of a session you resume are corrected.
- SDD: the acceptance check of a parallel run compares the criteria with the files the task really changed. It read only the worker's own report, so a task could pass on a claim. A task that alone covers a requirement now gets its criteria; most planned tasks had none and were not checked at all.
- SDD: a command marked in an acceptance criterion (`$ npm test`, `run: …`, `verify: …`) now runs as part of the check by default, with the permissions of the worker. `WRONGSTACK_SDD_VERIFY_FROM_ACCEPTANCE=0` turns it off.
- Terminal `/sdd`: a task the agent reports as finished waits in review instead of counting as done. The next tasks go on. Accept with `/sdd done <N>`, or `/sdd done all` for every reviewed task.
- A specification interview started from a requirement gets everything collected in it: goal, expected outcome, scope, users, constraints, context and priority. WebUI and Desktop passed on the request text only, and the terminal had no way to do it: use `/sdd new --from <id>`, which `/intake` now prints.
- Loom: `issue-to-pr` starts only when the working tree has no uncommitted changes, and names the files otherwise. It committed all of them, also unfinished work and files such as `.env.local`, and they could reach the pull request.
- Telegram: the "Session ended" notification arrives when you close WrongStack. The connection was closed before it was sent.
- Telegram: a photo, file or voice message no longer disappears without a word. The agent gets its caption and a note that it cannot open the attachment.
- Telegram: when a message is cut because it is too long, the agent is told and can send the rest. Editing an unread message replaces it. An approval you give in Telegram is no longer reported back as a long tool.
- WebUI: a message written while a run is going, or added to the queue, is no longer lost when the connection was dead. It is sent again once, or goes back to the input. A message that goes back keeps its images.
- VibeUI notices a connection that went silent, for example after sleep, and reconnects. Before, it could stay on the dead connection for minutes.
- VibeUI no longer sends the next queued message into a run that is still going after a reconnect, where it was refused and lost. A refused message goes back to the input.
- WebUI and VibeUI keep text written before the conversation has loaded.
- A message written in WebUI or VibeUI while the connection was dead is sent again after the reconnect, and runs once. If the server was restarted, or more than two minutes passed, the text goes back to the input with a notice.
- Chronicle totals include the model calls, tokens and tool calls of subagents. They counted the leader only, which left out half of the calls in a project that works with agents. Without a filter, days recorded before this version keep their old totals.
- Chronicle shows the real 95th percentile of model call times. Without a filter it showed the longest call, up to eight times as much.
- A filtered Chronicle view opens much faster: a day of 40,000 events took 17 seconds, now about one.
- VibeUI shows an approval or question that is still open again after a reconnect. It disappeared, and the run waited for an answer nobody could give.
- WebUI notices a connection that died without closing, for example after sleep, and reconnects within about 80 seconds. Messages sent into it were lost.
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
- `/security scan` reads more than the first 2000 characters of each file: 20,000, or 400,000 with `--depth deep`, so a scan can use more tokens. The report lists what was not fully read.
- `/security scan` no longer reports "no issues" when the model's answer was cut off, had no list, or failed. The report names those files.
- `/security scan` masks the secrets it recognises before it sends files such as `.env` and `.npmrc` to the model.
- A mistyped launch flag stops with a suggestion. `wstack --restrictd "fix it"` dropped the task and started without the restriction. Other unknown flags are reported.
- A mistyped command such as `wstack confg` is no longer sent to the model as a task.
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
- Goal: the final check also runs your project's tests, in the terminal, the WebUI and Desktop. It stopped at typecheck and lint, so a Goal that broke the tests ended as completed. A Goal without tests, or whose tests need more than 10 minutes, still completes and says that no tests ran.
- Goal: the WebUI and Desktop use `WRONGSTACK_GOAL_VERIFY_CMD` and `tools.exec.deny` for these checks too. Only the terminal read them, and it stopped your command after 30 seconds.
- Goal: when the final check fails, an agent gets up to two turns to repair it in a separate checkout. The repair joins the Goal only after the same check passes. Before, one failing test ended the whole Goal.
- Goal: `WRONGSTACK_GOAL_TEST_CMD` sets a shorter test command for the final check, for repositories whose full test run takes too long.
- Goal: in a repository with workspace packages, the final check no longer passes on the packages of your main checkout when the Goal broke its own. The checks now see the packages of the Goal; when something is not installed or not built there, the result says so.
- Goal: checks of pnpm projects start on Windows. They failed with "cannot find the path" on every phase, whatever the code.
- Goal: `/goal review` shows what a finished Goal changed, and `/goal merge` squashes it into its base branch. The combined result is checked in a separate checkout first, so your folder changes only when it passes. A merge asks for a key press at the terminal, so a command that the agent suggests cannot start it. `/worktree merge` and the Worktrees panel refuse a Goal branch.
- Goal: the final check of an isolated Goal runs in a temporary checkout. Files that your tests wrote stayed in the Goal checkout and blocked its merge.
- Goal and worktrees: starting WrongStack from a git hook or `git rebase --exec` no longer makes work in a separate checkout change your own repository. It could drop your staged changes.
- Goal: the WebUI and Desktop show what a finished Goal changed, with **Review changes**, and merge it when you select **Merge**.
- Goal: `/goal pr` publishes a finished Goal as a GitHub pull request. You see the remote, the commit and the whole text first; nothing is sent until you confirm with a key.
- SDD and Goal: when git cannot give a task its own worktree (git not found, a damaged repository, no commit yet), the run does not start and says why. The tasks changed your folder directly before, without commits, and the run still reported success. A single task that gets no worktree fails instead. In a folder without git, `/sdd parallel` and `/goal start` say that your files change directly.
- TUI: when a Goal ends, the conversation says so and names the command that shows the result, or why it failed. Only a small panel changed before.
- SDD: a session is finished once `/sdd parallel` has completed every task. It stayed in "Task Review" at 100% and asked for `/sdd approve`.
- Goal: after a merge without `node_modules`, the note says that the tests passed and which checks did not run. It said only "verify skipped".
- HQ: an SDD run no longer writes "Invalid kanban board id" to the log on every change.
- SDD: every worker and its reviewer now see what the whole work is for: the request with its goal, constraints and scope, its requirement id, and the overview of the specification. A constraint that the planner left out of a task was lost before. The reviewer still judges only the criteria of the task; if a stated constraint seems broken, the task waits for your review.
- Desktop: a new SDD run or Goal works in Git worktrees by default, as in the WebUI and the CLI. The box was off, so SDD tasks changed your folder directly unless you switched it on.
- WebUI and Desktop: before an SDD run starts in a folder without a git repository, the form says that the tasks change your files directly and commit nothing.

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

[Older entries](docs/changelog/history/volume-017.md)
