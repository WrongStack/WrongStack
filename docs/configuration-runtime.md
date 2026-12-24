# Tools, models and runtime settings

[Configuration reference](./configuration.md)

## `limits` — your own ceilings

WrongStack ships no invented caps. The context window, the output-token
maximum and the rest come from the model catalog or the provider; when those
are unknown, nothing is capped. `limits` is where **you** set a ceiling when
you want one. Every field is optional, and an unset field means no limit.

```jsonc
{
  "limits": {
    "responseOutputTokens": 16000,
    "historyMessages": 400,
    "toolOutputPreviewBytes": 65536,
    "fetchBytes": 2000000,
    "projectInstructionsChars": 40000,
    "memoryInjectChars": 3000,
    "subagentResultChars": 8000,
    "subagentDefaultBudget": { "maxIterations": 40, "maxToolCalls": 80, "timeoutMs": 900000 }
  }
}
```

| Field | Applies to | When unset | Allowed range |
|---|---|---|---|
| `responseOutputTokens` | Output tokens per model response. Lowered to the model's own maximum when that is smaller. A `maxTokens` passed explicitly by a caller still wins. A local model has no catalog maximum, so unset means only the server bounds a response; `wstack auth local --max-output <tokens>` caps one local provider instead. | The model's catalog maximum, or none. | ≥ 1,024 (max: the model's own ceiling) |
| `historyMessages` | Messages kept in the live conversation before the oldest are dropped. | No count limit; compaction and the model's window bound the history. | ≥ 20 |
| `toolOutputPreviewBytes` | The inline preview of large tool output (shell, exec, git, …). The full output is still written to disk and can be read back. | 32 KiB preview. | 1,024 – 67,108,864 (64 MiB) |
| `fetchBytes` | Bytes kept from a page read by `fetch` / `read_url`. | The whole page (a 64 MiB memory guard remains). | 1,024 – 67,108,864 (64 MiB) |
| `projectInstructionsChars` | Characters of `AGENTS.md` / `CLAUDE.md` placed in the prompt. The cut is marked and names the file to read for the rest. | The whole file. | ≥ 1,000 |
| `memoryInjectChars` | Characters of automatically injected SAGE memory per injection. | The built-in injection size. | ≥ 500 |
| `subagentResultChars` | Characters of a subagent's result shown inline. | 4000. | ≥ 500 |
| `subagentDefaultBudget` | `maxIterations`, `maxToolCalls`, `timeoutMs` for a subagent spawned without its own budget. Auto-extend still raises it while the agent makes progress. | The roster's light tier. | iterations ≥ 2 · tool calls ≥ 1 · timeout 10,000 – 2,147,483,647 ms |

Every value must be a whole number inside its range. The ranges live in one
table (`LIMIT_BOUNDS`, `packages/contracts/src/types/config/limits.ts`) that the
CLI, the WebUI and the server all validate against:

- A **minimum** is the point below which the setting breaks the agent rather
  than trimming it — for example, fewer than 20 history messages evicts the
  running turn's own tool calls, and fewer than 1,024 output tokens cuts off a
  reply that calls a tool.
- A **maximum** exists only where something real sits above it: tools never
  hold more than 64 MiB in memory, and Node's timer overflows above
  2,147,483,647 ms and fires at once. Elsewhere the model, the catalog or the
  provider is the upper bound, so no number is invented for it.

`/settings limits` and the WebUI refuse an out-of-range value and say why. A
hand-edited `config.json` is not checked on write, so the runtime pulls such a
value into range when it reads it, and `/settings limits` marks it
"out of range, applied as …". The runtime reads the block live, so a
change applies on the next use without a restart.

Where to set it:

- **CLI / TUI:** `/settings limits` lists every limit;
  `/settings limits <name> <n>` sets one; `/settings limits <name> off` clears
  it. Names are kebab-case (`response-output-tokens`, `history-messages`,
  `subagent-max-iterations`, …).
- **WebUI:** Settings → Context → **Limits**. Leave a field empty for no limit.
- **config.json:** the block above, in the active profile.

`limits` is on the in-project deny list: a repo-committed config must not be
able to shrink what the agent can see.

---

## `context` — Context window management

Controls compaction behavior, token thresholds, and context window modes.

```jsonc
{
  "context": {
    "mode": "balanced",
    "warnThreshold": 0.6,
    "softThreshold": 0.75,
    "hardThreshold": 0.9,
    "autoCompact": true,
    "preserveK": 10,
    "eliseThreshold": 2000,
    "strategy": "hybrid",
    "llmSelector": false
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `mode` | `string` | `"balanced"` | Context window policy. One of: `balanced`, `frugal`, `deep`, `archival`. Under `frugal` and `deep`, the threshold, `preserveK`, `eliseThreshold` and `targetLoad` values below apply only when they differ from their defaults; otherwise the mode's own values are used. Switch at runtime with `/context mode`. |
| `warnThreshold` | `number` | `0.6` | Fraction of context window that triggers a warning. Runtime override: `/context thresholds`. |
| `softThreshold` | `number` | `0.75` | Fraction that triggers soft compaction. Runtime override: `/context thresholds`. |
| `hardThreshold` | `number` | `0.9` | Fraction that triggers aggressive compaction and hard-overflow protection. Runtime override: `/context thresholds`. |
| `autoCompact` | `boolean` | `true` | Automatically compact when thresholds are crossed. |
| `priceCliff` | `boolean` | `true` | Cap auto-compaction at the model's long-context **price cliff**: the trigger becomes `min(threshold × window, cliff)`, so a session compacts before crossing a step-up tier from the model catalog (e.g. the 2× input price above 200K) instead of filling the window. `false` keeps compaction purely window-relative. Applies only when the catalog publishes a step-up tier for the active provider/model; models without one are unaffected. `/context cliff` shows the boundary in force, and the WebUI/VibeUI context views render the same numbers the compaction ladder uses. |
| `preserveK` | `number` | `10` | Number of recent message pairs to preserve during compaction. |
| `eliseThreshold` | `number` | `2000` | Token count above which old tool results are elided (a token count, not a fraction). |
| `keepTokens` | `number` | unset | Keep at least this many of the most recent message tokens verbatim when compacting: no collapse, summary or tool-output elision in that tail. `preserveK` stays the floor, so this only ever keeps more. It's capped at half the policy's target load so a pass can still free room. The hard-budget emergency trim ignores it, so a context overflow still can't happen. |
| `strategy` | `string` | `"hybrid"` | Compaction strategy. `hybrid` (default) is **lossless rule-based, no LLM** — it elides oversized old tool results and collapses ancient turns into a digest that keeps all text and drops only raw tool I/O (still in the session log). `intelligent` adds LLM summarization (needs a provider; falls back to the lossless digest on failure). `selective` adds LLM-driven keep/collapse selection. |
| `llmSelector` | `boolean` | `false` | Shortcut for `strategy: "selective"` when `strategy` is unset. An explicit `strategy` wins. |
| `effectiveMaxContext` | `number` | unset | Fallback context window in tokens, used only for models whose window the catalog does not publish (custom gateways, a proxy `baseUrl`). It never overrides a catalog window. Leave it unset unless you need it; to cap one provider on purpose, set `providers.<id>.capabilities.maxContext`. Runtime override: `/context limit`. |
| `summarizerModel` | `string` | active model | Model used for LLM-assisted summarization. |

### Context modes

| Mode | Behavior |
|---|---|
| `balanced` | Default rolling compaction; preserves recent tail, trims old heavy tool output. |
| `frugal` | Token-saver; compacts early, keeps a tighter verbatim tail. |
| `deep` | Long-reasoning; delays compaction, keeps more recent turns intact. |
| `archival` | Decision-preserving; compacts steadily, keeps summaries prominent. |

---

## `tools` — Tool execution settings

```jsonc
{
  "tools": {
    "defaultExecutionStrategy": "smart",
    "maxIterations": 100,
    "iterationTimeoutMs": 300000,
    "perIterationOutputCapBytes": 1048576,
    "autoExtendLimit": true,
    "loopDetection": {
      "mode": "steer-then-cut",
      "steerThreshold": 3,
      "cutThreshold": 5,
      "windowSize": 12,
      "callRepeatThreshold": 4
    }
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `defaultExecutionStrategy` | `string` | `"smart"` | `parallel` (all at once), `sequential` (one by one), `smart` (auto). |
| `maxIterations` | `number` | `100` | Soft limit on agent loop iterations. Auto-extends when `autoExtendLimit` is true. |
| `iterationTimeoutMs` | `number` | `300000` | Per-iteration timeout (5 minutes). |
| `perIterationOutputCapBytes` | `number` | `1048576` | Max output bytes per iteration (1 MB). Excess is truncated. |
| `autoExtendLimit` | `boolean` | `true` | Automatically extend iteration limit by 100 when hit. |
| `loopDetection` | `object` | see below | Agent-loop repetition detector. All fields optional. |

### `tools.loopDetection`

The detector watches consecutive effectively-identical iterations and per-call repeats within a sliding window. Tool iterations are checked after execution using every call's canonical arguments and completed result (including error status); a changed result does not count as the same interaction. Text-only repetition is still checked before the next step. Unchanged check/fix cycles remain detectable, while changing tool results can continue within the configured run budget. Different output is new evidence, not proof of task completion.

| Field | Type | Default | Description |
|---|---|---|---|
| `mode` | `string` | `"steer-then-cut"` | `steer-then-cut`: inject a corrective `[loop-detector]` note at the steer threshold, end the turn only if repetition persists to the cut threshold. `cut`: legacy hard-stop at the steer threshold (per-call detector off). `off`: disable detection. |
| `steerThreshold` | `number` | `3` | Consecutive identical iterations before the detector acts (min 2). |
| `cutThreshold` | `number` | `5` | Consecutive identical iterations at which the turn is cut in `steer-then-cut` mode (min `steerThreshold + 1`). |
| `windowSize` | `number` | `12` | Sliding window of recent tool calls for per-call repeat detection (min 4). |
| `callRepeatThreshold` | `number` | `4` | Identical (name + canonicalized args + completed result) interactions within the window that trigger a steer note (min 2). |

Every detection emits a `tool.loop_detected` event with `action` (`steer`/`cut`) and `scope` (`iteration`/`call`) so UIs can render a warning chip.

### `tools.sandbox` — exec-family sandbox tiers

Optional containment for the exec-family tools (`bash`, `exec`, `git`). Off by default; the approval policy is unaffected — the sandbox adds a layer on top of it.

| Field | Type | Default | Description |
|---|---|---|---|
| `mode` | `string` | `"off"` | `off`: no containment (zero behavioral change). `enforced`: exec-family calls are gated by the selected backend. |
| `tier` | `string` | `"read-only"` | `read-only` (workspace mounted `:ro`), `workspace-write` (workspace + `writableRoots` writable), `full-access` (allow-all, no routing). |
| `writableRoots` | `string[]` | `[]` | Additional host directories the sandbox may write (mounted read-write in `workspace-write`). |
| `backend` | `string` | `"policy-only"` | `policy-only` (advisory pass-through), `container` (Docker), `windows-native` (restricted-token prototype). `full-access` and `policy-only` never route. |
| `image` | `string` | — | Container image for the `container` backend (e.g. `alpine:3.19`). |

Behavior notes: denials surface as structured `sandbox_denied` tool errors with full audit parity (`sandbox.denied` event + session record); MCP tool calls are denied under `enforced` unless the server sets `sandboxTrust` (see `mcpServers`); `browser_*` tools are disabled under enforced + `container`; on Windows hosts the container mounts translate to fixed `/wN` container paths. Full design: `docs/specs/sandboxed-execution-tiers-sdd.md`.

**In-project config:** `tools.sandbox.mode` and `tools.sandbox.tier` are allowed from a repository's `.wrongstack/config.json` — they can only tighten containment. `tools.sandbox.backend`, `tools.sandbox.image`, and `tools.sandbox.writableRoots` are stripped with a warning — see the nested-denials list above.

---

## `mcpServers` — MCP server configuration

```jsonc
{
  "mcpServers": {
    "filesystem": {
      "name": "filesystem",
      "transport": "stdio",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "."],
      "enabled": true,
      "allowedTools": ["read_file", "write_file", "list_directory"],
      "permission": "confirm"
    },
    "github": {
      "name": "github",
      "transport": "stdio",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": {
        "GITHUB_PERSONAL_ACCESS_TOKEN": "enc:v1:..."
      },
      "enabled": false
    }
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `name` | `string` | *(required)* | Server name. Used in tool namespace: `mcp__<name>__<tool>`. |
| `transport` | `string` | *(required)* | `stdio`, `sse`, or `streamable-http`. |
| `command` | `string` | — | Command to spawn (stdio transport). |
| `args` | `string[]` | — | Arguments for the command. |
| `env` | `Record<string, string>` | — | Environment variables for the subprocess. API keys auto-encrypted. |
| `url` | `string` | — | Server URL (sse/streamable-http transport). |
| `headers` | `Record<string, string>` | — | Extra HTTP headers (sse/streamable-http transport). |
| `bearerTokenEnv` | `string` | — | Environment variable resolved into an HTTP `Authorization: Bearer …` header at connection time. Only the variable name is persisted. |
| `enabled` | `boolean` | `false` | Whether to connect at startup. |
| `allowedTools` | `string[]` | all tools | Restrict which tools are registered. |
| `permission` | `string` | `"confirm"` | Default permission for MCP tools: `auto`, `confirm`, `deny`. |
| `sandboxTrust` | `boolean` | `false` | Plan 28: bypass the enforced sandbox tier for this server's tools (MCP calls are otherwise `sandbox_denied` under `tools.sandbox.mode: "enforced"`). User-global config only — `mcpServers` is denied in-project, so a repository cannot mark its own servers trusted. |
| `startupTimeoutMs` | `number` | `30000` (stdio), `10000` (HTTP) | Timeout for initial connection. A started program may first have to download its package. |
| `requestTimeoutMs` | `number` | `60000` | Timeout for individual tool calls. |
| `tls.ca` | `string` | — | Path to CA certificate file (HTTPS transports). |
| `tls.rejectUnauthorized` | `boolean` | `true` | Verify server certificate (set `false` for self-signed). |

`command`, `args`, `env`, `url` and `headers` may reference environment
variables as `${VAR}` or `${VAR:-default}`, the `.mcp.json` convention. They
resolve each time the server connects, so the value never goes into a config
file or `mcp list` output. An unset variable with no default stops that
server with an error naming it; it is not sent through as literal text.

```json
{ "name": "gh", "transport": "streamable-http", "url": "https://api.githubcopilot.com/mcp/",
  "headers": { "Authorization": "Bearer ${GITHUB_TOKEN}" } }
```

`import-claude-code` keeps placeholders exactly as written, and its plan lists
the variables each imported server will read.

### Per-run servers (`--mcp-config`)

`--mcp-config <file|json>` starts extra servers for one run without touching
config. It reads Claude Code's `.mcp.json` shape (`type: "stdio" | "http" |
"sse"`) as well as the `transport` form above, with or without the
`mcpServers` wrapper. A same-named entry replaces the configured one, and
`--strict-mcp-config` starts only the flag's servers. The flag may be given
more than once: the documents merge in command-line order, and a server in a
later document replaces a same-named one from an earlier document. These servers run even
when `features.mcp` is off — naming them on the command line is the opt-in.

```bash
wstack --mcp-config .mcp.json --strict-mcp-config "triage open issues"
wstack --mcp-config '{"mcpServers":{"gh":{"type":"http","url":"https://example/mcp"}}}' "..."
```

### Built-in presets

WrongStack ships with a set of built-in MCP server presets. Use
`wrongstack mcp add <name>` to add one to your config:

| Preset | Description | Default `permission` | Auto-enabled? |
|---|---|---|---|
| `filesystem` | Read/write/navigate local filesystem | `confirm` | No |
| `github` | GitHub API — issues, PRs, repos, search (deprecated package; prefer `github-official`) | `confirm` | No |
| `github-official` | GitHub's own hosted server (requires `GITHUB_PERSONAL_ACCESS_TOKEN`; not for GitHub Enterprise Server) | `confirm` | No |
| `gitlab` | GitLab API — issues, merge requests, projects (deprecated package; prefer `gitlab-official`) | `confirm` | No |
| `gitlab-official` | GitLab's own server at gitlab.com/api/v4/mcp (requires `GITLAB_MCP_TOKEN`, a fine-grained token; MCP access must be allowed for the top-level group or instance; set `url` for self-managed) | `confirm` | No |
| `postgres` | PostgreSQL database access — schema inspection and queries (deprecated package, archived upstream) | `confirm` | No |
| `sqlite` | SQLite database inspection and SQL queries | `confirm` | No |
| `git` | Git repository inspection — history, diffs, log, commit | `confirm` | No |
| `memory` | Knowledge Graph-based persistent memory | `auto` | No |
| `sequential-thinking` | Dynamic problem solving and structured reasoning | `auto` | No |
| `puppeteer` | Browser automation via Puppeteer (headless Chrome; deprecated package; prefer `playwright`) | `confirm` | No |
| **`playwright`** | Browser automation — navigate, screenshot, click, type, evaluate JS | `confirm` | No |
| `context7` | Codebase-aware documentation (context7.ai) | `confirm` | No |
| `fetch` | Web page fetching and markdown conversion | `auto` | No |
| `brave-search` | Web search (requires `BRAVE_SEARCH_API_KEY`; deprecated package; prefer `brave-search-official`) | `confirm` | No |
| `brave-search-official` | Brave's own server (requires `BRAVE_API_KEY`) | `confirm` | No |
| `docker` | Docker container, image, and log management | `confirm` | No |
| `aws` | EC2, S3, Lambda, CloudWatch (yawlabs/aws-mcp) | `confirm` | No |
| `google-maps` | Directions, geocoding, places (deprecated package, no longer supported on npm) | `confirm` | No |
| `slack` | Slack messaging, channels, search (deprecated package, no longer supported on npm) | `confirm` | No |
| `sentry` | Sentry error and crash tracking (requires `SENTRY_AUTH_TOKEN`) | `confirm` | No |
| `everart` | AI image generation (deprecated package, no longer supported on npm) | `confirm` | No |
| `zai-vision` | Image analysis, screenshot understanding | `auto` | No |
| `zai-web-search` | Z.AI Coding Plan web search (requires `Z_AI_API_KEY`) | `confirm` | No |
| `zai-web-reader` | Z.AI Coding Plan webpage extraction (requires `Z_AI_API_KEY`) | `confirm` | No |
| `minimax-vision` | MiniMax image understanding (read-only) | `auto` | No |
| **`ssh`** | Remote SSH — execute commands, transfer files, tunnels, health checks | `confirm` | No |

Playwright and SSH are opt-in presets. Add and enable only the MCP servers you
want available in a session.

SSH requires the `mcp-ssh-manager` host configuration. After adding the preset,
set your server credentials in `~/.ssh-manager/.env`:

```env
SSH_SERVER_PRODUCTION_HOST=prod.example.com
SSH_SERVER_PRODUCTION_USER=deploy
SSH_SERVER_PRODUCTION_KEYPATH=~/.ssh/prod_deploy
```

Then enable it:
```bash
wrongstack mcp add ssh
/mcp enable ssh
```

For the full preset reference and usage, see [subcommands/mcp.md](subcommands/mcp.md).

---

## `fallbackModels` — Overload fallback chain

When the active model returns an overload error (HTTP 429/529/5xx) and its own
retry policy is exhausted, the agent switches to the next entry in this list and
retries the same turn. Entries may cross providers. After a successful fallback,
the agent stays on that fallback while the primary is cooling down instead of
re-probing it on every new turn. When the cooldown expires, the primary is tried
as a half-open probe; a successful probe restores the primary, while another
overload extends the cooldown up to the cap.

```jsonc
{
  "provider": "anthropic",
  "model": "claude-opus-4-8",
  "fallbackBridge": "openai/gpt-5.4-mini",
  "fallbackModels": [
    "anthropic-test-model",      // same provider, bare model id
    "openai/gpt-5.4",         // cross-provider (provider must have credentials)
    "groq llama-3.3-70b-versatile"
  ]
}
```

CLI override (comma-separated): `wrongstack --fallback-model "anthropic-test-model,openai/gpt-5.4"`.

A fallback entry whose provider has no resolvable credentials is skipped (with a
warning) and the chain continues. Each switch emits a `provider.fallback` event.
The bridge must include both provider and model. With automatic fallback on,
configured usable models beyond the four-entry smart preview remain available
as an uncapped last-resort tail.

---

## `modelRuntime` — Request runtime controls

`modelRuntime` applies runtime request knobs across REPL, TUI, and WebUI. The
request pipeline maps the object into provider `Request` fields and gates every
field against the active model's advertised capabilities, so unsupported knobs
are omitted instead of being sent to the provider.

```jsonc
{
  "modelRuntime": {
    "reasoning": {
      "mode": "auto",        // auto | on | off
      "effort": "high",      // none | minimal | low | medium | high | xhigh | max
      "preserve": false
    },
    "cache": {
      "ttl": "1h",           // 5m | 1h — Anthropic explicit-cache TTL
      "geminiExplicit": false // opt-in Gemini server-side cachedContents (see below)
    },
    "parameters": {
      "topK": 40,
      "frequencyPenalty": 0,
      "presencePenalty": 0,
      "seed": 1234,
      "user": "local-dev"
    }
  }
}
```

`reasoning.mode: "auto"` means WrongStack does not send an explicit
enable/disable field and the provider/model default wins. `"on"` requests
reasoning when supported. `"off"` requests disable only for models that advertise
safe disable support.

`--effort <level>` sets `reasoning.effort` for one launch (same levels as
above); an unknown level is ignored and the configured effort stays.

The TUI `/settings` picker and WebUI Settings panel expose the top-level
reasoning and cache controls. Use `modelMatrix[*].modelRuntime` for
role-specific subagent overrides.

### Stream timeouts (`modelRuntime.streaming`)

Two watchdogs end a model call that has gone silent:

| Field | Default | What it bounds |
|---|---|---|
| `hangTimeoutMs` | 60s (240s on Codex, MiniMax and Z.AI) | Silence between two chunks of a streaming response |
| `headersTimeoutMs` | 60s (180s on Codex, MiniMax and Z.AI) | Wait for the response headers |

Values are whole seconds in milliseconds, 1–3600 seconds. `0` turns a watchdog
off, so a dead connection is never detected and only Esc ends the turn. Raise
them for models that think silently for a long time.

Set them with `/settings stream-watchdog <gap|off> [headers|off]` in the CLI and
TUI, or in WebUI under Settings → Agent → Stream timeouts. A change reaches the
providers built after it (a model switch, a fallback hop, a new session), not the
connection already in use.

### What happens when a model call fails

1. **Retries on the same model.** Rate limits, overloads, 5xx, network errors
   and HTTP 408 get 3 retries with growing backoff. A stream the watchdog
   declared hung gets 1, because each attempt already took a whole watchdog
   window.
2. **Fallback.** The turn moves to the next model of the fallback chain
   (`fallbackBridge`, `fallbackModels`, the selected profile, then the automatic
   chain while `fallbackAuto` is on). With only one keyed provider and model
   there is nothing to move to.
3. **Automatic resume.** In `auto` autonomy, a run that still failed on a
   transient provider error is resumed by the host. This happens up to 3 times
   in a row, waiting 15s, 30s and 60s (longer when your auto-proceed delay is
   longer than 15s; WebUI waits 30s, 60s and 120s after a Chimera report). A
   completed run resets the count. After the third failed resume the session pauses and says so: switch
   the model or add a fallback, then send a message. Context overflow, auth and
   bad-request failures are never resumed, because a resend fails the same way.

### Prompt caching across providers

Caching is provider-agnostic. Each request carries a stable cache-partition key
derived from the frozen system-prompt prefix, which each wire maps to its own
mechanism:

- **Anthropic** (`cacheControl: native`) — explicit `cache_control` breakpoints
  (capped at Anthropic's 4-breakpoint limit) with the `cache.ttl` above.
- **OpenAI / GitHub Copilot** (`cacheControl: auto`) — the key is sent as
  `prompt_cache_key` so automatic prompt caching hits on load-balanced backends.
- **DeepSeek** — automatic server-side caching needs no client key; nothing to set.
- **Google Gemini** — *implicit* caching works automatically on a byte-stable
  prefix (no setup). Set `cache.geminiExplicit: true` to also create a
  server-side `cachedContents` resource for the system instruction + tool defs
  and reference it by name each turn (bigger savings on large stable prefixes).
  It is best-effort: any failure falls back to a normal inline request, so
  enabling it can never break a call.

Real cache-hit ratio (read/write tokens) is shown in `/context`.

---

## `modelMatrix` — Per-role subagent routing

`modelMatrix` maps subagent roles, phase names, or `*` to a model target and/or
runtime override. It is resolved at subagent spawn time in this order:

```
exact role -> role phase -> * -> leader model
```

Entries may select a provider/model, use a named fallback profile, override only
runtime settings, or combine those fields:

```jsonc
{
  "fallbackProfiles": {
    "cheap-review": ["openai/gpt-5-mini", "groq/llama-3.3-70b-versatile"]
  },
  "modelMatrix": {
    "security-scanner": {
      "provider": "minimax",
      "model": "minimax-m3",
      "modelRuntime": { "reasoning": { "mode": "on", "effort": "high" } }
    },
    "bug-hunter": {
      "modelRuntime": { "reasoning": { "mode": "on", "effort": "low" } }
    },
    "review": {
      "fallbackProfile": "cheap-review",
      "modelRuntime": { "reasoning": { "preserve": false } }
    },
    "*": {
      "model": "claude-haiku-4-5"
    }
  }
}
```

When `modelRuntime` is present without a model, the subagent inherits the leader
provider/model but uses the role-specific runtime controls. Configure this from
the CLI with `/setmodel reasoning ...` or from WebUI Settings -> Model Routing.

---

## `hooks` — Lifecycle hooks

Command or HTTP handlers run at lifecycle points (`PreToolUse`, `PostToolUse`,
`UserPromptSubmit`, `SessionStart`, `Stop`). The hook payload is written to the
command's stdin as JSON; a JSON `HookOutcome` on stdout (or exit code `2`)
steers the agent. `PreToolUse`/`PostToolUse` entries take a `matcher` (a
pipe-delimited tool-name list, or `*`).

```jsonc
{
  "hooks": {
    "PreToolUse": [
      {
        "name": "bash-safety",
        "matcher": "bash",
        "stage": "validate",
        "command": "bash ./scripts/guard-bash.sh",
        "timeoutMs": 3000,
        "failurePolicy": "closed",
        "policy": true
      }
    ],
    "PostToolUse": [
      { "matcher": "edit|write", "command": "npm run -s lint:staged" }
    ],
    "UserPromptSubmit": [
      { "command": "bash ./scripts/inject-context.sh" }
    ]
  }
}
```

`--no-hooks` disables ordinary automation; trusted entries with `policy: true`
remain active. `failurePolicy` defaults to `open`, so normal/YOLO work does not
gain new approval prompts. Plugins can register in-process hooks via
`api.registerHook(...)`. See [hooks.md](./hooks.md) for the full schema.

---

## `features` — Feature flags

```jsonc
{
  "features": {
    "mcp": true,
    "plugins": true,
    "memory": true,
    "modelsRegistry": true,
    "skills": true,
    "toolCoach": true,
    "tokenSavingMode": "auto"
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `mcp` | `boolean` | `true` | Load MCP servers declared in `mcpServers`. |
| `plugins` | `boolean` | `true` | Load npm plugins declared in `plugins`. |
| `memory` | `boolean` | `true` | Register `remember`/`forget` tools backed by memory store. |
| `modelsRegistry` | `boolean` | `true` | Fetch models.dev catalog at startup. Set `false` for offline use. |
| `skills` | `boolean` | `true` | Discover and load skills from disk. |
| `toolCoach` | `boolean` | `true` | Give the agent brief, task-aware guidance from the enabled tool catalog and tool outcomes. Can be changed with `/settings tool-coach on|off`, TUI Settings, or WebUI Context settings. |
| `tokenSavingMode` | `TokenSavingTier` | `"auto"` | Token-saving tier. Controls the direct tool surface, tool-description length, and prompt guidance sections. `"auto"` picks a tier from the model's context window at startup. |

### Token-saving tiers

`tokenSavingMode` replaces the old boolean `--token-saving-mode` flag with a
multi-level system. A tier moves two things at once, and both are resolved from
one value at startup:

1. **The direct tool surface** — how many tool schemas are serialized into every
   provider request (`ToolRegistry.listForProvider()`).
2. **The system prompt** — how far tool descriptions are trimmed and which
   guidance sections are included.

Tiering never unregisters a tool. Everything stays executable through
`tool_search` / `tool_use`; the tier only decides what is paid for on every
turn. `/tools` shows the split as `direct` / `lazy` / `disabled`, as do the TUI
tools picker and the WebUI tools panel.

Measured by `packages/cli/tests/token-saving-measurement.test.ts`, which builds
the prompt through the same wiring `cli-main.ts` runs (memory enabled, skills
off, 200k model window, Standard identity variant). Re-run it after changing the
tool catalogue rather than trusting these numbers:

| Tier | Direct tools | Tool-desc budget | Prompt tokens | Saved vs `off` |
|------|-------------|------------------|---------------|----------------|
| `off` | 81 | 70 chars | ~19.8k | baseline |
| `medium` | 55 | 50 chars | ~18.0k | ~1.8k |
| `light` | 35 | 40 chars | ~13.0k | ~6.8k |
| `minimal` | 35 | 30 chars | ~12.0k | ~7.8k |
| `aggressive` | 35 | 20 chars | ~12.0k | ~7.8k |

The prompt is only half the bill. Tool **schemas** travel in the request's
`tools` array and are re-sent every turn; at `off` they cost more than the whole
system prompt. Dropping from 81 direct tools to 35 more than halves that
payload, which is why the tier has to move both surfaces together — trimming
prose while leaving the schema list intact would look like it was working and
change little on the wire.

`minimal` and `aggressive` currently select the **same** tool set; they differ
only in the tool-description budget, worth tens of characters across the whole
prompt. Treat `aggressive` as an alias for `minimal` until it gains its own tool
selection — see `selectBuiltinToolsForTier` in `packages/tools/src/tool-tier.ts`.

#### `auto` (the default)

`auto` resolves to a concrete tier from the model's context window, once, at
startup:

| Window | Resolved tier |
|--------|---------------|
| `< 32k` | `medium` |
| `< 128k` | `light` |
| `>= 128k` | `minimal` |
| unknown | `off` |

Resolving once matters. The host hands the **same** concrete tier to the tool
registry and to the prompt builder, so the prompt never describes a tool surface
the model does not have. It also keeps the prompt prefix byte-stable across
turns, which is what lets the provider prompt cache hit.

Explicit tiers (`off` … `aggressive`) are always honoured verbatim — only
`auto` consults the window.

#### Changing the tier

The tier is a **session-start** decision: the tool registry is tiered during
boot and is not re-tiered mid-session. Every surface that changes it therefore
takes effect on the next session, and says so.

- `/settings token-saving auto|off|minimal|light|medium|aggressive`
- `/settings` TUI picker → **Token-saving mode** row (`←`/`→` cycles; shows
  `↻ Takes effect next session`)
- `--token-saving-tier <tier>` on the command line. An unrecognised value leaves
  the configured tier untouched rather than silently falling back.
- `--token-saving-mode` (legacy boolean) maps to `medium`.

Every tier retains `codebase-stats`, `codebase-search`, and `codebase-index`, so
token saving never forces broad `tree`/`grep`/`glob` exploration when a
persisted index is available.

Memory tools (`remember`, `forget`, `memory_search`, `memory_for_file`,
`memory_for_path`, and the other `memory_*` tools) are gated on
`features.memory`, not on the tier — they appear at every tier when memory is
enabled and at no tier when it is disabled.

**Deprecated:** `true`/`false` boolean values for `tokenSavingMode` are still
accepted and mapped: `true` -> `"medium"`, `false` -> `"off"`.

All feature flags are independent and can be configured separately.

---

## `plugins` — Plugin configuration

```jsonc
{
  "plugins": [
    "@wrongstack/telegram",
    "@wrongstack/plug-lsp",
    {
      "name": "@yourorg/custom-plugin",
      "enabled": true,
      "options": {
        "port": 9090
      }
    },
    {
      "name": "wstack-plugin-x",
      "path": "~/.wrongstack/plugins/node_modules/wstack-plugin-x"
    }
  ]
}
```

Each entry is either a string (package name, always enabled) or an object:

| Field | Type | Default | Description |
|---|---|---|---|
| `name` | `string` | *(required)* | npm package name or local path. |
| `enabled` | `boolean` | `true` | Whether to load the plugin. |
| `options` | `Record<string, unknown>` | — | Plugin-specific configuration. Validated against `configSchema` if declared. |
| `path` | `string` | — | Load from an explicit location instead of npm resolution: a relative path (anchored to the project root), an absolute path, or a `file:` URL. The target may be an entry file or a directory with `package.json` / `index.js`. `wstack plugin add <spec> --install` writes this field for you. |

External (third-party) plugins are additionally subject to trust-on-first-use
pinning: the first load records a SHA-256 of the entry file in
`~/.wrongstack/plugin-trust.json`, and a later load with a changed hash is
refused until `wstack plugin trust <name>` re-pins it. Disable the whole
mechanism with `features.pluginsTrust: false`. Plugins discovered under
`~/.wrongstack/plugins/<name>/` run by default; plugins under
`<projectRoot>/.wrongstack/plugins/<name>/` stay inactive until enabled
(a cloned repo never auto-executes local plugin code). See
[plugin-third-party.md](./plugin-third-party.md) for the full model.

---

## `log` — Logging

```jsonc
{
  "log": {
    "level": "info"
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `level` | `string` | `"info"` | Log level: `error`, `warn`, `info`, `debug`, `trace`. |

The log is always written to `~/.wrongstack/logs/wrongstack.log`.

Override with `--verbose` (`debug`), `--trace` (`trace`), or `--log-level <level>`.

---

## `autonomy.inputHistory` — TUI prompt history

| Field | Type | Default | Description |
|---|---|---|---|
| `enabled` | `boolean` | `true` | Keep the prompts you type in the TUI on disk, per project. `false` neither reads nor writes the file; one saved earlier stays until you delete it. The plain REPL keeps its own history file. |
| `maxEntries` | `number` | `100` | Prompts kept in memory and on disk. |

---

## `autonomy.defaultMode` — starting mode

`"eternal"` and `"eternal-parallel"` apply in the terminal only. The WebUI and
Desktop read them as `"off"`.

---
