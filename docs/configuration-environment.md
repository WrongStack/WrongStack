# Environment variables, secrets, examples and SAGE

[Configuration reference](./configuration.md)

## Environment variables

| Variable | Description |
|---|---|
| `<PROVIDER>_API_KEY` | API key for the provider (e.g. `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`). |
| `WRONGSTACK_LOG_LEVEL` | Override log level (`error`, `warn`, `info`, `debug`, `trace`). |
| `WEBUI_VERBOSE` / `WRONGSTACK_WEBUI_VERBOSE` | Set `1` to bypass the compact WebUI/VibeUI terminal dashboard and keep full append-only console output. By default, visible logs and finished workers expire after 30 seconds. Non-TTY output also bypasses the dashboard. |
| `WEBUI_LOGS` | Set `1` to include informational logs in the CLI WebUI/VibeUI host's bounded terminal log window. Warnings and errors are visible by default. |
| `WRONGSTACK_FETCH_ALLOW_PRIVATE` | Set `1` to allow localhost/private IPs in the `fetch` tool. |
| `WRONGSTACK_BASH_ENV_PASSTHROUGH` | Set `1` to disable the bash-tool env allowlist (legacy unsafe mode). |
| `WRONGSTACK_CHILD_ENV_PASSTHROUGH` | Set `1` to opt back to old child-process env behavior. |
| `WRONGSTACK_SHELL` | Windows only. Force the shell the `bash` tool uses: `cmd`/`cmd.exe`, `powershell`/`powershell.exe`, or `pwsh`/`pwsh.exe`. When unset, WrongStack pins one shell for the session at boot — **PowerShell by default** (pwsh 7+ if present, else Windows PowerShell 5.1) — and tells the model to write that shell's syntax. Set `WRONGSTACK_SHELL=cmd` to opt back into cmd.exe. See [Windows shell selection](#windows-shell-selection-wrongstack_shell). |
| `WRONGSTACK_INDEX_QUESTION_THRESHOLD` | File-count threshold for the "Run codebase indexing now?" pre-launch prompt. Default `500`. Set to a high number to suppress the question. |
| `WRONGSTACK_MAX_CONCURRENT` | Max concurrent subagents (default `4`). Overridden by `--max-concurrent`. Profile alternative: top-level `maxConcurrent`. |
| `WRONGSTACK_MAX_SPAWNS` | Lifetime director spawn cap (default `64`). Overridden by `--max-spawns`. Profile alternative: `fleet.budget.maxSpawns`. Live used/remaining: `/fleet status`. |
| `WRONGSTACK_HQ_URL` | HQ command center URL for telemetry publishing (e.g. `http://localhost:3499`). When set, CLI/REPL/TUI/WebUI/VibeUI hosts connect to this HQ and publish mailbox events, fleet snapshots, and client lifecycle telemetry. See [HQ Command Center Plan](archive/plans/hq-command-center-2026-06.md). |
| `WRONGSTACK_HQ_TOKEN` | Client enrollment token for HQ authentication. Required for non-loopback HQ servers. Passed as `?token=` on the outbound `/ws/client` WebSocket. |
| `WRONGSTACK_HQ_ENABLED` | Set `1` to force HQ publishing even when `WRONGSTACK_HQ_URL` is unset (defaults to `http://localhost:3499`). Set `0` to explicitly disable when `WRONGSTACK_HQ_URL` is set. |
| `WRONGSTACK_HQ_RAW_CONTENT` | Raw prompt/tool/mailbox content publishing to HQ. **Defaults on for every HQ target** unless explicitly disabled. Set `0` to force raw-content redaction. |
| `WRONGSTACK_HQ_PROJECT_ALIAS` | Optional HQ display name and legacy identity fallback (config equivalent: `hq.projectAlias`). A committed `.wrongstack/project.json` takes precedence for identity. |
| `WRONGSTACK_CACHE_PROBE` | Prompt-cache prefix diagnostics for the `openai-codex` (Responses) wire. Set `1` to append one JSONL record per request to `~/.wrongstack/cache-probe.jsonl`, or give a path to write elsewhere. Each `req` line says whether `instructions`/`tools` changed and which input item first diverged from the previous request of the same session — i.e. **where** the cacheable prefix broke — and the following `usage` line carries the backend's own `cached_tokens`. A high expected-vs-actual gap means the prefix was intact but the server-side entry had expired; a changed segment means we invalidated it ourselves. Off by default and it does no work at all when unset. |
| `WRONGSTACK_KANBAN_ARCHIVE_PURGE_DAYS` | Days after a session board is archived before it is **deleted**. Unset by default, which is why archived boards accumulate without a ceiling: a session mirror archives 7 days after its last update and the archive is then the surviving record of that session. Set a number (e.g. `90`) to trade that history for a bound. `0` or an unparseable value is treated as unset — it never means "delete now". |
| `METRICS_HOST` | Prometheus metrics bind address (default `127.0.0.1`). |
| `NO_COLOR` | Disable ANSI color output. |

