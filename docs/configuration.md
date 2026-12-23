# Configuration Reference

WrongStack uses a layered configuration system. Settings are merged from multiple sources with a clear precedence order.

- [Tools, models and runtime settings](./configuration-runtime.md)
- [Observability, indexing, sessions and fleet](./configuration-operations.md)
- [Brain and Git settings](./configuration-decisions.md)
- [Environment variables, secrets, examples and SAGE](./configuration-environment.md)

---

## Config file locations

For complete local profile copies, see [/profile](slash/profile.md). For
portable behavior-only export/import and its merge rules, see
[config transfer](subcommands/config-transfer.md). Reasoning effort and tier
routing have distinct controls: [/effort](slash/effort.md) and [/tier](slash/tier.md).

| Layer | Path | Purpose |
|---|---|---|
| Bootstrap | `~/.wrongstack/config.json` | `version` and `activeProfile` only |
| Active profile | `~/.wrongstack/profiles/<name>/config.json` | Developer-level defaults (provider, keys, features) |
| Project-private | `~/.wrongstack/projects/<slug>/config.local.json` | Project overrides outside the repo (not committed) |
| In-project | `<project>/.wrongstack/config.json` | Repo-local safe preferences only; unsafe fields are stripped before merge |
| CLI flags | `--provider`, `--model`, `--yolo`, `--no-yolo`, etc. | Session-scoped overrides |

**Precedence** (highest wins): CLI flags → extra config sources → env vars → in-project → project-private → active profile → bootstrap metadata → built-in defaults.

Only `version` and `activeProfile` are read from the bootstrap file. Settings written into it by an older version (or by hand) are ignored, and the same two keys are stripped from the profile and project-private layers — a profile cannot select another profile.

### Sibling files

Config is not the only state under `~/.wrongstack`. These files sit beside it and are written by their own subsystems, so editing `config.json` will not move them:

| Path | Written by | Contents |
|---|---|---|
| `~/.wrongstack/.key` | Secret vault, on first secret | AES key used for `enc:v1:` values. Losing it makes stored keys unreadable. |
| `~/.wrongstack/profiles/<name>/sync.json` | `/sync` | `SyncConfig` — repo + GitHub PAT. Kept out of `config.json` so a `config.json` shared with a teammate carries no token; merged into `config.sync` at boot. |
| `~/.wrongstack/profiles/<name>/statusline.json` | `/statusline` | Statusline chip layout. Unknown keys are dropped and values clamped on load. |
| `~/.wrongstack/profiles/<name>/mode.json` | Mode picker | Saved mode layers. |
| `~/.wrongstack/profiles/<name>/provider-status.json` | Provider health tracker | Per-provider outage/cooldown state driving fallback. |
| `~/.wrongstack/projects/<slug>/trust.json` | Trust prompt | Whether this repo's in-project config and skills are trusted. |
| `~/.wrongstack/projects/<slug>/meta.json` | Project registry | Slug ↔ path mapping. |

### Where a write lands

Reading merges every layer; **writing targets exactly one file**. The target is resolved by `resolvePersistPath` (`packages/cli/src/settings-menu.ts`):

1. `forceGlobal` — always the active profile config. Used by settings that make no sense per-project.
2. `configScope: "project"` **and** a project config path is available → `<project>/.wrongstack/config.json`.
3. Otherwise → `~/.wrongstack/profiles/<active>/config.json`.

The default `configScope` is `"global"`, so unless you switch it, every `/theme`, `/setmodel`, `/fallback`, and settings-menu change lands in the **active profile** file — never the bootstrap file, and never the repo.

Two behaviours worth knowing:

- **Env-sourced values are never persisted.** `ConfigStore.update` strips fields that came from environment variables before the write, so `ANTHROPIC_API_KEY` in your shell does not end up inside `config.json`.
- **The target is re-resolved after the mutation.** If a settings edit changes `configScope` or `activeProfile`, `resolveActualTarget` recomputes the destination, so the write lands in the profile you just switched to rather than the one you started in.

Writing to a project-scoped target applies the same top-level and nested trust
policy as the loader. Credentials, provider routing endpoints, startup autonomy,
YOLO, filesystem-containment controls, proxy routing, and other operator-owned
security settings remain in the active profile config. A TUI save that contains
both project-safe and operator-owned fields splits those fields between the two
targets; it never writes a value the next boot would intentionally discard.

Every settings writer takes the config file lock before its read/modify/write,
creates a recoverable pre-write snapshot, and finishes with an atomic `0600`
replacement. Provider/auth writers use the same lock and full-file backup
boundary while preserving encrypted credential material.

---

## Full config schema

```jsonc
{
  "version": 1,
  "provider": "anthropic",
  "model": "claude-opus-4-7",
  "apiKey": "enc:v1:<iv>:<tag>:<ciphertext>",
  "baseUrl": "https://api.anthropic.com",
  "providers": { /* ... */ },
  "context": { /* ... */ },
  "tools": { /* ... */ },
  "mcpServers": { /* ... */ },
  "plugins": [],
  "log": { /* ... */ },
  "features": { /* ... */ },
  "yolo": false,
  "modelRuntime": { /* ... */ },
  "systemPrompt": { "variant": "default" },
  "themePreset": "catppuccin",
  "modelMatrix": { /* ... */ },
  "modelTiers": { /* ... */ },
  "limits": { /* ... */ },
  "chronicle": { "retentionDays": 30 },
  "cloudSync": { /* ... */ },
  "fleet": { /* ... */ },
  "fallbackModels": [],
  "fallbackBridge": "openai/gpt-5.4-mini",
  "fallbackProfiles": { /* ... */ },
  "fallbackAuto": true,
  "fallbackMaxLastResortCandidates": 12,
  "fallbackStickiness": { "primaryProbeInterval": 60000, "stickyFallbackTurns": 0 },
  "fallbackProfile": "coding",
  "fallbackGateSeconds": 7,
  "cwd": ".",
  "extensions": { /* ... */ }
}
```

