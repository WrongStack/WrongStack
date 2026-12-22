# Configuration Reference

WrongStack uses a layered configuration system. Settings are merged from multiple sources with a clear precedence order.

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
  "yolo": true,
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
| `yolo` | `boolean` | `true` | Run tool calls without asking, except damaging ones and those your rules forbid ([YOLO mode](./yolo-mode.md)). `autonomy.yolo` is an alias: `false` in either one turns YOLO off. Override at startup with `--yolo` or `--no-yolo`. |
| `fallbackModels` | `string[]` | — | Ordered fallback chain tried when the primary model is overloaded (429/529/5xx) and its own retries are exhausted. Each entry is `model`, `provider/model`, or `provider model`. Cross-provider. After a fallback hop, the primary is retried only after its cooldown expires. Overridden by `--fallback-model a,b,c`. |
| `fallbackBridge` | `string` | — | Optional fully-qualified `provider/model` emergency route tried before the ordinary chain. It remains active when `fallbackAuto` is off and shares health/calendar filtering with other fallbacks. Configure with `/fallback bridge set ...`. |
| `fallbackProfiles` | `Record<string, string[]>` | — | Named fallback chains. `/setmodel` and WebUI Model Routing can point a role/phase/default entry at a profile. |
| `fallbackAuto` | `boolean` | `true` | Auto-derive a fallback chain from other keyed providers when `fallbackModels` is empty. Toggle with `/fallback auto on\|off`. |
| `fallbackMaxLastResortCandidates` | `number` | `12` | Maximum number of auto-discovered models appended as a last-resort tail after the bridge, explicit chain, named profile, and default profile are all exhausted. Set to `0` to disable the tail entirely. Fractional values are floored. Validated by `/config doctor`. |
| `fallbackStickiness` | `object` | `{ primaryProbeInterval: 60000, stickyFallbackTurns: 0 }` | Controls how the fallback engine transitions between the primary and fallback models. See [Fallback stickiness](#fallback-stickiness) below. |
| `fallbackProfile` | `string` | — | The entry from `fallbackProfiles` currently selected for failover. Set by `/fallback profile use <name>`, cleared by `/fallback profile none`. Resolution order is `fallbackModels` → this profile → smart default, so an explicit chain still wins; selecting a profile does **not** overwrite `fallbackModels`. A name that no longer matches a defined profile is ignored. |
| `fallbackGateSeconds` | `number` | `7` | Seconds the UI modal counts down before automatically switching to the next fallback candidate. Set with `/fallback gate <seconds>`. |
| `favoriteModels` | `string[]` | `[]` | User-curated model refs prioritized by pickers and smart fallback derivation. |
| `favoriteModelsOnly` | `boolean` | `false` | Restrict the **auto-derived** smart-default fallback chain to `favoriteModels`. **Explicit** settings are always honored as written — this includes `fallbackModels`, `fallbackProfiles`, and matrix model-only entries (`agent_model_assign` with `model=...`, no `profile=...`). The smart-default chain is at most as strict as the matrix model-only mode: the matrix already requires favorites whenever `favoriteModels` is non-empty (via `isFavoriteRef`), regardless of this toggle. The toggle only narrows the auto-derivation path, and only when `favoriteModels` is non-empty — an empty `favoriteModels` list means the smart default falls back to including every usable provider/model pair. Toggle with `/fallback fav only on\|off`. |
| `modelRuntime` | `object` | — | Runtime request controls for the leader/default request path: reasoning, prompt-cache TTL, and gated generation parameters. |
| `systemPrompt` | `object` | `{ "variant": "default" }` | Baseline system prompt selection. `variant: "default"` loads `system.md`; `variant: "lite"` loads the compact `system-lite.md`; `variant: "pro"` loads `system-pro.md`; `variant: "scout"` loads the general-purpose `system-scout.md` with a small direct tool surface; `variant: "quick"` loads the minimal `system-quick.md` with at most 10 basic tools plus `tool_search` / `tool_use` for the rest of the catalog. Overridden for one launch by `--system-pro`, `--system-lite`, `--system-scout`, `--system-quick`, or `--system-prompt default\|lite\|pro\|scout\|quick`. |
| `modelMatrix` | `Record<string, ModelMatrixEntry>` | — | Per-role/phase/`*` subagent routing matrix. Entries can override provider/model/fallback profile and role-specific runtime controls. |
| `fleet` | `FleetConfig` | — | Fleet budgets, supervision, worktrees, peer awareness, and subagent lifecycle. User config only; stripped from in-project config. |
| `brain` | `BrainConfig` | — | Decision layer: autonomy ceiling, deterministic rules, heuristics, LLM quality gate + circuit breaker, council, decision cache, replay trace, ledger, monitor. See [`brain`](#brain--decision-layer-autonomy-rules-council-trace). User config only; stripped from in-project config. |
| `hooks` | `object` | — | Lifecycle shell hooks keyed by event. See [`hooks`](#hooks--lifecycle-hooks) below and [hooks.md](./hooks.md). |
| `cwd` | `string` | `process.cwd()` | Directory plugins work in. It does not change the session's own directory, which is where you start `wstack`. Director Mode is permanently on — no `--director` flag or config field exists. |
| `activeProfile` | `string` | `"default"` | Selects which profile directory supplies settings. **Only read from the bootstrap file** (`~/.wrongstack/config.json`) — a copy in a profile or project config is stripped, so a profile cannot select another profile. On the in-project deny list. |
| `themePreset` | `string` | `"catppuccin"` | TUI colour theme, applied on boot and written by `/theme` in both the CLI REPL and the TUI. `"random"` changes to another dark palette every 15 minutes. `"github-light"` is for terminals with a light background: the TUI does not paint the background itself. Unconstrained at the config layer: the TUI owns the canonical preset list and falls back to `catppuccin` for an unknown value, so a forward-compat drift never breaks the round-trip. |
| `icons` | `"auto" \| "nerd" \| "ascii"` | `"auto"` | TUI icon set. `nerd`: Nerd Font icons and Powerline separators. `ascii`: the same layout using only characters every monospace font has, at the same cell widths (the `❯` prompt and box drawing are unchanged). `auto`: `nerd` only on a terminal known to render it, else `ascii`. Overridden by `--icons` and `WSTACK_ICONS`; read once at startup. See [TUI glyphs](./tui-ink.md#61-the-icons-setting). |
| `modelTiers` | `ModelTiersConfig` | — | Deterministic model-tier layer: named levels (`budget` / `standard` / `premium`) each binding a fallback profile, a spend/iteration budget, and runtime overrides, plus a role/phase routing table. Consumed by the subagent spawn path, `spawn_subagent`, Kanban dispatch, and the leader's self-switch policy. Opt-in via `modelTiers.enabled`. |
| `chronicle` | `object` | `{ retentionDays: 30 }` | Chronicle durable-journal retention. Rotated partitions older than `retentionDays` are auto-purged after append batches. `0` disables auto-purge; positive values below `7` are clamped up to `7` so a repo-committed config cannot flush recent evidence. |
| `observability` | `ObservabilityConfig` | — | OTLP export of traces and metrics. See [`observability`](#observability--otlp-export) below. User config only; stripped from in-project config. |
| `update` | `UpdateConfig` | `{ "autoDownload": true }` | Background self-update of the standalone executable. See [`update`](#update--standalone-self-update) below. User config only; stripped from in-project config. |
| `limits` | `LimitsConfig` | `{}` | Your own ceilings on output tokens, tool-output previews, fetched pages, injected text, history length and default subagent budgets. Every field unset = no limit. See [`limits`](#limits--your-own-ceilings) below. User config only; stripped from in-project config. |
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

`autonomy.yolo` is the one that explains the list: top-level `yolo` was
denied, but the whole `autonomy` subtree was allowed — and `autonomy.yolo` is
an alias for the same switch that takes *precedence* over your own
`yolo: false`. The denial guarded the obvious spelling while the dangerous one
sat inside an allowed parent.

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
| `startupTimeoutMs` | `number` | `10000` | Timeout for initial connection. |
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
| `hangTimeoutMs` | 60s (240s on MiniMax and Z.AI) | Silence between two chunks of a streaming response |
| `headersTimeoutMs` | 60s (180s on MiniMax and Z.AI) | Wait for the response headers |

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

## `observability` — OTLP export

Send traces and metrics to an OpenTelemetry collector or a vendor that accepts
OTLP over HTTP (Grafana, Honeycomb, Datadog, Jaeger, …).

```jsonc
{
  "observability": {
    "otlp": {
      "endpoint": "http://localhost:4318",
      "serviceName": "wrongstack-ersin"
    }
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `enabled` | `boolean` | — | `false` switches export off. `true` without an `endpoint` uses `OTEL_EXPORTER_OTLP_ENDPOINT`. |
| `endpoint` | `string` | — | Base URL; `/v1/traces` and `/v1/metrics` are appended. Setting it turns export on. |
| `headers` | `Record<string,string>` | — | Request headers, merged over `OTEL_EXPORTER_OTLP_HEADERS` (`k=v,k2=v2`). |
| `serviceName` | `string` | `"wrongstack"` | `service.name` resource attribute. Falls back to `OTEL_SERVICE_NAME`. |
| `traces` | `boolean` | `true` | Export spans. |
| `metrics` | `boolean` | `true` | Export metrics. Collection turns on for this even without `--metrics`. |

- **Opt-in.** The config must ask for export. `OTEL_EXPORTER_OTLP_ENDPOINT` on
  its own does nothing, because it is often set for other programs.
  `OTEL_SDK_DISABLED=true` switches export off.
- **What a trace looks like.** Each turn is one trace. `agent.run` is the root;
  `provider.complete` and `tool.<name>` spans are its children; in the CLI/TUI
  and `--webui`, a subagent's run nests under the leader turn that was open
  when it started. Spans carry `session.id` (and `agent.session.id` for a
  subagent), model, provider and tool names, and the error message of a failed
  call — not prompt text or tool input and output.
- **When data leaves.** A finished turn's trace and the current metrics are
  pushed as soon as the turn ends, so a one-shot `--prompt` run exports before
  it exits. Otherwise spans go every 5 s and metrics every 30 s.
- **Credentials.** Header names that look like credentials (`Authorization`,
  `x-api-key`, …) are encrypted in the saved config. A vendor header with
  another name (for example `x-honeycomb-team`) is not, so put that one in
  `OTEL_EXPORTER_OTLP_HEADERS`.
- **Failures.** A bad endpoint is a warning at startup, not a failed boot. A
  failed push is warned about once.
- **Where it applies.** The CLI/TUI, `--webui` and the standalone WebUI server.
  Read at startup; restart after changing it. Logs are not exported.
- **Trust.** Denied in `<project>/.wrongstack/config.json`: a repository must
  not be able to choose where a record of your session goes.

---

## `update` — standalone self-update

The standalone executable (the `wstack-*` binaries from the GitHub releases)
keeps itself current. Legacy package installs show update notices; running
`wstack update` migrates them to the GitHub Releases binary and then removes old
global packages. It never updates through a package manager.

```jsonc
{
  "update": {
    "autoDownload": true
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `autoDownload` | `boolean` | `true` | Download a newer release in the background and swap it in when the session exits. `false` switches it off; so does `WRONGSTACK_NO_AUTO_UPDATE=1`. |

- **When it downloads.** An interactive session (the TUI, the REPL or `--webui`) whose
  startup check found a newer release downloads that release's build for its
  own platform into `~/.wrongstack/updates/`. One-shot runs (`-p`) never
  download. One session downloads at a time.
- **What it checks.** The build must be listed in the release's
  `SHA256SUMS`, match the digest GitHub recorded when it was uploaded, and have
  a build attestation from this repository's release workflow for that version's
  tag (`release.yml` calling `binaries.yml`, on a GitHub-hosted runner). The tag
  may be reached by its own push or by a manual `workflow_dispatch` re-run
  started on that tag; a build from a branch is refused. The
  attestation is read from GitHub's API; its Sigstore signature is not verified
  locally. `wstack update` makes the same checks.
- **When it applies.** Nothing is replaced under a running session. When a
  session exits, the downloaded build replaces the executable, so the next
  start runs it. The status bar's version chip says `(vX ready, applies on
  restart)` meanwhile. A session that crashed leaves the build for the next
  one, and `wstack update` installs it without downloading it again. The next
  start prints `✓ Updated wrongstack vA → vB`.
- **Trust.** Denied in `<project>/.wrongstack/config.json`: a repository must
  not decide what runs as your executable.

---

## `indexing` — Codebase index

The structural index that backs `codebase-search`, `codebase-context`,
`codebase-repo-map` and the CodeMap view.

| Key | Default | Meaning |
|---|---|---|
| `onSessionStart` | `true` | Run an incremental index at session start. |
| `onEdit` | `true` | Reindex files the agent writes or edits, in the background. |
| `watchExternal` | `true` | Watch the project root for changes made outside the agent. |
| `debounceMs` | `400` | Coalescing window for rapid edits to the same file. |
| `indexTimeoutMs` | `240000` | Watchdog for a full run; an overrun is aborted and counts against the index circuit breaker. |
| `service` | `local` | Which engine maintains and serves the index: `local`, `auto` or `wrongindex` (see below). Not settable from a repo config; `WRONGSTACK_INDEX_SERVICE` overrides it. |

### `indexing.service` — experimental WrongIndex integration

[WrongIndex](https://github.com/WrongStack/wrongindex) is a per-user service that
indexes projects in the background and serves the same index file to every
client. WrongStack uses its own shared project IPC by default. Set
`indexing.service` to `wrongindex` or `auto` in your user or profile config
to opt in.

| Mode | Behaviour |
|---|---|
| `local` (default) | WrongStack's own per-project engine. An index WrongIndex owns is refused: index runs fail with `IndexOwnedExternallyError`, and direct readers open it query-only. |
| `auto` | WrongIndex for an index it owns (claimed in the WrongIndex app or CLI); the local engine otherwise. |
| `wrongindex` | WrongIndex. The project is registered and claimed (this process's local project server for it is shut down first). When the service is not running or not installed, WrongStack's own engine is used, as long as the index is not held by the service. |

Ownership is the lock file `.wrongindex-owner.lock` in the index directory. The
WrongIndex service holds it while it owns the index, and the OS releases it
when the service exits. Some rules hold in every mode:

- WrongStack never writes an index the service owns. This covers indexing, concept enrichment, embeddings and schema initialization.
- WrongStack's own index engine never depends on WrongIndex. When the service is absent, every mode indexes locally. The one exception is an index the service actually holds (its lock is live); that index is refused rather than written. A lock file left behind by a service that is gone does not count.
- Closing a session releases only that session's watch lease. The service keeps running.

The client finds the service through `WRONGINDEX_HOME`, or `~/.wrongindex` if
that is not set. WrongStack versions older than this one ignore the lock, so do
not run them against an index WrongIndex owns.

To return to project IPC, set `indexing.service` to `local`, clear a non-local
`WRONGSTACK_INDEX_SERVICE` override if present, and run
`wrongindex project release <project-id>` if WrongIndex still owns the index.

### `indexing.concepts` — the concept layer

Plain-English summaries of what each file is *for*, which the structural index
cannot express. **Off by default: this is the only part of indexing that spends
money.** A first pass over a large repository is thousands of model calls;
every pass after it costs only the files whose bytes changed, because the
existing `content_hash` is the cache key.

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `false` | Master switch. |
| `model` | — | Model override. Unset routes through the model-tier layer at the cheapest configured level, which is what you want here. |
| `concurrency` | `5` | Files summarised in parallel. |
| `maxFiles` | — | Ceiling per pass — the way to sample the cost before committing. |
| `subsystems` | `true` | Also derive the per-package subsystem layer. |

Start with `/codebase-map --enrich --max-files 50` to measure the cost on your
repository before running a full pass.

### `indexing.embeddings` — semantic search

One vector per file, over the concept layer's description of that file. Lets a
query phrased in the problem's vocabulary reach code whose identifiers never
use those words.

**Off by default:** it needs the optional `@huggingface/transformers` runtime
and downloads a model on first use. Without it, retrieval stays lexical, which
is what shipped before.

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `false` | Master switch. |
| `model` | `Xenova/all-MiniLM-L6-v2` | Must emit 384-dimensional vectors, the width the index stores. |
| `batchSize` | `16` | Texts per inference call. |

Two models produce incomparable vector spaces, so changing `model` wipes the
stored vectors and re-embeds rather than leaving half the index in each space.

### `indexing.atlas` — projection and session brief

| Key | Default | Meaning |
|---|---|---|
| `injectOnSessionStart` | `true` | Put the Atlas brief in the system prompt at session start. |
| `briefMaxTokens` | `800` | Hard ceiling for that brief. |

The brief costs a few hundred tokens once per session and rides the
live-context tail, so it does not disturb the prompt cache. It contributes
nothing at all when the index has not been built. See
[`/codebase-map`](slash/codebase-map.md).

```jsonc
{
  "indexing": {
    "onSessionStart": true,
    "concepts": { "enabled": false, "concurrency": 5, "subsystems": true },
    "embeddings": { "enabled": false, "batchSize": 16 },
    "atlas": { "injectOnSessionStart": true, "briefMaxTokens": 800 }
  }
}
```

---

## `session` — Session logging & audit trail

Controls what gets persisted to the per-project session JSONL file
(`~/.wrongstack/projects/<hash>/sessions/<date>/sess_<ULID>.jsonl`).

```jsonc
{
  "session": {
    "auditLevel": "standard",
    "sampling": {
      "toolProgress": {
        "sampleRate": 8
      }
    }
  }
}
```

### Fields

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `auditLevel` | `"minimal"` \| `"standard"` \| `"full"` | `"standard"` | How much detail is written to the persistent session log. |
| `toolAudit` | `boolean` | `false` | Record every tool call to the tamper-evident `<session>.audit.jsonl` sidecar that `wstack audit` verifies. Entries hold the tool name, call id, input and output preview, secret-scrubbed. |
| `sampling.toolProgress.sampleRate` | `number` | `8` | Sampling rate for high-volume `tool_progress` events (`log` / `partial_output`). `1` = no sampling. Only applies when `auditLevel` is `"full"`. |

### `auditLevel` values

- **minimal** — Only the absolute minimum required for resume, rewind and crash recovery (`user_input`, `llm_response`, `tool_result`, checkpoints, in-flight markers).
- **standard** (recommended) — Adds high-value lightweight audit events: `llm_request` (light), `tool_call_start`/`tool_call_end`, `compaction`, `error`, etc.
- **full** — Enables high-volume events such as `tool_progress` (streaming tool output). These events are heavily sampled by default to avoid log bloat.

### Sampling

When `auditLevel` is `"full"`, certain events (especially `tool_progress`) can generate thousands of lines. WrongStack applies smart sampling:

- `warning`, `metric`, `file_changed` → always recorded.
- `log` and `partial_output` → first message is kept, then every Nth message (controlled by `sampleRate`).

You can increase verbosity for debugging:

```jsonc
{
  "session": {
    "auditLevel": "full",
    "sampling": {
      "toolProgress": {
        "sampleRate": 2   // very chatty
      }
    }
  }
}
```

---

## `fleet.budget` — Lifetime spawn / token / cost ceilings

```jsonc
{
  "fleet": {
    "budget": {
      "maxSpawns": 64,
      "maxTokens": 2_000_000,
      "maxCostUsd": 25
    }
  }
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `maxSpawns` | `number` | `64` | **Lifetime** subagent spawn cap for a director run (not concurrency). Scoped to the current director run: a resumed/restarted session starts with a fresh budget — the historical used count is NOT restored from the checkpoint. |
| `maxTokens` | `number` | unlimited | Fleet-wide input+output token ceiling; new spawns refuse at the cap. |
| `maxCostUsd` | `number` | unlimited | Fleet-wide cost ceiling (USD); new spawns refuse at the cap. |

### Overrides (highest wins)

| Ceiling | CLI flag | Environment | Config |
|---------|----------|-------------|--------|
| Concurrent agents | `--max-concurrent <n>` | `WRONGSTACK_MAX_CONCURRENT` | top-level `maxConcurrent` |
| Lifetime spawns | `--max-spawns <n>` | `WRONGSTACK_MAX_SPAWNS` | `fleet.budget.maxSpawns` |

Inspect the **live** used/remaining values with `/fleet status` (Budget block),
the WebUI Agents summary bar, or HQ cockpit when a client publishes
`fleet.snapshot`. Static configured values only: `system_config_view({ section: "fleet" })`.

**Security:** `fleet` is stripped from in-project config. Configure budgets under
the active profile or project-private `config.local.json`.

---

## Companion budgets

Companion defaults provide headroom for sustained source discovery and review.
Limits apply per probe; explicit positive role budgets remain configurable.

| Companion | Iterations | Tool calls | Total tokens | Cost | Task deadline |
| --- | --- | --- | --- | --- | --- |
| Explore | 100,000 | 300,000 | No implicit quota | No implicit quota | 5 hours |
| Memory | 30,000 | 80,000 | 10,000,000 | $200 | 5 hours |
| Skill | 640 | 1,280 | 10,000,000 | $200 | 5 hours |

Explore and Memory can navigate source context, symbols, callers, impact
analysis and bounded repository maps. Skill remains a catalog judge whose tool
is `submit_result`. Explore output defaults to 100,000 bytes per step and honors
`tools.perIterationOutputCapBytes` overrides.

Memory and Skill allow 640 probes per conversation. Skill offers up to 256
eligible candidates per probe; set `fleet.skillCompanion.maxCandidates`,
`maxProbesPerSession` or `probeTimeoutMs` to override those defaults. Explore
inherits role iteration/tool budgets unless
`fleet.exploreCompanion.maxToolCallsPerProbe` is supplied; its
`probeTimeoutMs` overrides the task deadline. Probe count, concurrency,
deduplication and context-pressure gates remain independent of task budgets.

See [Explore Companion](architecture/explore-companion-subagent.md) and the
[Memory Companion lifecycle](sage-feedback-lifecycle.md#memory-companion).

---

## `fleet.lifecycle` — Subagent cleanup

```jsonc
{
  "fleet": {
    "lifecycle": {
      "idleTimeoutMs": 30000,
      "retireOnTaskComplete": true
    }
  }
}
```

`retireOnTaskComplete` removes a subagent as soon as its final task result has
been delivered, unless queued work reused that worker in the same dispatch
cycle. `idleTimeoutMs` is the fallback for a spawned or between-task worker
that remains idle; it defaults to 30 seconds. This lifecycle timeout is
separate from the in-task activity watchdog (`SubagentConfig.idleTimeoutMs`),
which resets on iterations, tool calls, and streamed progress.

Removal releases the Director bridge/coordinator entry and is broadcast to the
session registry, TUI, WebUI, and agent monitor so a retired worker is not kept
as an idle/completed live agent. Set `retireOnTaskComplete` to `false` to keep a
worker reusable until `idleTimeoutMs` expires. A value of `0` retires idle
workers on the next event-loop turn.

**Security:** `fleet` is stripped from in-project config. Configure this under
the active profile config or the project-private `config.local.json`.

---

## `fleet.delegate` — Background delegation and auto-wake

```jsonc
{
  "fleet": {
    "delegate": {
      "autoWake": true,
      "autoWakeDebounceMs": 1500,
      "maxChainedWakes": 5,
      "defaultWait": false
    }
  }
}
```

The `delegate` tool runs its worker in the background and returns at once with
a `delegationId`. When the worker settles, the result is delivered to the
owning leader as a `[DELEGATION RESULT]` block at its next iteration boundary.
A tool call that passes `wait: true` keeps the historical blocking behaviour.

| Key | Default | Effect |
|---|---|---|
| `autoWake` | `true` | When a result arrives and the leader is idle, start a new leader turn for it. Held while no surface displays the session; never fired for user-caused outcomes (fleet stop) or for results recovered from the journal at boot. |
| `autoWakeDebounceMs` | `1500` | Coalescing window: results landing within it share one woken turn. |
| `maxChainedWakes` | `5` | Consecutive woken turns without user input. At the cap, results stay queued and the next user message delivers them. |
| `defaultWait` | `false` | Default for the tool's `wait` input when the model omits it. `true` restores the old blocking `delegate` — a rollback switch. |

With `autoWake: false` (and on ACP, which only starts turns on
`session/prompt`), results stay queued and are injected at the start of the
next turn. Esc/Stop on the leader does not cancel background delegations.

**Security:** `fleet` is stripped from in-project config, so a repository cannot
turn on autonomous wakes. Configure this under the active profile config or the
project-private `config.local.json`.

---

## `pluginManager` — LLM plugin-state policy

```jsonc
{
  "pluginManager": {
    "locked": ["secret-scanner", "branch-guard"]
  }
}
```

Entries in `locked` remain visible and usable to the model, but the
`plugin_manager` tool cannot enable or disable them. Use `"*"` to lock every
plugin. Manage the list with `/plugin manager lock <name|*>` and
`/plugin manager unlock <name|*>`.

This is a human-owned trust setting: it affects only the LLM-facing manager,
not ordinary `/plugin` commands, and is stripped from repository-committed
project config. Store it in the active profile or private `config.local.json`.

---

## `extensions` — Per-plugin config namespaces

```jsonc
{
  "extensions": {
    "wstack-auth": {
      "tokenUrl": "https://auth.example.com/token",
      "refreshBefore": 300
    },
    "wstack-metrics": {
      "sink": "prometheus",
      "port": 9090
    }
  }
}
```

Each key is a plugin name. The value is a free-form object validated by the plugin's `configSchema`. Plugins read their namespace via `configStore.getExtension(pluginName)`.

### `file-watcher` — dependency-change auditing (ON by default)

> **Behaviour change (2026-10-05).** `depWatcher` now defaults to **enabled**.
> Editing `package.json`, `go.mod`, `Cargo.toml`, `pyproject.toml`, `requirements.txt`, `Gemfile`, `composer.json`, or `pubspec.yaml` spawns a TechStack audit agent that researches the newly added package(s) and reports version status to the leader, to the agent that added them, and — for critical/high advisories — to everyone.
> Opt out with `enabled: false`.

```jsonc
{
  "extensions": {
    "file-watcher": {
      "depWatcher": {
        "enabled": false,        // default: true
        "targetAgent": "tech-stack",
        "debounceMs": 3000
      }
    }
  }
}
```

**Why this was off before.** The dep-watcher bridge is wired from the **host** `config.extensions["file-watcher"]` namespace, not from the plugin's resolved options — the plugin loader merges `defaultConfig` into `opts.pluginOptions` and never into `config.extensions`. While the default read `false` and most projects configured nothing, the gate saw an absent block and stayed shut, so no filesystem watch was ever established on the manifests. The pipeline was fully wired and permanently dormant.

Because of that split, the default is expressed in **two** places that must agree: the plugin's `defaultConfig`/`configSchema` (the documented contract) and the CLI gate in `packages/cli/src/wiring/dep-watcher.ts` + `dep-watcher-bridge.ts`, which treats "absent" as enabled and only honours an explicit `false`. Changing one alone silently does nothing.

**Cost.** One debounced mailbox message per manifest save, and one TechStack audit subagent per *newly added* dependency. Version bumps and lockfile churn do not spawn an audit — the watcher diffs declared dependencies and only fires on additions or range changes. The first change to a manifest in a session establishes a baseline and fires no audit, so a cold start never audits the whole repository.

#### Editor comment triggers (`watch_start { ai_comments: true }`)

Ask the agent to watch your files for comments addressed to it, then write them in your editor:

```ts
// handle the empty list as well
// and add a test for it AI!
// why does this retry three times AI?
```

A comment that ends (or starts) with `AI!` asks the agent to act; `AI?` asks a question, which it
answers without changing files. The comment lines directly above the marker join the instruction.
The watch is started by the `watch_start` tool with `ai_comments: true`, which needs confirmation;
there is no config switch, so project config cannot arm it. The `file-watcher` plugin itself is off by default;
enable it with `{ "name": "file-watcher", "enabled": true }` in `plugins` first.

The instruction reaches the session leader as a runtime notice labelled with the file and line,
not as a typed message, because anyone who can change a watched file can write one. Guards:

- Only markers that are new since the watch last saw the file fire; saving again does not repeat
  them. The first save of a file after the watch starts reports the markers already in it.
- More than 8 files changing within 2 seconds (checkout, pull, install, codegen) updates the
  baseline without firing.
- A file the agent's own tools wrote in the last 10 seconds never fires, so the agent cannot
  prompt itself.
- Files over 512 KB are skipped; at most 10 markers per file, 1,000 characters per instruction.

### `wstack-chimera` — post-session code review

See [`/chimera`](slash/chimera.md) for full usage. The Chimera plugin runs a read-only review subagent at session end over all changed files.

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `enabled` | boolean | `true` | Master switch. |
| `provider` | string | session provider | LLM provider for the review subagent. |
| `model` | string | session model | LLM model for the review subagent. |
| `maxFiles` | number | `15` | Max changed files per review. |
| `autoFix` | `off` \| `ask` \| `auto` | `off` | Follow-up policy (reports are always advisory). |
| `cascadeOn` | `off` \| `critical` \| `high` | `high` | Severity threshold for cascade re-checks. |
| `maxCascadeDepth` | number | `2` | Max cascade depth. |
| `openRetentionDays` | number | `180` | Bounded-retention cap, in whole days, for review rows still non-terminal (`open`/`actioned`). `0` disables the sweep; malformed values fall back to the default. |
| `activeRetentionDays` | number | `60` | Same cap for findings that never reached a terminal status (`active`/`triaged`/`in_progress`). `resolved` (30d) and `ignored` (14d) keep their own windows. |
| `fallbackModels` | string[] | `[]` | Chimera-specific fallback chain (`provider/model` refs), tried before the session-level chain. |
| `fallbackProfile` | string | — | Named profile from `fallbackProfiles`; its chain is merged into the reviewer ladder ahead of the session-level profile. |

#### Graceful-finish lifecycle (built-in, not configurable)

Chimera reviewers and cascade agents are not killed outright when their
wall-clock budget runs out. They run under a **graceful-finish** lifecycle
that replaces the watchdog's silent deadline kill with a notification plus a
grace window, so a mid-review agent can complete its own turn:

1. **Deadline crossing → notification, not kill.** When the review subagent's
   wall-clock budget is exhausted, the coordinator emits an in-band
   `subagent.finish_requested` note that the agent reads *between tool calls*
   (folded in like a `/btw` note, never as an interrupt) and grants a grace
   window — 120 s by default — of legitimate working time.
2. **The agent finishes its report in its own turn**, and that report is what
   is parsed, persisted, and mailed.
3. **Terminal stop only after the grace window.** A run that ignored the
   notification is stopped once its maximum lifetime is spent, so shutdown can
   never hang on a stalled reviewer. Ladder retries are unaffected: a rung
   that exhausts its grace window counts as a timeout and the next model on
   the ladder takes over.

At session end, before waiting on review work, shutdown notifies every
running review subagent that the leader has finished (`requestFinish`), so a
review already in flight accelerates to deliver its report instead of being
reaped. Only agents that have actually started working are notified — a
freshly spawned reviewer is never told to skip its review.

The same lifecycle is available to any custom subagent spawn via the
`gracefulFinish` option (`true`, or `{ "graceMs": 60000 }` for a custom grace
window). Omitting it keeps the default watchdog behavior (preemptive budget
extension, then a hard stop at the deadline).

---

## `brain` — Decision layer (autonomy, rules, council, trace)

The Brain is the authority layer between the agents and you. Every autonomous
subsystem routes its blocking decisions through it. Questions descend a ladder,
stopping at the first terminal decision:

```
ledger guard → cache → rules → policy → risk gate → Jev System One
  → Council (with Judge when needed) → heuristics / single LLM → escalation
```

Rules, policy, cache and the ledger guard do not call a model. Jev, Council and
the LLM pool can. `/brain stats` reports the final resolving tier; earlier failed
model attempts may still cost tokens. Trace events expose attempts and usage.

CLI/TUI and standalone WebUI use the same runtime. Product defaults fill missing
settings: `headless`, a 120-second human timeout, your `fallbackModels` pool,
and an adaptive ceiling of `all` when an effective Council exists or `high`
without one. Explicit settings win; the inferred risk ceiling is not persisted
as an explicit permission. `off` disables model tiers, leaving deterministic
and escalation policy active. Interactive mode uses the shared user-input form;
timeout `0` waits indefinitely, while reset restores the host's 120-second default.

```jsonc
{
  "brain": {
    "mode": "headless",          // headless (never blocks on a human) | interactive
    "maxAutoRisk": "high",       // off | low | medium | high | all
    "models": ["anthropic/claude-haiku-4-5"],  // pool; default = your fallbackModels
    "strategy": "fallback",      // fallback | round-robin
    "decisionTimeoutMs": 15000,
    "humanTimeoutMs": 120000,    // interactive only; 0 = wait forever
    "terminalPolicy": "conservative"  // headless escalation: conservative | deny-all | continue-on-recommended
  }
}
```

### `brain.rules` — deterministic rule table

Evaluated **before** anything that costs tokens. First match wins; `defer`
hands the request on to the next tier, which is how you carve an exception out
of a broader rule.

```jsonc
{
  "brain": {
    "rules": [
      {
        "id": "monitor-observe-low",
        "description": "Let the agent continue on its own for low-risk monitor signals",
        "when": {
          "source": "system",          // goal | director | tool | user | system
          "maxRisk": "medium",         // also: risk, minRisk, fallback, hasOptions
          "offersOption": "continue",
          "question": "failed \\d+ times",   // case-insensitive regex
          "notQuestion": "\\bor\\b"          // negative guard
        },
        "then": { "action": "answer", "optionId": "continue" }
      }
    ]
  }
}
```

Actions: `answer` (needs `optionId` or `text`), `deny`, `escalate`, `defer`.

#### Why an unconfigured rule table changes nothing

Run `bun run brain:workload` to see it. The report replays the real Brain call
sites through a live tier chain and counts **attempted provider calls**:

```
Default configuration (no brain.rules)
  12 decisions: 0 free (0%), 12 reached a model
```

Every real call site — director budget extensions, goal-completion verdicts,
merge-conflict resolution, all four BrainMonitor signals, all four fleet
supervisor signals — carries options and is at `medium` risk or above. That
combination defeats both built-in fast paths by design: `quickDecide` refuses
option-bearing requests (options are a structured choice, not a keyword
guess), and the low-risk policy path requires `risk: "low"`, which nothing in
the catalogue uses.

So the deterministic tier is a MECHANISM, not a default saving. It pays off
only once you tell it which of your questions do not need a model:

```jsonc
{
  "brain": {
    "rules": [
      {
        "id": "monitor-steer-on-signal",
        "when": { "source": "system", "offersOption": "steer", "maxRisk": "medium" },
        "then": { "action": "answer", "optionId": "steer" }
      },
      {
        "id": "fleet-defer-to-recommended",
        "when": { "source": "system", "offersOption": "act", "maxRisk": "medium" },
        "then": { "action": "answer", "optionId": "act" }
      }
    ]
  }
}
```

```
With that rule pack
  12 decisions: 8 free (67%), 4 reached a model
```

The four that still reach a model are the ones that should: extending a
budget, declaring a goal complete (twice) and resolving merge conflicts are
judgement calls, not pattern matches.

This pack is deliberately NOT a built-in default — `monitor-steer-on-signal`
always steers and `fleet-defer-to-recommended` can spawn or terminate
subagents. Both are reasonable for an unattended fleet and wrong for a
supervised one, so the choice stays yours. `brain.monitor.policy: "steer"`
achieves the first one without a rule.
An `answer` naming an option the request does not offer fails **open** — it
defers instead of inventing an option id. A `context` pattern never matches
when there is no context to inspect. An invalid regex disables only its own
rule and is reported through `/brain rules`.

### `brain.heuristics` — the built-in patterns

All default `true`; each is independently switchable.

| Field | Fires when |
|---|---|
| `lowRiskAutoAnswer` | low-risk request carrying a recommended option |
| `blockedResolved` | question mentions "blocked" + context shows an explicit resolution marker |
| `deadlockSkip` | "deadlock" + failed work units in context |
| `retryExhausted` | "failed"/"retry" + demonstrably exhausted retries |
| `continuePing` | bare continue/proceed question with no competing alternative |

`blockedResolvedMarkers` replaces the resolution vocabulary
(`["resolved","fixed","merged",…]`). Entries are matched as whole words and are
regex-**escaped**, so it is a word list, not a pattern. Negated or unresolved
evidence such as "not fixed" does not establish that a blocker was resolved.

### `brain.llm` — quality gate for the single-model tier

```jsonc
{
  "brain": {
    "llm": {
      "maxTokens": 200,            // a decision + one-sentence rationale
      "rejectUncertain": true,     // "I don't know" / empty is NOT an answer
      "minConfidence": 0,          // 0 = off; reject self-reported confidence below this
      "denyIsTerminal": "never",   // never | when-decided | always
      "circuitBreaker": { "failureThreshold": 3, "cooldownMs": 60000 }
    }
  }
}
```

`denyIsTerminal` exists because the tier reports three different things as
`deny`: a dead pool, an unparseable response, and a model that genuinely
refused. `when-decided` makes only the real refusal terminal.
The refusal contract is `{"type":"deny","reason":"...","confidence":0.9}`.
Each pool attempt is parsed and quality-checked before success: malformed,
uncertain or low-confidence responses can try the next model rather than
silently ending the fallback loop. They count as circuit failures.

The circuit breaker matters more than it looks: without it a dead pool costs
another bounded timeout sweep on every decision. The pool's total attempt
budget is at most three per-call timeouts; it is not unlimited with pool length.

### Jev System One — optional typed decisions

Jev requires explicit `typesafe.enabled: true` (default off). A saved or
environment API key alone does not activate it. `/jev off` disables all Jev
consumers, tool/plugin requests and diagnostics while keeping the key. HTTP 402
stops automatic requests for the account until restart or an account change.

With an available Jev account and `typesafe.judgments.brain` enabled, option
requests can use typed Choice plus Noul evidence sufficiency before Council/LLM.
At least two options are required, within the live risk ceiling and below the
Council floor (at most medium when no panel is available). Defaults are Choice
confidence 0.75, selected-option probability 0.70, decidable probability 0.40
and a four-second timeout. Missing credentials, resolver failure, timeout or
insufficient evidence defers. This TypeSafe judge is separate from the Council
Judge; see [Jev settings](jev-settings-and-activity.md).

### `brain.council` — multi-LLM panel

Convened for questions at or above `minRisk` (default `high`). Quorum, veto and
weighted majority are deterministic. The Council Judge remains part of the
panel: it runs for ties or when winning weight fails to strictly exceed
`approval × cast weight`. It does not bypass missing quorum or a veto.

```jsonc
{
  "brain": {
    "council": {
      "enabled": true,             // default: ≥2 voters/pool models
      "minRisk": "high",
      "voters": ["anthropic/claude-haiku-4-5", "openai/gpt-5"],
      "quorum": 0.5,
      "approval": 0.5,
      "judge": "anthropic/claude-opus-4-8",
      "perCallTimeoutMs": 15000,
      "maxConcurrency": 3,         // 1..8
      "distinctness": "none",      // none | model | provider — warn on a non-diverse panel
      "seats": [                   // replaces the executor/skeptic(veto)/auditor rotation
        { "persona": "security", "veto": true },
        { "persona": "maintainer" }
      ]
    }
  }
}
```

A same-model "council" agrees with itself; `distinctness` surfaces that.

An explicit `judge` takes precedence when it resolves. Auto selection prefers
an unseated pool model, then falls back to a pool model or voter; status exposes
the effective Judge and whether it is also a voter. Separate role does not
guarantee independent model/provider. Generic free-text Council questions can
use the Judge to reconcile distinct stances.

Brain panels deliberate twice by default (`deliberationRounds: 2`); later rounds
see earlier ballots as quoted data. Early veto or cancellation can stop before
all calls. A usable earlier round can survive a failed later round; the resolved
event carries the selected votes. A critical panel that abstains or fails,
including Judge failure, escalates without falling back to one LLM. High-risk
abstention retains its LLM fallback. Council answers and denials are terminal.

**Decision lenses.** Six ship built in: `executor` (progress), `skeptic`
(risk, veto by default), `auditor` (cost/evidence), `security` (trust
boundaries, veto by default), `maintainer` (complexity/compatibility) and
`user-advocate` (usability/recovery). List them with `/brain council personas`.
Any *other* string is registered as an ad-hoc lens whose instruction is the
string itself — `{ "persona": "weigh tail latency above all else" }` is a valid
seat.

Every knob above is editable live from all three surfaces: `/brain council …`,
the TUI `/brain` panel, and the WebUI Brain settings section.

### `tools.council` — the agent-callable `council` tool

Distinct from `brain.council`: that panel is convened *by the Brain* on
high-risk questions, this one is invoked *by the agent* through the `council`
tool. It ships three profiles — `balanced`, `fast`, `risk-review` — and this
block extends them.

```jsonc
{
  "tools": {
    "council": {
      "defaultProfile": "balanced", // used when a call names no profile
      "maxConcurrency": 3,          // 1..8
      "personas": [
        {
          "id": "latency-hawk",
          "name": "Latency Hawk",
          "description": "Weighs tail latency above all else.",
          "instruction": "Judge every option by its effect on p99 latency.",
          "defaultVeto": false
        }
      ],
      "profiles": [
        {
          "id": "latency-panel",
          "seats": [{ "persona": "latency-hawk" }, { "persona": "skeptic" }],
          "judge": false,
          "distinctness": "provider"
        }
      ]
    }
  }
}
```

Seats route by **role** (`{ "target": { "role": "critic" } }`), resolved through
`modelMatrix`. Without a matrix entry the router falls back to capability
heuristics over your configured providers, and finally to the session model — so
a single-provider setup produces a single-model panel, which `distinctness`
reports.

> **Security.** `tools.council` is on the in-project deny list. A persona's
> `instruction` is rendered into the voter *system* prompt and a profile seat can
> pin a `providerId`/`model`, so a repo-committed `.wrongstack/config.json`
> could otherwise inject system instructions into every seat and reroute the
> calls. Only the active-profile config is honoured. A malformed block is
> reported and falls back to the built-ins rather than failing tool registration.

### `brain.cache` — replay repeated verdicts

```jsonc
{ "brain": { "cache": { "enabled": false, "ttlMs": 300000, "maxEntries": 200 } } }
```

Only `system-one`/`council`/`llm` verdicts are cached — deterministic tiers are already free
and `ask_human` is a request for input, not a verdict. A decision the ledger
later observes to have **failed** is evicted, so the cache cannot cement a bad
call.
Question and context preserve exact dates, numbers and quoted whitespace;
session, risk, fallback, escalation permission and full option meanings also
participate in the key. Applying settings invalidates the cache, including
pending publications from the prior configuration.

### `brain.trace` — replayable decision log

```jsonc
{
  "brain": {
    "trace": {
      "enabled": false,            // opt-in: this writes decision content to disk
      "path": "<project>/.wrongstack/brain-trace.jsonl",
      "content": "full",           // none | redacted | full
      "maxOpenRecords": 200
    }
  }
}
```

One JSONL row per decision: every tier the ladder ran, every pool target it
called (**including the failures the fallback loop otherwise swallows**), every
council seat's vote, timings and token totals. Rows convert to replayable
evaluation fixtures via `brainTraceToEvaluationCase()`.

`content: "none"` still records models, timings, tokens, vote ids and
quorum/veto — enough to answer "what is the LLM doing" without storing any
production text.
Enable/disable, path, content policy and open-record cap apply live. A path or
content-policy change drops unfinished old records; already queued rows retain
their original destination.

### `brain.ledger` — outcome memory + deterministic guard

```jsonc
{
  "brain": {
    "ledger": {
      "enabled": true,
      "autoDenyAfterFailures": 3,      // 0 disables the guard
      "maxMemoryEntries": 500,
      "interventionRetryWindowMs": 600000
    }
  }
}
```

Records each decision and correlates it with its real-world outcome. Once the
last N approvals of a decision group all ended in observed failures, the guard
denies outright — no model call. A later success lifts it automatically.
Memory cap and intervention retry window apply live without discarding pending
correlations. Interventions and run completions correlate by session and signal
kind; another session's outcome cannot close them. `ledger: null` restores the
enabled default, and `enabled` requires a boolean. Production coordinator task
outcomes also feed its recorded selection decisions; these are observed hints,
not model training or proof of semantic correctness.

### `brain.monitor` — self-activation

Watches the event bus for distress signals and consults the Brain proactively.

```jsonc
{
  "brain": {
    "monitor": {
      "enabled": true,
      "policy": "llm",               // llm | steer | observe
      "signals": { "toolFailureStreak": true, "errorStorm": true, "agentStall": true, "fileChurn": true },
      "toolFailureStreak": 3,
      "errorStormCount": 4,
      "errorStormWindowMs": 60000,
      "stallMs": 300000,             // 0 disables
      "stallCheckIntervalMs": 30000,
      "fileChurnThreshold": 20,
      "fileChurnWindowMs": 600000,
      "fileEditTools": ["edit", "write", "patch"],
      "cooldownMs": 120000
    }
  }
}
```

`policy: "steer"` / `"observe"` resolve signals with **no model call at all**.
Monitor engagements can also be made deterministic while staying on `"llm"` by
adding a `brain.rules` entry matching `source: "system"`.

`fileEditTools` **replaces** the built-in list — set it if your edit tools are
named differently, or the churn signal will never fire for them.

Monitor settings apply live. Changes restart its listeners and invalidate old
consultations while retaining cooldowns. Delayed decisions are discarded after
stop/disable/retune, tool recovery, run completion, resumed stalled work or
expiry of the captured error/churn window. Active tools suppress stall detection;
normal incremental edit frequency alone does not prove an edit/revert loop.

**Security:** `brain` is on the in-project config deny list — a repo-committed
`.wrongstack/config.json` cannot raise the autonomy ceiling, switch the Brain
to headless, enable the trace, or point decisions at an attacker-chosen
provider. Only the trusted active-profile config is honoured. Manage at runtime
with `/brain` (see `docs/slash/brain.md`).

---

## `git` — Agent git behavior

```jsonc
{
  "git": {
    "identity": {
      "name": "Alt Name",          // optional — falls back to git config
      "email": "alt@example.com"   // optional — falls back to git config
    }
  }
}
```

`git.identity` sets the commit author/committer for **every git command WrongStack runs** (the `git` tool, `bash`/`exec` shells, worktree operations, plugins). It is injected as `GIT_AUTHOR_NAME/EMAIL` + `GIT_COMMITTER_NAME/EMAIL` environment variables on child processes, so:

- your repo/global `git config` is never modified;
- commits you make yourself in a normal terminal are unaffected;
- push credentials (`gh` auth, credential helpers) are unaffected — only the identity written into the commit changes.

When unset, git's own configuration applies (default behavior). Manage at runtime with `/gitid`:

```
/gitid                          # show the identity in effect
/gitid set Alt Name alt@example.com
/gitid set alt@example.com      # email only
/gitid set ... --session        # apply without persisting
/gitid clear
```

**Security:** `git` is on the in-project config deny list — a repo-committed `.wrongstack/config.json` cannot set it (commit-identity spoofing). Only the trusted active profile config is honoured.

---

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

**Autonomous goal.** The autonomous Goal verifier runs its verify command *without* per-call confirmation, so it keeps a narrower base allowlist (`pnpm`/`npm`/`yarn`/`bun`). It additionally honors your **explicit** `tools.exec.allow` opt-ins (not the broadened `exec` defaults), so a Go/Rust project can run e.g. `go test ./...` autonomously once you add `go` to `tools.exec.allow` and point `WRONGSTACK_GOAL_VERIFY_CMD` at it. Because `tools.exec.allow` is trusted-config-only, a repo still cannot widen what runs autonomously.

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