### HQ command center

The HQ command center (`wstack --hq`) is a project-independent observability and control layer. See the full architecture and deployment guide in [plans/hq-command-center-2026-06.md](archive/plans/hq-command-center-2026-06.md).

**Start HQ:**

```bash
wstack --hq                      # localhost:3499
wstack --hq --host 0.0.0.0       # LAN access
wstack --hq --port 8080 --open   # custom port + open browser
```

**Connect clients to HQ:**

```bash
# All clients (CLI/REPL, TUI, WebUI, VibeUI) auto-publish telemetry when HQ_URL is set:
export WRONGSTACK_HQ_URL=http://localhost:3499
export WRONGSTACK_HQ_TOKEN=<enrollment-token>   # required for remote HQ
wstack

# Optional human-readable name. Project identity comes from the repository.
export WRONGSTACK_HQ_PROJECT_ALIAS=my-project
```

The config-file equivalent is:

```jsonc
{
  "hq": {
    "projectAlias": "my-project"
  }
}
```

WrongStack initializes a committed `.wrongstack/project.json` containing a stable `proj_<ULID>`. Commit that file once; every clone, worktree, and fork that retains it joins the same HQ project and synchronizes the same Kanban records and project SAGE memories. SAGE shares project/file/symbol records (including updates and deletions); user/session memories stay local. Connected clients reconcile through the SAGE owner every three seconds and recover missing state after reconnect. `hq.projectAlias` controls the display name when the committed identity exists.

Use `wstack project id` to inspect the identity, `wstack project init` to create a missing file, and `wstack project rekey --yes` only when a fork should become an independent HQ project. When the committed file is absent, WrongStack retains the legacy fallback: `hq.projectAlias` when configured, otherwise a hash of the absolute project path.

**Defaults:** when `WRONGSTACK_HQ_URL` is unset, clients attempt same-machine HQ discovery and remain dormant when no live HQ is advertised; set `WRONGSTACK_HQ_ENABLED=0` (or `hq.enabled: false`) to opt out. Mailbox send/ack/register/heartbeat events are the primary telemetry source. Raw content publishing defaults on for HQ targets; set `WRONGSTACK_HQ_RAW_CONTENT=0` (or `hq.rawContent: false`) to redact it. Secret scrubbing and sensitive-field masking still apply.

### Windows shell selection (`WRONGSTACK_SHELL`)

The `bash` tool historically ran everything through `cmd.exe` on Windows. That works for `echo`, `dir`, `set`, and other internal commands, but fails on PowerShell cmdlets (`Get-Content`, `Set-Location`, …) with "'Get-Content' is not recognized as an internal or external command." It also left a gap: the model was never told which shell it was writing for, so it would emit bash-isms (`2>/dev/null`, `rm -rf`, here-docs) that the heuristic then had to guess at.

WrongStack now **pins one shell for the whole session at boot** and tells the model exactly which shell + syntax to use (a guidance block in the system-prompt Environment section). One stable target replaces per-command guessing.

**Selection precedence** (Windows only):