---

## Top-level fields

| Field | Type | Default | Description |
|---|---|---|---|
| `version` | `1` | `1` | Config schema version. Must be `1`. |
| `provider` | `string` | *(required)* | Active provider id (e.g. `anthropic`, `openai`, `groq`). |
| `model` | `string` | *(required)* | Active model id (e.g. `claude-opus-4-7`, `gpt-4.1`). |
| `apiKey` | `string` | — | API key for the active provider. Auto-encrypted on first contact. |
| `baseUrl` | `string` | — | Custom API base URL. Overrides the provider's default endpoint. |
| `yolo` | `boolean` | `false` | Opt in to running tool calls without asking, except damaging ones and those your rules forbid ([YOLO mode](./yolo-mode.md)). `autonomy.yolo` is an alias: `false` in either one turns YOLO off. Override at startup with `--yolo` or `--no-yolo`. |
| `fallbackModels` | `string[]` | — | Ordered fallback chain tried when the primary model is overloaded (429/529/5xx) and its own retries are exhausted. Each entry is `model`, `provider/model`, or `provider model`. Cross-provider. After a fallback hop, the primary is retried only after its cooldown expires. Overridden by `--fallback-model a,b,c`. |
| `fallbackBridge` | `string` | — | Optional fully-qualified `provider/model` emergency route tried before the ordinary chain. It remains active when `fallbackAuto` is off and shares health/calendar filtering with other fallbacks. Configure with `/fallback bridge set ...`. |
| `fallbackProfiles` | `Record<string, string[]>` | — | Named fallback chains. `/setmodel` and WebUI Model Routing can point a role/phase/default entry at a profile. |
| `fallbackAuto` | `boolean` | `true` | Auto-derive a fallback chain from other keyed providers when `fallbackModels` is empty. Toggle with `/fallback auto on\|off`. |
| `fallbackMaxLastResortCandidates` | `number` | `12` | Maximum number of auto-discovered models appended as a last-resort tail after the bridge, explicit chain, named profile, and default profile are all exhausted. Set to `0` to disable the tail entirely. Fractional values are floored. Validated by `/config doctor`. |
| `fallbackStickiness` | `object` | `{ primaryProbeInterval: 60000, stickyFallbackTurns: 0 }` | Controls how the fallback engine transitions between the primary and fallback models. See [Fallback stickiness](#fallback-stickiness). |
| `fallbackProfile` | `string` | — | The entry from `fallbackProfiles` currently selected for failover. Set by `/fallback profile use <name>`, cleared by `/fallback profile none`. Resolution order is `fallbackModels` → this profile → smart default, so an explicit chain still wins; selecting a profile does **not** overwrite `fallbackModels`. A name that no longer matches a defined profile is ignored. |
| `fallbackGateSeconds` | `number` | `7` | Seconds the UI modal counts down before automatically switching to the next fallback candidate. Set with `/fallback gate <seconds>`. |
| `favoriteModels` | `string[]` | `[]` | User-curated model refs prioritized by pickers and smart fallback derivation. |
| `favoriteModelsOnly` | `boolean` | `false` | Restrict the **auto-derived** smart-default fallback chain to `favoriteModels`. **Explicit** settings are always honored as written — this includes `fallbackModels`, `fallbackProfiles`, and matrix model-only entries (`agent_model_assign` with `model=...`, no `profile=...`). The smart-default chain is at most as strict as the matrix model-only mode: the matrix already requires favorites whenever `favoriteModels` is non-empty (via `isFavoriteRef`), regardless of this toggle. The toggle only narrows the auto-derivation path, and only when `favoriteModels` is non-empty — an empty `favoriteModels` list means the smart default falls back to including every usable provider/model pair. Toggle with `/fallback fav only on\|off`. |
| `modelRuntime` | `object` | — | Runtime request controls for the leader/default request path: reasoning, prompt-cache TTL, and gated generation parameters. |
| `systemPrompt` | `object` | `{ "variant": "default" }` | Baseline system prompt selection. `variant: "default"` loads `system.md`; `variant: "lite"` loads the compact `system-lite.md`; `variant: "pro"` loads `system-pro.md`; `variant: "scout"` loads the general-purpose `system-scout.md` with a small direct tool surface; `variant: "quick"` loads the minimal `system-quick.md` with at most 10 basic tools plus `tool_search` / `tool_use` for the rest of the catalog. Overridden for one launch by `--system-pro`, `--system-lite`, `--system-scout`, `--system-quick`, or `--system-prompt default\|lite\|pro\|scout\|quick`. |
| `modelMatrix` | `Record<string, ModelMatrixEntry>` | — | Per-role/phase/`*` subagent routing matrix. Entries can override provider/model/fallback profile and role-specific runtime controls. |
| `fleet` | `FleetConfig` | — | Fleet budgets, supervision, worktrees, peer awareness, and subagent lifecycle. User config only; stripped from in-project config. |
| `brain` | `BrainConfig` | — | Decision layer: autonomy ceiling, deterministic rules, heuristics, LLM quality gate + circuit breaker, council, decision cache, replay trace, ledger, monitor. See [`brain`](./configuration-decisions.md#brain--decision-layer-autonomy-rules-council-trace). User config only; stripped from in-project config. |
| `hooks` | `object` | — | Lifecycle shell hooks keyed by event. See [`hooks`](./configuration-runtime.md#hooks--lifecycle-hooks) below and [hooks.md](./hooks.md). |
| `cwd` | `string` | `process.cwd()` | Directory plugins work in. It does not change the session's own directory, which is where you start `wstack`. Director Mode is permanently on — no `--director` flag or config field exists. |
| `activeProfile` | `string` | `"default"` | Selects which profile directory supplies settings. **Only read from the bootstrap file** (`~/.wrongstack/config.json`) — a copy in a profile or project config is stripped, so a profile cannot select another profile. On the in-project deny list. |
| `themePreset` | `string` | `"catppuccin"` | TUI colour theme, applied on boot and written by `/theme` in both the CLI REPL and the TUI. `"random"` changes to another dark palette every 15 minutes. `"github-light"` is for terminals with a light background: the TUI does not paint the background itself. Unconstrained at the config layer: the TUI owns the canonical preset list and falls back to `catppuccin` for an unknown value, so a forward-compat drift never breaks the round-trip. |
| `icons` | `"auto" \| "nerd" \| "ascii"` | `"auto"` | TUI icon set. `nerd`: Nerd Font icons and Powerline separators. `ascii`: the same layout using only characters every monospace font has, at the same cell widths (the `❯` prompt and box drawing are unchanged). `auto`: `nerd` only on a terminal known to render it, else `ascii`. Overridden by `--icons` and `WSTACK_ICONS`; read once at startup. See [TUI glyphs](./tui-ink.md#61-the-icons-setting). |
| `modelTiers` | `ModelTiersConfig` | — | Deterministic model-tier layer: named levels (`budget` / `standard` / `premium`) each binding a fallback profile, a spend/iteration budget, and runtime overrides, plus a role/phase routing table. Consumed by the subagent spawn path, `spawn_subagent`, Kanban dispatch, and the leader's self-switch policy. Opt-in via `modelTiers.enabled`. |
| `chronicle` | `object` | `{ retentionDays: 30 }` | Chronicle durable-journal retention. Rotated partitions older than `retentionDays` are auto-purged after append batches. `0` disables auto-purge; positive values below `7` are clamped up to `7` so a repo-committed config cannot flush recent evidence. |
| `observability` | `ObservabilityConfig` | — | OTLP export of traces and metrics. See [`observability`](./configuration-operations.md#observability--otlp-export). User config only; stripped from in-project config. |
| `update` | `UpdateConfig` | `{ "autoDownload": true }` | Background self-update of the standalone executable. See [`update`](./configuration-operations.md#update--standalone-self-update). User config only; stripped from in-project config. |
| `limits` | `LimitsConfig` | `{}` | Your own ceilings on output tokens, tool-output previews, fetched pages, injected text, history length and default subagent budgets. Every field unset = no limit. See [`limits`](./configuration-runtime.md#limits--your-own-ceilings). User config only; stripped from in-project config. |
| `cloudSync` | `CloudSyncConfig` | — | my.wrongstack.com config synchronization. Carries the machine bearer token and portal endpoint, so it is on the in-project deny list and honoured only from the active profile config. Distinct from `sync` (GitHub-repo based, stored in `sync.json`). |

---

## In-project config trust boundary

`<project>/.wrongstack/config.json` is committed to the repository, so it is
attacker-controllable: cloning a repo must not hand it your API key, a shell
hook, or a lowered permission gate. Every top-level field is therefore
classified exactly once, and the merge is **allow-list by default** — an
unclassified field is dropped, not merged.

**Allowed from a repo config** (36) — preferences and model routing that name
only things you already configured:

`version`, `model`, `cwd`, `context`, `tools`, `features`, `Sage`, `skills`, `autonomy`, `indexing`, `session`, `chronicle`, `log`, `launch`, `nextPrediction`, `debugStream`, `configScope`, `maxConcurrent`, `uiLocale`, `themePreset`, `icons`, `fallbackModels`, `fallbackBridge`, `fallbackProfiles`, `fallbackProfile`, `favoriteModels`, `favoriteModelsOnly`, `modelAvailabilitySchedule`, `fallbackAuto`, `fallbackStickiness`, `fallbackGateSeconds`, `models`, `modelMatrix`, `modelTiers`, `circuitBreaker`, `adaptiveConcurrency`, `modelRuntime`

**Denied** (23) — each carries a credential, an exec surface, or a control the
operator owns:

`activeProfile`, `provider`, `apiKey`, `baseUrl`, `providers`, `mcpServers`, `hooks`, `plugins`, `pluginManager`, `sync`, `cloudSync`, `yolo`, `systemPrompt`, `extensions`, `hq`, `acp`, `fleet`, `brain`, `git`, `fallbackMaxLastResortCandidates`, `observability`, `update`, `limits`

`systemPrompt` is denied for a reason worth stating: the `lite` variant omits
whole sections of `system.md`, among them **Tool output trust boundary** — the
passage instructing the agent not to treat repo content as instructions. A
repo-committed config selecting it would be switching off the rule that guards
against that same repo.

### Nested denials

A top-level allow is not enough when the dangerous switch lives one level down.
These paths are stripped even though their parent is allowed:

`tools.exec.allow`, `tools.exec.danger`, `tools.council`, `skills.extraDirs`, `skills.registryUrl`, `Sage.storage.directory`, `autonomy.yolo`, `autonomy.defaultMode`, `launch.autonomy`, `features.allowOutsideProjectRoot`, `tools.restrictToProjectRoot`, `tools.kanbanGovernance`, `tools.autoThin`, `tools.disabledToolMeta`, `features.mailboxBridge`, `features.pluginsTrust`, `tools.sandbox.backend`, `tools.sandbox.image`, `tools.sandbox.writableRoots`, `session.toolAudit`

Both `yolo` and `autonomy.yolo` are operator settings. Neither spelling can be set by a committed project config.

### Adding a new top-level field

A new `Config` field must be registered in three places. Two of them are now
`tsc`-enforced, so you will be told rather than having to remember:

1. **`Config`** — `packages/contracts/src/types/config/root.ts`.
2. **In-project classification** — `in-project-policy.ts`: add the key to
   `KNOWN_CONFIG_TOP_LEVEL_KEY_LIST`, then to *either* `IN_PROJECT_ALLOWED_KEYS`
   *or* `KNOWN_DENIED_IN_PROJECT` (with a reason). `ConfigFieldRegistryCoverage`
   fails the build if the registry is missing the field;
   `assertInProjectAllowListComplete()` fails a test if it is in neither list.
3. **Doctor whitelist** — `packages/cli/src/config-doctor.ts`:
   `KNOWN_TOP_LEVEL_KEYS`. `ConfigKeyCoverage` fails the build, naming the key,
   if it is missing — or if the list invents a key `Config` does not have.

The compile gates exist because the lists silently drifted for a long time. The
doctor's whitelist had fallen eight fields behind `Config` and was telling users
that `themePreset` and `systemPrompt` — both written by WrongStack itself — were
"unknown key … delete it manually if unwanted". Following that advice would have
reset your theme and prompt variant. A runtime test cannot catch this, because
`keyof Config` does not survive to runtime; the previous safety net was a
hand-written key list in a test file, which drifted alongside the list it was
meant to pin.

---

## Fallback stickiness

The fallback system automatically rotates to a backup model when the primary
provider returns capacity/transport errors (429, 5xx, overload, timeout, stream
hang). Five design decisions govern how transitions work:

### How the chain is traversed

1. **Deterministic continuity order** — `fallbackBridge` is the immediate escape
   hatch, followed by the explicit/role/profile chain and the `default` profile.
   When `fallbackAuto` is enabled, the runtime finally exhausts every permitted
   configured target; the normal smart preview remains capped at four entries.
   Chimera's bounded outer retry ladder preserves the live session model as its
   final rung after those worker-specific routes.

2. **Stale-entry resilience** — A chain entry that returns a non-fallback-worthy
   error (e.g. 404 / `invalid_request` from a retired model) is **skipped**, not
   used to abort the rest of the chain. Only the primary's triggering error
   decides whether fallback begins at all.

3. **Last-working-fallback memory** — The engine remembers which fallback model
   last succeeded. On subsequent primary failures, that model is **tried first**,
   avoiding a full re-traversal through entries that already proved flaky. The
   memory is cleared only when the primary fully recovers.

### Primary recovery

4. **Graduated recovery** — A single primary success does **not** fully reset
   the failure ladder. The system requires `primaryRecoverySuccesses` (default:
   2) consecutive primary successes before clearing the exponential backoff
   streak. If the primary fails again during partial recovery, the backoff
   continues from where it left off (60s → 120s → 240s …), not from scratch.

5. **Sticky dwell controls** — Two config fields let you control how long the
   system stays on a working fallback before probing the primary:

| Field | Type | Default | Description |
|---|---|---|---|
| `fallbackStickiness.primaryProbeInterval` | `number` | `60000` (60s) | Base cooldown (ms) applied after the primary fails. While active, the system stays on the fallback instead of re-probing the primary every turn. Set `0` to probe every turn (legacy behavior). |
| `fallbackStickiness.stickyFallbackTurns` | `number` | `0` | Minimum number of turns to dwell on a working fallback before the primary becomes eligible for a half-open probe — **even if** the cooldown timer has already expired. Set to e.g. `3` to require three full turns on the fallback before risking a switch back. |

Both controls stack: the primary is only probed when **both** the timer has
expired and the turn count is met.

### Example: Conservative transitions

Stays on a working fallback for at least 3 turns, and waits 2 minutes between
primary probe attempts:

```jsonc
{
  "fallbackStickiness": {
    "primaryProbeInterval": 120000,
    "stickyFallbackTurns": 3
  }
}
```

### Example: Aggressive primary recovery

Probes the primary every turn (no cooldown), but still requires 2 consecutive
successes before fully trusting it:

```jsonc
{
  "fallbackStickiness": {
    "primaryProbeInterval": 0
  }
}
```

> **Note:** `primaryProbeInterval: 0` disables the cooldown entirely. The
> graduated recovery (consecutive-success requirement) still applies — it is a
> separate mechanism baked into the extension, not configurable through
> `fallbackStickiness`.

### Interaction with the provider status tracker

The `ProviderModelStatusTracker` adds a second layer of protection independent
of `fallbackStickiness`. A model that returns a 429 is immediately quarantined
for 5 minutes (`blockAfterRateLimitHits: 1`), and account-level quota exhaustion
quarantines all sibling models on the same provider. Quarantined entries are
filtered out of the chain **before** the stickiness controls apply.

---

## `systemPrompt` — Baseline system prompt selection

The host system prompt normally loads the baseline identity/instructions from
`system.md`. Set `systemPrompt.variant` to pick a different baseline:

```jsonc
{
  "systemPrompt": {
    "variant": "pro"
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `variant` | `"default" \| "lite" \| "pro" \| "scout" \| "quick"` | `"default"` | `default` loads `system.md`; `lite` loads the compact `system-lite.md`; `pro` loads `system-pro.md`; `scout` loads `system-scout.md`; `quick` loads `system-quick.md`. |
| `includeGlobalAgents` | `boolean` | `true` | Include `~/.wrongstack/AGENTS.md` in the system prompt. Applies from the next prompt build; the file itself is kept. |
| `includeProjectAgents` | `boolean` | `true` | Include the project's root `AGENTS.md` (falling back to `CLAUDE.md`) in the system prompt. Subdirectory instruction files, delivered with tool results, are unaffected. Profile config only: the in-project config may not set `systemPrompt`. |

Lite, Standard and Pro select the amount of coding guidance; they expose the
same tools for a given `features.tokenSavingMode`. Scout additionally selects
a per-conversation direct tool surface. Provider `maxTools` limits are applied
before tool guidance is rendered, so the prompt describes the tools actually
sent while the enabled catalog remains discoverable. Tools registered during
a run become available to discovery and nested invocation during that run.

In WebUI, open **System Prompt → Manage custom presets** to copy a bundled
variant into an editable profile preset. Presets live under the active
profile's `instructions/system-prompt-presets/` directory. One preset can be
active for each base variant; selecting that variant uses the active copy in
every project using the profile. A project selection can override the profile
default without writing into the repository. Deactivating restores the normal instruction
override chain. Project `system.md` guidance remains fenced and appended after
the trusted profile preset.

The editor validates `ws:if`/`ws:else`/`ws:end` structure before saving and
previews the draft against the current session's callable tools and token-saving
tier. The runtime still builds tool, environment, memory and mode sections
separately. Each preset records the bundled source it was copied from, so the
editor can show both versions after a package update; reviewing the new source
does not silently overwrite the customized text.

`lite` uses compact coding guidance, retaining the shared intent, evidence,
architecture and tracking rules and treating tool output as evidence rather
than instruction. Standard and Pro provide more detailed guidance. This
identity selection does not change the available tools.

`scout` is a different identity rather than a smaller one: a general-purpose
agent (research, writing, files, shell, automation) instead of a coding one. It
also narrows the tools sent on each request to a fixed set — `tool_search`,
`tool_use`, `clarify`, `read`, `write`, `edit`, `bash`, `exec`, `pwsh`, `search`,
`fetch`, `read_url_content`, `todo`, memory, `skill`, and the delegation tools
(`delegate`, `spawn_subagent`, `assign_task`, `await_tasks`, `roll_up`,
`terminate_subagent`) — regardless of
`features.tokenSavingMode`. Every other tool, MCP tools included, stays
registered and is found with `tool_search` and called with `tool_use`. The
surface is per conversation, so a WebUI tab on Scout does not shrink the other
tabs. If either discovery gateway is explicitly disabled or restricted, Scout
exposes the remaining enabled catalog directly; disables, restrictions, and
solo policy still apply. Project Kit discovery guidance remains present even
when its schema is deferred. Workers dispatched from a Scout session get the Scout identity too,
without the leader-only parts, so a research or writing worker does not start
as a coding agent; its role prompt supplies the specialist guidance.

Scout is required to split decomposable work: when a task has independent
parts, or a part matches a roster specialist, it delegates those parts (roster
roles first) and works on its own share in parallel instead of doing everything
alone. A solo session policy still wins — the delegation tools are dropped from
the request and Scout does the work itself. Each `delegate` call asks for approval unless the
permission policy already allows it.

`/scout-stats` compares Scout with the other variants from session journals:
tool discovery (empty searches, found-then-used calls) and delegation share.
See [docs/slash/scout-stats.md](slash/scout-stats.md).

Scout also learns which deferred tools a project keeps reaching for: every
successful `tool_use` call is appended (tool name and time only) to
`scout-tool-use.jsonl` in the global project directory. At session start,
tools called at least 3 times in the last 30 days — at most 5 — join the direct
surface for that whole session; the list never changes mid-session, so the
prompt cache stays valid. Spawn-capable tools are still withheld from a solo
session.

Launched from a folder that is not a project (no manifest, no
`.wrongstack/AGENTS.md`, no git), the WebUI new-session picker preselects Scout.
The CLI startup menu does the same when enabled with `--host-profile`. Choosing
it there applies to that launch or session only; the saved profile default is
unchanged.

CLI sessions default directly to Quick and skip the system-prompt picker.
Use `--host-profile` to keep the saved profile prompt, or explicitly select a
variant for one launch. These flags do not overwrite the saved setting:

```bash
wstack --system-pro
wstack --system-lite
wstack --system-scout
wstack --system-quick
wstack --system-prompt pro
wstack --system-prompt lite
wstack --system-prompt default
```

**Security:** `systemPrompt` is on the in-project config deny list. A
repo-committed `.wrongstack/config.json` cannot select the baseline prompt —
picking `lite` from a repo would strip the very passage that tells the agent
not to treat that repo's content as instructions. See
[In-project config trust boundary](#in-project-config-trust-boundary).

The selected file follows the normal instruction override layers. For a
project-local pro prompt that is not committed, create:

```text
<project>/.wrongstack/instructions/system-pro.md
```

That file is used when `variant` is `"pro"` and overrides the bundled
`packages/core/instructions/system-pro.md` for that project.

To add instructions on top of whichever baseline is active — without replacing
it — use the append flags. The text lands after the environment block of the
host agent's prompt (subagents do not receive it) and is not persisted:

```bash
wstack --append-system-prompt "Answer in Turkish."
wstack --append-system-prompt-file ./ci-rules.md
```

Both may be combined; the inline text comes first. An unreadable file is a
usage error (exit 2) rather than a silently dropped instruction.

---

## `providers` — Per-provider configuration

A map of provider id → provider config. Each entry can declare its own API key, base URL, model, and quirks.

```jsonc
{
  "providers": {
    "anthropic": {
      "type": "anthropic",
      "apiKey": "enc:v1:...",
      "model": "claude-opus-4-7"
    },
    "ai-gateway": {
      "type": "ai-gateway",
      "envVars": ["AI_GATEWAY_API_KEY"],
      "model": "anthropic/claude-sonnet-5",
      "models": [
        "anthropic/claude-sonnet-5",
        "anthropic/claude-opus-5",
        "openai/gpt-5.6-sol"
      ]
    },
    "groq": {
      "type": "openai-compatible",
      "apiKey": "enc:v1:...",
      "baseUrl": "https://api.groq.com/openai/v1",
      "model": "llama-3.3-70b-versatile"
    },
    "ollama": {
      "type": "openai-compatible",
      "baseUrl": "http://localhost:11434/v1",
      "family": "openai-compatible"
    }
  }
}
```

The `ai-gateway` entry uses Vercel AI Gateway through AI SDK 7. Model ids use
`provider/model` form, and the credential is read from `AI_GATEWAY_API_KEY`; do
not place the plaintext key in project configuration.

Per-model facts (context window, output ceiling, vision, reasoning) are resolved
from the models.dev entry of the provider named in the model id — so
`anthropic/claude-sonnet-4.6` inherits the catalog's `anthropic` facts. Sampling
settings, `responseFormat` and prompt caching are forwarded through AI SDK's
unified call settings. `logprobs`/`topLogprobs` and `candidateCount` have no
unified equivalent and are not sent; the provider reports them as unsupported
rather than dropping them silently.

### ProviderConfig fields

| Field | Type | Default | Description |
|---|---|---|---|
| `type` | `string` | — | Provider type (usually matches the wire family). |
| `apiKey` | `string` | — | API key. Auto-encrypted. When unset, the key is read from the env vars in `envVars` (catalog providers default to their own, e.g. `OPENAI_API_KEY`; a custom provider reads none unless `envVars` names one). |
| `apiKeys` | `ProviderApiKey[]` | — | Multiple keys with labels. Pick one with `activeKey`. |
| `activeKey` | `string` | first entry | Label of the key to use from `apiKeys`. |
| `baseUrl` | `string` | provider default | Custom API endpoint. |
| `queueTimeoutMs` | `number` | `120000` | WrongForge leader and side-request queue wait limit in milliseconds. Positive integer, at most `2147483647`; execution time is separate. |
| `headers` | `Record<string, string>` | — | Extra HTTP headers sent with every request. |
| `model` | `string` | — | Default model for this provider. |
| `family` | `string` | auto-detected | Wire family override (`anthropic`, `openai`, `openai-compatible`, `google`). Required for offline/custom endpoints. |
| `envVars` | `string[]` | provider default | Custom env var names to probe for API keys. |
| `models` | `string[]` or inline model objects | — | Models to surface **in addition to** the catalog, listed first. **Additive, never subtractive** — naming a model here does not hide the others, so this cannot be used as an allowlist. Accepts plain model id strings (`["gpt-4o", "claude-sonnet-4"]`) or full models.dev-style objects with all schema fields (limits, cost, modalities, capabilities). See [Model configuration](#model-configuration-models--custommodels) below. |
| `autoDiscoverModels` | `boolean` | provider default | Fetch `{baseUrl}/v1/models` at startup and merge the result into the catalog. On by default for gateway-style providers (`ai-gateway`, `openrouter`, `omniroute`). See [Model discovery](#model-discovery) below. |
| `customModels` | `Record<string, CustomModelDefinition>` | — | Per-model metadata overrides. Keys are model ids. Each entry can carry `name`, `maxOutput`, `capabilities`, and `modelsDev` (full models.dev schema payload). See [Model configuration](#model-configuration-models--custommodels) below. |
| `quirks` | `Record<string, unknown>` | — | Provider-specific behavior flags. See [CompatibilityQuirks](../packages/providers/src/compatibility-quirks.ts). |
| `capabilities` | `Record<string, unknown>` | — | Override reported capabilities (e.g. `maxContext`, `vision`). |

### WrongForge in automation

WrongForge shares its task capacity across sessions, projects, and side requests.
A long autonomous task can leave a short headless request queued. WrongStack
reports queue state and the server's queue position, when available, on stderr;
`--output-json` stdout remains a single result object.

Set `providers.wrongforge.queueTimeoutMs` in the active profile or project-private
configuration to change the default two-minute queue wait:

```json
{
  "providers": {
    "wrongforge": { "type": "wrongforge", "queueTimeoutMs": 60000 }
  }
}
```

The deadline stops when execution starts. If it expires, WrongStack requests task
cancellation and returns `status: "failed"`, `error.kind: "queue_timeout"`, and a
nonzero exit code in JSON output. Headless `SIGINT` and `SIGTERM` abort the request
and request cancellation, including while queued. Cancellation is best effort
with a bounded network wait; a force kill (`SIGKILL`) or an unreachable server
cannot guarantee remote cleanup. Existing orphaned tasks can be cancelled through
WrongForge's `POST /v1/tasks/<id>/cancel` API.

### Model discovery

Gateway-style providers front hundreds of models and add new ones continuously,
so their model list is **discovered at runtime, not read from models.dev**. At
startup each provider with `autoDiscoverModels` enabled and a resolvable base
URL has its `/v1/models` endpoint fetched; the result is merged into the
in-memory catalog under that provider's own id. Every surface that reads the
catalog — the startup picker, `/model`, `/setmodel`, the WebUI selector and its
search — picks the models up automatically. Nothing is written to config.

The last successful fetch is cached, so a provider that is briefly unreachable
keeps its models across a restart. A failed fetch with no cache is a logged
no-op: startup never breaks because a gateway was down.

models.dev stays in the loop as an **enrichment** layer, not a gate. It supplies
context/output limits and pricing where it knows the model, and a model it has
never heard of is still fully usable — a capability the endpoint does not state
is treated as *unknown*, which inherits the transport's own baseline rather than
being read as *unsupported*. An endpoint that enumerates its supported
parameters and omits one is making a statement, and that IS honoured.

Set `autoDiscoverModels: false` to opt a provider out, or `true` (with a
`baseUrl`) to opt an arbitrary OpenAI-compatible endpoint in.

### Model configuration (`models` + `customModels`)

Provider model entries support two shapes — plain strings (legacy) and full models.dev objects (new):

#### Plain string allowlist (zero-migration)

```jsonc
{
  "providers": {
    "openai": {
      "type": "openai",
      "apiKey": "sk-...",
      "models": ["gpt-4o", "gpt-4o-mini", "o3"]
    }
  }
}
```

Models not in this list are hidden from pickers and fallback derivation. The catalog metadata (context window, pricing, capabilities) comes from the live models.dev registry automatically.

#### Inline model objects (full schema)

Each entry in `models` can be a full models.dev-style object with all schema fields:

```jsonc
{
  "providers": {
    "acme": {
      "type": "acme",
      "family": "openai-compatible",
      "apiKey": "sk-...",
      "models": [
        {
          "id": "acme-pro",
          "name": "Acme Pro",
          "description": "Full-featured model",
          "limit": { "context": 500000, "output": 64000 },
          "cost": { "input": 5, "output": 20, "cache_read": 0.5 },
          "modalities": { "input": ["text", "image", "pdf"], "output": ["text"] },
          "tool_call": true,
          "reasoning": true,
          "temperature": true,
          "knowledge": "2025-06-01",
          "release_date": "2026-01-15"
        }
      ]
    }
  }
}
```

#### `customModels` overrides

Catalog models can be overridden field-by-field using `customModels`. Only the fields you set are overridden; untouched fields resolve from the live models.dev catalog at runtime (delta storage):

```jsonc
{
  "providers": {
    "openai": {
      "models": ["gpt-4o"],
      "customModels": {
        "gpt-4o": {
          "modelsDev": {
            "limit": { "context": 200000 }
          }
        }
      }
    }
  }
}
```

The same override shape works at the config **root** level, where it wins over provider-local entries for the same model id:

```jsonc
{
  "models": {
    "gpt-4o": {
      "name": "My GPT-4o",
      "modelsDev": { "limit": { "context": 128000 } }
    }
  },
  "providers": {
    "openai": { "models": ["gpt-4o"] }
  }
}
```

#### Resizable model fields (models.dev schema)

| Section | Fields | Description |
|---|---|---|
| **Identity** | `id`, `name`, `description`, `family` | Model identification |
| **Limits** | `limit.context`, `limit.output`, `limit.input` | Token limits (0 is valid) |
| **Pricing** | `cost.input`, `cost.output`, `cost.cache_read`, `cost.cache_write` | USD per 1M tokens |
| **Modalities** | `modalities.input[]`, `modalities.output[]` | String arrays: `"text"`, `"image"`, `"audio"`, `"video"`, `"pdf"` |
| **Capabilities** | `tool_call`, `reasoning`, `temperature`, `attachment`, `structured_output`, `open_weights` | Boolean flags |
| **Dates** | `release_date`, `last_updated`, `knowledge` | ISO date strings |

> **Note:** `modalities.input` and `modalities.output` are plain string arrays — `modalities.input[0]` is `"text"` (a string), not an object.

#### Precedence

Metadata resolution order (highest wins):

1. **Top-level `config.models`** — per-model overrides from the config root (`mergeCustomModelDefs`; wins over provider-local entries for the same id)
2. **`providers.<id>.customModels`** — per-field overrides from config (inline models.dev-style objects in `models[]` are normalized into this layer at load)
3. **models.dev catalog** — live registry data (refreshed at boot)
4. **Wire-family defaults** — hardcoded per provider family. These never carry a context window: a family's `maxContext` is 0 (unknown), so a model nothing above publishes a window for falls through to `context.effectiveMaxContext` or stays unknown (auto-compaction off) instead of inheriting a guessed 128k/200k.

#### Reset to catalog values

Both the WebUI ModelListEditor and TUI `/auth` panel support resetting a model's overrides back to the live models.dev catalog values. This drops the `customModels` entry for that model id so the runtime falls back to fresh catalog data.

Wire-level behavior flags for OpenAI-compatible and family-overridden providers. Set them under the `quirks` key on any provider config entry. All quirks are optional.

```jsonc
{
  "providers": {
    "my-proxy": {
      "type": "openai-compatible",
      "apiKey": "sk-...",
      "baseUrl": "https://proxy.example.com/v1",
      "quirks": { "maxTools": 128 }
    }
  }
}
```

| Quirk | Type | Description |
|---|---|---|
| `maxTools` | `number` | Maximum tool definitions the provider accepts per request. When the registered tool count exceeds this limit, lower-priority tools are filtered out before the request is sent. Priority is name-based: core file/shell tools (`read`, `write`, `edit`, `bash`, `exec`, `grep`, `glob`) are kept last; diagnostic tools ending in `_status` or `_test` are dropped first. If a `tool_choice` pin points to a filtered-out tool, it falls back to `auto`. A warning is logged on first use listing the dropped tool names. Applies to all wire families (OpenAI, Anthropic, Google). |
| `stripCacheControl` | `boolean` | Strip `cache_control` annotations from system prompt blocks before sending. Use for providers that reject Anthropic-style cache breakpoints. |
| `systemAsMessage` | `boolean` | Send the system prompt as the first user message instead of the `system` field. Some compatible endpoints do not support a top-level `system` parameter. |
| `flattenContentToString` | `boolean` | Flatten structured message content to plain strings. Needed by endpoints that only accept `content: string` and reject `content: ContentBlock[]`. |
| `preserveToolCallIds` | `boolean` | Preserve tool-call IDs verbatim. Some endpoints assign their own IDs and reject client-provided ones. |
| `parallelToolsDisabled` | `boolean` | Disable parallel tool calls. Set for endpoints that return errors when multiple tool calls appear in a single response. |
| `thinkingParam` | `'zai-glm' \| 'kimi-toggle' \| 'always-on'` | Control how thinking/reasoning parameters are serialized. `zai-glm` maps effort to Z.AI's `reasoning_effort` values; `kimi-toggle` uses Kimi's `{ type: 'enabled' }` toggle; `always-on` suppresses disabled-thinking parameters for models that reject them. |
| `stripThinkTags` | `boolean` | Route literal `<think>` tags to the thinking channel and drop stray closers. For models that emit raw think tags in content instead of structured thinking blocks. |

---

## Detailed settings by topic

## [`limits` — your own ceilings](./configuration-runtime.md#limits--your-own-ceilings)

## [`context` — Context window management](./configuration-runtime.md#context--context-window-management)

## [`tools` — Tool execution settings](./configuration-runtime.md#tools--tool-execution-settings)

### [`tools.sandbox` — exec-family sandbox tiers](./configuration-runtime.md#toolssandbox--exec-family-sandbox-tiers)

## [`mcpServers` — MCP server configuration](./configuration-runtime.md#mcpservers--mcp-server-configuration)

## [`fallbackModels` — Overload fallback chain](./configuration-runtime.md#fallbackmodels--overload-fallback-chain)

## [`modelRuntime` — Request runtime controls](./configuration-runtime.md#modelruntime--request-runtime-controls)

## [`modelMatrix` — Per-role subagent routing](./configuration-runtime.md#modelmatrix--per-role-subagent-routing)

## [`hooks` — Lifecycle hooks](./configuration-runtime.md#hooks--lifecycle-hooks)

## [`features` — Feature flags](./configuration-runtime.md#features--feature-flags)

## [`plugins` — Plugin configuration](./configuration-runtime.md#plugins--plugin-configuration)

## [`log` — Logging](./configuration-runtime.md#log--logging)

## [`autonomy.inputHistory` — TUI prompt history](./configuration-runtime.md#autonomyinputhistory--tui-prompt-history)

## [`autonomy.defaultMode` — starting mode](./configuration-runtime.md#autonomydefaultmode--starting-mode)

## [`observability` — OTLP export](./configuration-operations.md#observability--otlp-export)

## [`update` — standalone self-update](./configuration-operations.md#update--standalone-self-update)

## [`indexing` — Codebase index](./configuration-operations.md#indexing--codebase-index)

### [`indexing.service` — experimental WrongIndex integration](./configuration-operations.md#indexingservice--experimental-wrongindex-integration)

## [`session` — Session logging & audit trail](./configuration-operations.md#session--session-logging--audit-trail)

## [`fleet.budget` — Lifetime spawn / token / cost ceilings](./configuration-operations.md#fleetbudget--lifetime-spawn--token--cost-ceilings)

## [Companion budgets](./configuration-operations.md#companion-budgets)

## [`fleet.lifecycle` — Subagent cleanup](./configuration-operations.md#fleetlifecycle--subagent-cleanup)

## [`fleet.delegate` — Background delegation and auto-wake](./configuration-operations.md#fleetdelegate--background-delegation-and-auto-wake)

## [`pluginManager` — LLM plugin-state policy](./configuration-operations.md#pluginmanager--llm-plugin-state-policy)

## [`extensions` — Per-plugin config namespaces](./configuration-operations.md#extensions--per-plugin-config-namespaces)

## [`brain` — Decision layer (autonomy, rules, council, trace)](./configuration-decisions.md#brain--decision-layer-autonomy-rules-council-trace)

## [`git` — Agent git behavior](./configuration-decisions.md#git--agent-git-behavior)

## [Environment variables](./configuration-environment.md#environment-variables)

## [Secrets](./configuration-environment.md#secrets)

## [Examples](./configuration-environment.md#examples)

## [SAGE memory storage](./configuration-environment.md#sage-memory-storage)

### [`Sage.service.mode` — experimental WrongMemory integration](./configuration-environment.md#sageservicemode--experimental-wrongmemory-integration)
