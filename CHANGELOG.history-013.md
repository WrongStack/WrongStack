# Changelog history — Volume 013: 1.0.27 to 1.0.19

[Current changelog](CHANGELOG.md) · [History index](docs/changelog-history.md)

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

[Older entries](CHANGELOG.history-012.md)