1. **`WRONGSTACK_SHELL` override** — if you set it to `cmd`/`cmd.exe`, `powershell`/`powershell.exe`, or `pwsh`/`pwsh.exe` (case-insensitive), that shell is used unconditionally and left untouched. Unknown values (typos, other shells) are **silently ignored**.
2. **Session default (boot-time pin)** — when `WRONGSTACK_SHELL` is unset, boot resolves one shell and exports it: **PowerShell 7 (`pwsh`)** when `pwsh.exe` is on `PATH`, else **Windows PowerShell 5.1 (`powershell`)**, else `cmd.exe`. Because this is written back into `WRONGSTACK_SHELL`, every command in the session — and the system prompt's `Shell:` line and syntax guidance — agree on it.
3. **Per-command auto-detection (fallback)** — only reached when `WRONGSTACK_SHELL` is somehow still unset (e.g. an embedding that did not run boot). If the command "looks like" PowerShell (see below), it runs there; otherwise `cmd.exe`.

This is a deliberate behavior change: the Windows default is now **PowerShell**, not `cmd.exe`. To keep the old cmd.exe behavior, set `WRONGSTACK_SHELL=cmd`.

On non-Windows the picker is a no-op; the tool routes through `/bin/bash -c` and no session pin is applied (`WRONGSTACK_SHELL` there is treated by `bash.ts` as an explicit shell binary path, unchanged).

**Advisory bash-ism guard.** As a final safety net for models that ignore the prompt guidance, when a Windows `bash`-tool command **exits non-zero**, WrongStack scans it for POSIX idioms the resolved shell can't accept (`/dev/null`, `export`, heredocs, `&&` on PowerShell 5.1, `rm -rf`, `which`, …) and appends a short `[wrongstack]` hint with the correct replacement so the model can rewrite and retry. It is **advisory only** — never rewrites or blocks the command — and is **failure-coupled**, so it stays silent on success (PowerShell aliases like `ls`/`cat` work) and never fires on POSIX.

### `exec` tool command allowlist (`tools.exec`)

The `exec` tool — the safer, structured alternative to `bash` — only runs commands on a curated allowlist. The defaults cover the common dev/build toolchains:

- **JS/TS:** `node`, `npm`, `pnpm`, `yarn`, `npx`, `bun`, `deno`, `corepack`, `tsc`, `tsx`, `ts-node`, `vite`, `vitest`, `jest`, `biome`, `eslint`, `prettier`, `turbo`, `nx`, `webpack`, `rollup`, `parcel`, `next`, `astro`, `playwright`, `cypress`
- **Go:** `go` · **Rust:** `cargo`, `rustc` · **Python:** `python`, `python3`, `pip`, `pip3`, `pytest`, `ruff`, `mypy`, `uv`, `uvx`, `poetry`, `hatch`, `tox`
- **Ruby:** `ruby`, `gem`, `bundle` · **PHP:** `php`, `composer`, `phpunit` · **JVM:** `java`, `javac`, `mvn`, `gradle`, `gradlew` · **.NET:** `dotnet`
- **Native:** `make`, `cmake` · **VCS:** `git` · **Containers:** `docker`, `podman`, `kubectl`
- Common POSIX file/text utilities (`pwd`, `ls`, `cat`, `head`, `tail`, `grep`, `rg`, `find`, `sed`, `awk`, …)

Extend or trim the list in config:

The default `exec` list also includes Python environment and verification tools
(`pipx`, `pipenv`, `pdm`, `conda`, `mamba`, `micromamba`, `nox`, `black`,
`pyright`, `basedpyright`, `ty`, `coverage`), build runners (`bazel`, `bazelisk`,
`just`, `task`, `scons`, `xmake`), and Swift, Dart/Flutter, Zig, Elixir, Erlang,
OCaml and Clojure toolchains. The complete list lives in
`packages/tools/src/exec-allowlist.ts`.

Pass the executable separately from arguments: `{"command":"uv","args":["run","pytest"]}`.
On Windows, casing and `.exe`/`.cmd`/`.bat`/`.com` suffixes are normalized for
both `allow` and `deny`: denying `uv` also denies `UV.EXE`. POSIX names remain
case-sensitive. Explicit executable paths do not inherit permission from their
basename; add the exact path in trusted config when needed. Once permitted,
paths and Windows aliases still receive the underlying command's argument,
danger and protected-process checks. Allowlisting does not bypass permission checks.

```jsonc
// ~/.wrongstack/profiles/<name>/config.json
{
  "tools": {
    "exec": {
      "allow": ["terraform", "bazel"],  // add commands
      "deny":  ["docker", "rm"]          // remove commands
    }
  }
}
```

**Security:**
- `allow` **expands** what the agent may execute, so it is honored **only from trusted config** (the active profile or project-private config). The config loader strips `tools.exec.allow` from the untrusted, repo-committed `<project>/.wrongstack/config.json` (with a `config.in_project_unsafe_fields_ignored` warning naming `tools.exec.allow`).
- `deny` only ever **removes** commands, so it is honored from any source (in-project repo config included).
- Per-argument hard-blocking is deliberately narrow: clear destructive / project-escape patterns (`rm -rf /`, unsafe `rm` targets, `git --exec=`, `git -C`, `git -c`, `find -exec`, publishing/deploying subcommands, `docker push`, …) are blocked, but normal development commands such as `pnpm run test`, `pnpm dlx ...`, `npx ...`, `node -e ...`, `python -m ...`, and `docker build` are allowed. `cwd` is confined to the project, args are passed as a clean array (no shell parsing), and every `exec` call is still gated by the `confirm` permission. For anything outside the allowlist, the model falls back to `bash`.

**Approval scope.** Permission prompts distinguish allowing once from remembering
an approval for this project. WebUI offers a scope selector beside **Always**;
CLI/TUI use **a** for the exact input, **c** for the executable (structured `exec`
calls only), and **t** for the tool. HQ exposes the same scope choices.

- **Exact input / arguments:** only the identical input and working directory;
  literal wildcard characters never widen this grant.
- **Executable, any arguments:** the same `exec` command, with different arguments.
  Shell scripts use exact-input or whole-tool approval because they may contain
  multiple commands.
- **Tool, any input:** any call through this tool; it does not authorize other tools.

Explicit deny rules still win. Executable/tool-wide grants still prompt for
calls classified as destructive. These choices do not bypass the `exec` command
allowlist or its hard argument/process guards. Existing trust rules remain valid.

**Autonomous goal.** The Goal verifier runs without per-call confirmation. Its built-in checks run the project's own scripts and test command (see [`/goal`](slash/goal.md)); a test command named in `tools.exec.deny` is not run. A command of your own in `WRONGSTACK_GOAL_VERIFY_CMD` or `WRONGSTACK_GOAL_TEST_CMD` runs in the CLI and the WebUI; it keeps a narrower base allowlist (`pnpm`/`npm`/`yarn`/`bun`). It additionally honors your **explicit** `tools.exec.allow` opt-ins (not the broadened `exec` defaults), so a Go/Rust project can run e.g. `go test ./...` autonomously once you add `go` to `tools.exec.allow` and point `WRONGSTACK_GOAL_VERIFY_CMD` at it. Because `tools.exec.allow` is trusted-config-only, a repo still cannot widen what runs autonomously.

### `exec` tool heuristic danger detection (`tools.exec.danger`)

The `exec` tool classifies every call into one of three danger levels. Destructive and caution calls surface a level-based chip and the matched rule's reason in the TUI tool-result view, so a dangerous command is visible at a glance.

- **`safe`** — no rule fired. The output renders as a normal bash-style line.
- **`caution`** — the call matches a rule whose false-positive surface is too high to block (e.g. `python -c "..."`, `sudo`, `chmod 777`). TUI shows a `! CAUTION` chip + reason; the call still runs.
- **`destructive`** — the call matches a high-confidence destructive rule (e.g. `rm -rf`, `git push --force`, `mkfs`, `format`). TUI shows a `⚠ DESTRUCTIVE` chip + reason; the call still runs but is visibly flagged.

The current rule set is documented in `packages/tools/src/_danger-detect.ts`. Stable rule ids (each is a string you can reference in the bypass list):

| Rule id | Level | Pattern |
|---|---|---|
| `rm-recursive` | destructive | `rm -rf` (any short-flag combination) |
| `powershell-remove-item-recursive-force` | destructive | PowerShell `Remove-Item -Recurse -Force` |
| `find-exec` | destructive | `find -exec` / `-ok` / `-execdir` |
| `git-exec` | destructive | `git --exec=`, `--upload-pack=`, `--receive-pack=` |
| `win32-format` | destructive | Windows `format` |
| `win32-diskpart` | destructive | Windows `diskpart` |
| `win32-bcdedit` | destructive | Windows `bcdedit` |
| `mkfs` | destructive | `mkfs` family (any extension) / `mkswap` |
| `dd-to-block-device` | destructive | `dd of=/dev/{sd,hd,nvme,...}` |
| `shred`, `wipefs`, `sdelete` | destructive | secure-erase tools |
| `git-push-force` | destructive | `git push --force`, `-f`, `--force-with-lease` |
| `git-reset-hard` | destructive | `git reset --hard` |
| `git-clean-force` | destructive | `git clean -f` / `-fd` / `--force` |
| `git-history-rewrite` | destructive | `git filter-branch` / `git filter-repo` (git's global options such as `-C dir` are skipped) |
| `npm-publish` | destructive | `npm`/`pnpm`/`yarn`/`bun` `publish`, `cargo publish` / `yank` |
| `kubectl-delete-namespace` | destructive | `kubectl delete namespace/ns` |
| `kubectl-drain` | destructive | `kubectl drain` |
| `inline-eval` | caution | `python`/`node`/`bash`/`sh`/`zsh`/`ruby`/`perl`/`lua` with `-c`, `-e`, `--eval` |
| `pipe-to-shell` | caution | `curl`/`wget` + `sh`/`bash`/`pwsh` in same argv |
| `sudo`, `runas` | caution | privilege escalation |
| `chmod-world-writable` | caution | `chmod` with octal mode containing `7` |

**Bypassing a rule:**

```jsonc
// ~/.wrongstack/profiles/<name>/config.json
{
  "tools": {
    "exec": {
      "danger": {
        "bypass": ["rm-recursive", "inline-eval"]
      }
    }
  }
}
```

Each entry is a stable rule id from the table above. A matched rule whose id is in this list is **skipped** — the call is treated as `safe` and no chip is rendered. Bypassing one rule does not affect any other rule; the same call may still trip a different rule and be reported under that rule's id.

**Use case:** a CI script that legitimately runs `rm -rf ./build` on every iteration can add `"rm-recursive"` to bypass so the detector stops emitting banners for that one rule. Bypassing a rule does not bypass per-arg hard-deny patterns (`BLOCKED_ARG_PATTERNS`) — a `rm -rf /` is still rejected by the hard-deny layer regardless of the bypass config.

**Security:**

- `tools.exec.danger` (and the whole object) is **stripped from in-project repo config** the same way `tools.exec.allow` is. The boot path that already strips `allow` was extended in PR 3 to also strip `danger`. A repo cannot silently disarm safety checks for anyone who clones it.
- Only trusted config sources (active profile, project-private config, system, CLI) can set bypass lists. The strip emits a `config.in_project_unsafe_fields_ignored` warning naming `tools.exec.danger`.
- **Unknown bypass ids are silently ignored** — forward-compat. If a future version adds a rule id, a config that references it before the upgrade simply has no effect for that id.

**Auto-detection signals.** A command is routed to PowerShell if it contains any of these unambiguous patterns:

- **Cmdlet verb-noun syntax** — `Get-Content`, `Set-Location`, `Invoke-WebRequest`, `Remove-Item`
- **Dollar-sign variables** — `$env:PATH`, `$foo`, `$_`, `$script:bar`
- **Subexpressions** — `$(Get-Date)`
- **Here-strings** — `@"..."@`, `@'...'@`
- **Splatting / call operator** — `@( ... )`, `& $script`
- **Comparison operators** — `-eq`, `-ne`, `-match`, `-like`, `-contains`, `-and`, `-replace`, `-split`
- **`.ps1` extension** — `.\build.ps1`
- **PS-only aliases** — `gci`, `gi`, `gp`, `gcm`, `gps`
- **Cmdlet flags** — `-WhatIf`, `-Confirm`, `-ErrorAction`
- **Pipeline cmdlets** — `Where-Object`, `ForEach-Object`, `Select-Object`, `Sort-Object`, `Group-Object`
- **Write-* output cmdlets** — `Write-Host`, `Write-Output`, `Write-Error`, `Write-Warning`
- **Registry provider paths** — `HKLM:\`, `HKCU:\`, `HKCR:\`
- **Bracketed type casts** — `[string]`, `[int]`, `[xml]`, `[System.IO.File]`
- **PS comment blocks** — `<# ... #>`
- **PS-only parameters** — `-AsPlainText`, `-PipelineVariable`, `-FilterHashtable`, `-OutVariable`

Deliberately **not** treated as PowerShell tells (both shells accept them): `C:\`-style paths, `cd`/`echo` (exist in cmd.exe too), lone `ls`/`where`/`select` (ambiguous with cmd.exe builtins and unix tools on `PATH`), and the unix-style names `rm`/`cat`/`cp`/`mv`/`sl` — these are Git-Bash/MSYS-normal on Windows dev machines, and their PowerShell alias semantics differ (PS `rm` is `Remove-Item`, which rejects `-rf`).

**Execution model.** PowerShell commands are piped to the shell's stdin rather than interpolated into a `-Command "..."` argument:

```
pwsh -NoLogo -NoProfile -NonInteractive -Command -
```

This sidesteps the entire class of quoting bugs from embedding multi-line, single-quoted, or dollar-laden scripts into an argument string.

**Script wrapping.** Every PowerShell command is wrapped with four reliability fixes before it reaches stdin:

1. **UTF-8 BOM** (`U+FEFF`) — so PowerShell 5.1 decodes non-ASCII characters correctly (PS 7+ already defaults to UTF-8; the BOM is harmless there).
2. **Console output encoding** — `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8` ensures PS 5.1 emits UTF-8 on stdout, preventing mojibake of non-ASCII filenames and CJK output.
3. **Exit-code propagation** — the command runs inside `try { … } finally { exit $LASTEXITCODE }`, so native commands' exit codes (dotnet, npm, node) reach the parent. Without this, `pwsh -Command -` exits `0` even on failure.
4. **Confirmation suppression** — `$ConfirmPreference='None'` and `$WhatIfPreference=$false` so `-Confirm` cmdlets don't block waiting for interactive input.

**Forcing a shell.** To always use PowerShell regardless of detection:

```bash
# Windows (PowerShell 7 if available, else Windows PowerShell 5.1)
set WRONGSTACK_SHELL=powershell
# or explicitly
set WRONGSTACK_SHELL=pwsh
```

To always use cmd.exe (disables auto-detection entirely):

```bash
set WRONGSTACK_SHELL=cmd
```

**Provider paths (registry, certificates, etc.).** PowerShell provider paths such as `HKLM:\`, `HKCU:\`, `cert:\`, `wsman:\`, `env:\`, and `function:\` are not filesystem paths — they are PowerShell-specific abstractions that only exist inside the PowerShell provider system. Node.js's `fs` APIs cannot read them, and the `read`/`write`/`edit` tools will reject them as escaping the workspace. Access them through the `bash` tool instead, which routes to PowerShell:

```powershell
Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion" -Name "ProgramFilesDir"
Get-ChildItem -Path "cert:\LocalMachine\My"
```

---

## Secrets

API keys and auth tokens are encrypted with **AES-256-GCM** using a 32-byte key at `~/.wrongstack/.key` (mode `0600` on POSIX).

**Format**: `enc:v1:<iv>:<tag>:<ciphertext>`

Field detection is regex-based — any field matching `/apikey|authtoken|bearer|secret|password|refreshtoken|sessionkey|access[_-]?token|private[_-]?key/i` is auto-encrypted on write and decrypted on read. Plaintext keys in older configs are migrated transparently on boot.

### Adding a key

```bash
wrongstack auth anthropic       # interactive prompt
wrongstack auth groq            # same for any provider
```

Or set the environment variable:

```bash
export ANTHROPIC_API_KEY=sk-ant-...
```

---

## Examples

### Minimal (offline, no network)

```jsonc
{
  "version": 1,
  "provider": "anthropic",
  "model": "claude-opus-4-7",
  "providers": {
    "anthropic": {
      "apiKey": "enc:v1:...",
      "family": "anthropic"
    }
  },
  "features": {
    "mcp": false,
    "plugins": false,
    "memory": false,
    "modelsRegistry": false,
    "skills": false
  }
}
```

### Multi-provider with Groq fast lane

```jsonc
{
  "version": 1,
  "provider": "anthropic",
  "model": "claude-opus-4-7",
  "providers": {
    "anthropic": { "apiKey": "enc:v1:..." },
    "groq": {
      "type": "openai-compatible",
      "apiKey": "enc:v1:...",
      "baseUrl": "https://api.groq.com/openai/v1"
    }
  }
}
```

### Token-saver

```jsonc
{
  "version": 1,
  "provider": "anthropic",
  "model": "anthropic-test-model",
  "context": {
    "mode": "frugal",
    "strategy": "intelligent"
  },
  "tools": {
    "maxIterations": 50,
    "autoExtendLimit": false
  }
}
```

---

## SAGE memory storage

SAGE memory stores project-scoped knowledge (facts, decisions, conventions, preferences) in `.wrongstack/memories/` using SQLite.

Indexed database (`memories.db`) using Node's built-in `node:sqlite`, with WAL mode for multi-process concurrency and FTS5 for full-text search.

- **Pros:** indexed lookups (O(log n)), FTS5 BM25-ranked search, dramatically faster at scale
- **Requirement:** Node >= 22.5 with built-in `node:sqlite`

SQLite is the only runtime backend and needs no engine configuration. On first open, legacy JSONL memories and their candidates, graph edges, and audit history are **auto-migrated** in one transaction. Legacy files are retained as a backup but are never written again by the runtime.

| Field | Type | Default | Description |
|---|---|---|---|
| `Sage.storage.directory` | `string` | `.wrongstack/memories` | Project-relative directory for memory files. |
| `Sage.hygiene.verifyDepth` | `'existence' \| 'content' \| 'git'` | `existence` | How deep session-end hygiene verifies anchors. `content`/`git` run deep checks (slower). |
| `Sage.capture.toolOutcomes` | `boolean` | `false` | Opt-in: auto-remember successful command tool outcomes. |
| `Sage.capture.errorPatterns` | `boolean` | `false` | Opt-in: auto-remember error signatures from failed tools. |
| `Sage.triage.dailyDryRun` | `boolean` | `false` | Hint for hosts to schedule a daily triage dry-run via cron when available. |
| `Sage.consolidate.enabled` | `boolean` | `true` | Daily idle pass (CLI/TUI hosts): the `memory-curator` model distills groups of progress logs and aged-out notes into one lesson each, filed as a review proposal; unrejected proposals are applied after 7 days (members become `superseded`, reversible). |
| `Sage.consolidate.maxCallsPerDay` | `number` | `20` | Model calls per daily consolidation pass. |

> **Migration is automatic.** Existing JSONL records migrate to SQLite on first launch. The original JSONL files remain unchanged as a recovery backup. Configs written before the SAGE rename keep working too: a legacy top-level `superMemory` key is migrated into `Sage` on load (explicit `Sage` values win on conflict).

### `Sage.service.mode` — experimental WrongMemory integration

The default `local` mode uses the shared SAGE project IPC server. In a user
or profile config, set `Sage.service.mode` to `wrongmemory` or `auto` to opt in.
Use `wstack sage service use wrongmemory --yes` to switch a project with an
existing store and take a backup. Explicit `auto` uses a running WrongMemory
daemon for a registered project, and can start it on demand for an adopted
store.

Run `wstack sage service use local --yes` in a project to return its memory
to local SAGE. An adopted store retains its ownership guard until WrongMemory
releases it. A managed store is exported to the project as part of the switch.

### Retrieval tuning

By default, SAGE memory waits for a relevant tool call and carries a bounded
hint block as provider memory evidence. It does not add memory to every ordinary turn.
The Memory Injector expands direct matches through file/symbol/package/command
relationships and measures current context pressure before choosing its budget.
Defaults are up to 8 diverse hints / 2800 characters at normal pressure,
shrinking safely near the context ceiling.

Retained tool-memory evidence is re-read from the store before every provider
request and after tool calls, including `memory_update` and `memory_verify`.
Corrections refresh the text, revision and dates; archived, deleted, superseded,
stale, never-inject and no-longer-visible records leave the retained block.
Refreshing retained evidence does not count as another injection or reset the
once-per-session usefulness credit. `anchorVerified` is the date rendered from
the store's `lastVerifiedAt`, not a separate verification field or verdict.
The memory fence escapes quotes and markup so stored text cannot close it.

What actually earns an injection is **evidence about the thing the tool
touched**, not word overlap:

- the memory is anchored to that file, or to its immediate parent directory;
- the query names the memory's file, symbol, or command verbatim;
- two independent signals agree (two anchor terms, two tags), or the memory
  covers most of a deliberate search query.

A single coincidental token — `store`, `session`, `middleware` — is deliberately
below the bar. So is a memory whose importance is under
`Sage.inject.minImportance`: it stays fully searchable through `memory_*` and
`/memory search`, it just never arrives uninvited.

| Field | Type | Default | Description |
|---|---|---|---|
| `Sage.inject.minScore` | `number` | `0.72` | Composite score gate for an automatic hint. |
| `Sage.inject.minImportance` | `number` | `0.5` | Hard importance floor; below it a memory is never auto-injected. |
| `Sage.inject.repeatCooldownMs` | `number` | `0` | `0` = inject a given memory **once per session**. A positive value restores time-boxed repeats. |
| `Sage.inject.taskAware` | `boolean` | `false` | Fold live todo/Kanban text into the retrieval query. Opt-in: it searches for what you are doing rather than for the file the tool touched. |
Turn-level system-context injection is an explicit opt-in (default **off** in both
the CLI and WebUI). It appends a query-dependent block to the system prompt every
turn, which moves the provider's cache breakpoint and defeats prefix caching — so
the default retrieval path is the contextual tool-result injection plus the
on-demand `memory_*` tools, and turn-context is enabled only when you ask for it:

```jsonc
{
  "Sage": {
    "inject": {
      "turnContext": true
    }
  }
}
```

Deleted records are retained as audit/recovery tombstones but are never eligible
for automatic model context.

When turn-context injection is enabled, its middleware blends two scoring signals to decide which active memories to inject:

- **Metadata score** — weighted average of importance (×3), confidence (×2), and freshness (×1), always in [0, 1].
- **Relevance score** — overlap coefficient (Szymkiewicz–Simpson) between query tokens and memory text tokens, in [0, 1].

The final score is:

```
score = metadataScore * (metadataWeight + relevance * (1 - metadataWeight))
```

| Field | Type | Default | Description |
|---|---|---|---|
| `Sage.retrieval.metadataWeight` | `number` | `0.3` | Weight given to the metadata floor (0–1). At `0.0`, relevance fully gates injection. At `1.0`, metadata alone decides. |

> The default `0.3` was validated against 148 real query-memory pairs from session logs, producing F1 = 0.91 and 91.2% accuracy. The `0.3` floor ensures that even a zero-relevance critical memory can still surface for high-importance entries.
