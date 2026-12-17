import type { FleetChatVerbosity } from './fleet-chat.js';
import type { PromptCacheWarmingConfig, TranscriptNoticesConfig } from './notices.js';

/** `autonomy.nextSteps` — see {@link AutonomyConfig.nextSteps}. */
export type NextStepsMode = 'optional' | 'required';

export const NEXT_STEPS_MODES: readonly NextStepsMode[] = ['optional', 'required'];

/** Resolve the configured mode; anything but an explicit 'optional' is the default, 'required'. */
export function resolveNextStepsMode(value: unknown): NextStepsMode {
  return value === 'optional' ? 'optional' : 'required';
}

export interface AutonomyConfig {
  /** Default autonomy mode at startup. Default: "auto".
   *
   * The 'eternal' / 'eternal-parallel' modes drive the long-running
   * autonomy engines (see `EternalAutonomyEngine` /
   * `ParallelEternalEngine`) once the session transitions through a
   * `/autonomy eternal` (or equivalent) command or `prefs.update`
   * with `autonomy: 'eternal'`. They are accepted here so the value
   * round-trips through the persist layer without reverting on
   * restart, and so the standalone server matches the embedded
   * server's autocomplete parity (TUI settings picker). */
  defaultMode?: 'off' | 'suggest' | 'auto' | 'eternal' | 'eternal-parallel' | undefined;
  /** ms to wait before auto-proceeding in 'auto' mode. Default: 15000. */
  autoProceedDelayMs?: number | undefined;
  /** Maximum consecutive auto-proceed turns before pausing. 0 = unlimited. Default: 0 (unlimited). */
  autoProceedMaxIterations?: number | undefined;
  /** Template used for YOLO+auto suggestions. Must include {{suggestion}}. */
  autonomyNextPrompt?: string | undefined;
  /**
   * Whether the leader must close every finished turn with `<nextsteps>`.
   * - 'optional': suggestions only when a concrete follow-on exists; the
   *   default ending is no block.
   * - 'required': the final response carries either a `<nextsteps>` block or
   *   the `<nextsteps-complete/>` marker. When it carries neither, the runtime
   *   asks the model for one in a side request, so `auto` autonomy keeps going
   *   until the model declares the work complete.
   * User-owned — denied for in-project config alongside `autonomy.defaultMode`.
   * Default: 'required' — with `auto` autonomy and the unlimited
   * `autoProceedMaxIterations` default, a run keeps going until the model
   * declares the work complete.
   */
  nextSteps?: NextStepsMode | undefined;
  /** Animate the terminal/window title while the agent is active. Default: true. */
  terminalTitleAnimation?: boolean | undefined;
  /** Per-category transcript notice toggles (cacheMisses, cacheWarming, compactionCosts, reasoningDrops). */
  notices?: TranscriptNoticesConfig | undefined;
  /** Optional idle prompt-cache keep-alive warming policy. */
  promptCacheWarming?: PromptCacheWarmingConfig | undefined;
  /** Persisted YOLO preference mirrored into top-level config.yolo at runtime. Default: true. */
  yolo?: boolean | undefined;
  /**
   * YOLO+: the user has allowed everything. No tool call ever prompts — not the
   * destructive kinds, not the locked `agent-state` / `credential-bind`, not a
   * sensitive read, not a Kanban scope boundary — and subagents are no longer
   * refused what the leader would have asked about. Explicit deny rules (trust
   * file, `/permissions deny`, directory rules, a "no" this session) still
   * refuse. Implies YOLO. `--restricted` locks it off. User-owned — denied for
   * in-project and cloud-synced config. Default: false.
   */
  yoloPlus?: boolean | undefined;
  /**
   * Which kinds of damage still require approval while YOLO is on, as
   * `{ 'git-history': true, publish: false, … }`. Keys are `DestructiveKind`
   * (see security/yolo-risk.ts); an omitted key stays gated, so a partial map
   * only ever turns things OFF explicitly.
   *
   * `agent-state` and `credential-bind` are re-added no matter what this says:
   * they are the writes that can switch the approval system itself off.
   *
   * User-owned and never repo-owned — denied for in-project config alongside
   * `autonomy.yolo`.
   */
  yoloConfirm?: Record<string, boolean> | undefined;
  /**
   * How much fleet/subagent activity is streamed into the main TUI chat.
   * - 'off': no subagent lines (failures/errors still surface); F2/F3 stay live.
   * - 'full': every subagent tool call and interim message (legacy behavior).
   * Resolved via {@link resolveFleetChatVerbosity}. Default: 'off'.
   */
  fleetChatVerbosity?: FleetChatVerbosity | undefined;
  /** Ring terminal bell when an agent run completes. Default: true. */
  chime?: boolean | undefined;
  /** Ask for confirmation before interrupt/exit. Default: true. */
  confirmExit?: boolean | undefined;
  /** Terminal mouse tracking preference. Default: false. */
  mouseMode?: boolean | undefined;
  /** Enable prompt refinement before sending. Default: true. */
  enhance?: boolean | undefined;
  /**
   * Provider id to use for goal refinement (`/goal set`). When set,
   * the refiner uses this provider's model (see `refinerModel`)
   * instead of the session's main provider/model. Falls back to the
   * main session provider when unset or when the provider is unavailable.
   * Default: unset (uses the main session provider).
   */
  refinerProvider?: string | undefined;
  /**
   * Model id to use for goal refinement. When `refinerProvider` is
   * also set, the refiner uses this specific model on that provider.
   * When only `refinerModel` is set (without a provider), the model
   * is used on the session's main provider. When both are unset, the
   * session's main model is used. Falls back to heuristic on failure.
   * Default: unset (uses the main session model).
   */
  refinerModel?: string | undefined;
  /**
   * Named fallback profile to use for goal refinement. When set, the
   * refiner uses the first valid entry from the named chain (stored in
   * top-level `fallbackProfiles`) instead of `refinerProvider`+`refinerModel`.
   * Falls back to the session model when the profile is empty or missing.
   * Default: unset (uses refinerProvider+refinerModel, or session defaults).
   */
  refinerFallbackProfile?: string | undefined;
  /** Prompt-refinement preview countdown in ms. Default: 15000. */
  enhanceDelayMs?: number | undefined;
  /** Prompt-refinement language mode. Default: "english". */
  enhanceLanguage?: 'original' | 'english' | undefined;
  /**
   * `provider/model` ref used for the one-key "retry with another model" action
   * offered when a refinement fails. When unset, the recovery UI falls back to
   * the first entry of the effective fallback chain (see
   * `resolveEnhanceFallbackRef`). Default: unset.
   */
  enhanceFallbackModel?: string | undefined;
  /**
   * Timeout (ms) used when RETRYING a refinement after the first attempt timed
   * out — the "extra time" retry. When unset, the retry uses
   * `max(baseTimeout * 2, 180000)`. Default: unset.
   */
  enhanceRetryTimeoutMs?: number | undefined;
  /** TUI statusline density. Default: "minimum". */
  statuslineMode?: 'minimum' | 'detailed' | 'no-color' | undefined;
  /** Single short word shown in the TUI rainbow working-state chip. Default: "thinking". */
  thinkingWord?: string | undefined;
  /**
   * Show the "Model Reasoning" collapsible blocks in chat history that display
   * the LLM's structured reasoning / COT output. Separate from the `thinkingWord`
   * status-bar chip and from model-provisioning `reasoning` settings.
   * Default: false.
   */
  showModelReasoning?: boolean | undefined;
  /** Default TUI tool-result density. Full remains visually capped. */
  toolResultViewMode?: 'minimal' | 'normal' | 'full' | undefined;
  /** TUI drag-copy behavior; absent means whole blocks. */
  selectionMode?: 'block' | 'text' | undefined;
  /**
   * Agent swarm panel placement: 'bottom' (lower region), 'sidebar' (right sidebar), or 'off' (hidden).
   * Backward-compat: legacy boolean values are coerced — true→'bottom', false→'off'. Default: 'bottom'.
   */
  showAgentSwarmPanel?: 'bottom' | 'sidebar' | 'off' | boolean | undefined;
  /**
   * Right sidebar visibility: when false, the right sidebar is completely hidden
   * and chat history takes the full terminal width. Default: true.
   */
  showSidebar?: boolean | undefined;
  /**
   * Persist the TUI prompt input history to disk per project so Up/Down
   * navigation recalls prompts across sessions. Secrets are scrubbed before
   * they reach disk. Default: enabled, 100 entries.
   */
  inputHistory?: InputHistoryConfig | undefined;
}

/**
 * Per-project TUI input history persistence options. Lives under
 * `config.autonomy.inputHistory` because the TUI-specific knobs on Config
 * are grouped there.
 */
export interface InputHistoryConfig {
  /** Persist history to ~/.wrongstack/projects/<slug>/input-history.json. Default: true. */
  enabled?: boolean | undefined;
  /** Max entries kept on disk (and in memory). Default: 100. */
  maxEntries?: number | undefined;
}

/**
 * Automatic codebase symbol-index maintenance. Keeps the `codebase-search`
 * index (SQLite, `~/.wrongstack/projects/<hash>/codebase-index/index.db`) fresh
 * without the user having to call `codebase-index` by hand.
 */
export interface IndexingConfig {
  /** Run a blocking incremental index at session start (with a visible summary). Default: true. */
  onSessionStart: boolean;
  /** Reindex files the agent writes/edits via tools, in the background. Default: true. */
  onEdit: boolean;
  /** Watch the project root for external editor changes and reindex them. Default: true. */
  watchExternal: boolean;
  /** Debounce window (ms) coalescing rapid edits to the same file. Default: 400. */
  debounceMs: number;
  /**
   * Watchdog timeout (ms) for a full index run. A run exceeding this is
   * aborted (so it can never wedge the indexing mutex or freeze the terminal)
   * and counts toward the indexing circuit breaker. Default: 240000.
   */
  indexTimeoutMs?: number | undefined;
  /** Optional LLM concept layer over the index. Off unless explicitly enabled. */
  concepts?: IndexingConceptsConfig | undefined;
  /** Optional semantic embeddings over the index. Off unless explicitly enabled. */
  embeddings?: IndexingEmbeddingsConfig | undefined;
  /** The committable atlas projection and its session-start brief. */
  atlas?: IndexingAtlasConfig | undefined;
  /**
   * Which engine maintains and serves the index:
   *   - `local` (default): WrongStack's own per-project engine. An index the
   *     WrongIndex service owns is refused, never written.
   *   - `auto` (experimental): the WrongIndex service for an index it owns,
   *     local otherwise.
   *   - `wrongindex` (experimental): register and claim the project through
   *     WrongIndex. Fall back to local if the service is unavailable and the
   *     index is free.
   * `WRONGSTACK_INDEX_SERVICE` overrides it. Not settable from a repo config.
   */
  service?: 'local' | 'auto' | 'wrongindex' | undefined;
}

/**
 * The codebase index's concept layer: plain-English summaries of what each
 * file is FOR, which the structural index cannot express.
 *
 * Off by default because it is the one part of indexing that spends money. A
 * first pass over a large repository is thousands of model calls; every pass
 * after it costs only the files that changed, because the existing
 * `files.content_hash` is the cache key.
 */
export interface IndexingConceptsConfig {
  /** Master switch. Default: false. */
  enabled: boolean;
  /**
   * Model override for summarisation. Unset routes through the model-tier
   * layer at the cheapest configured level, which is what you want here.
   */
  model?: string | undefined;
  /** Files summarised in parallel. Default: 5. */
  concurrency?: number | undefined;
  /** Ceiling on files per pass — the way to sample the cost before committing. */
  maxFiles?: number | undefined;
  /** Also derive the per-package subsystem layer. Default: true. */
  subsystems?: boolean | undefined;
}

/**
 * Semantic embeddings for the codebase index — one vector per file, over the
 * concept layer's description of what that file is FOR.
 *
 * Off by default because it needs the opt-in `@huggingface/transformers`
 * runtime and downloads a model on first use. Without it, retrieval stays
 * lexical, which is what shipped before.
 */
export interface IndexingEmbeddingsConfig {
  /** Master switch. Default: false. */
  enabled: boolean;
  /**
   * Model id. Must emit 384-dimensional vectors, the width `file_vectors`
   * stores. Unset uses the provider's default (`Xenova/all-MiniLM-L6-v2`).
   */
  model?: string | undefined;
  /** Texts per inference call. Default: 16. */
  batchSize?: number | undefined;
}

/**
 * The Atlas: a deterministic, committable projection of the index, and the
 * short brief injected at session start so an agent starts oriented instead
 * of discovering the repository's shape by search every time.
 */
export interface IndexingAtlasConfig {
  /**
   * Put the Atlas brief in the system prompt at session start. Default: true.
   *
   * Costs a few hundred tokens and rides the live-context tail, so it does not
   * invalidate the prompt cache prefix. Silently contributes nothing when the
   * index has not been built.
   */
  injectOnSessionStart?: boolean | undefined;
  /** Hard token ceiling for that brief. Default: 800. */
  briefMaxTokens?: number | undefined;
}

/**
 * Saved launch preferences — restored on next boot so the pre-launch prompt
 * can offer a one-line "Continue with last settings? [Y/n]" instead of
 * re-asking every question from scratch.
 */
export interface LaunchConfig {
  /** Interactive mode: 'tui' (Ink TUI) or 'repl' (readline REPL). */
  mode?: 'tui' | 'repl' | undefined;
  // (removed: director — Director Mode is permanently on)
  /**
   * Launch-time autonomy mode (binary choice from pre-launch prompt).
   * 'off' = stops after each turn; 'auto' = self-driving.
   * Distinct from `AutonomyConfig.defaultMode` which also supports 'suggest'.
   */
  autonomy?: 'off' | 'auto' | undefined;
  /**
   * Reuse the last startup choices — provider/model, system-prompt variant,
   * and mode/YOLO/autonomy — without the "Continue with these?" questions.
   * Only applies once a choice has been saved (first run still asks) and
   * never overrides an explicit CLI flag. `false` asks on every launch.
   * Default: true (unset = reuse).
   */
  rememberStartupChoices?: boolean | undefined;
  /**
   * Last mode chosen from the interactive launch menu
   * (`packages/cli/src/boot/launch-menu.ts`).
   *
   * Stored so the menu can offer a one-line "Continue with last
   * settings? [Y/n/q]" summary on the next boot instead of re-asking
   * the same 1-of-5 question. Distinct from `mode` (tui/repl) — that
   * field is set by the inner pre-launch prompts that run AFTER the
   * user has chosen "TUI/REPL" here.
   *
   * Default port per mode is owned by the launcher (HQ=3499, WebUI=3456,
   * VibeUI=3476). Storing an explicit override here makes
   * `wstack --no-menu` keep the user's last port too.
   */
  menuChoice?: LaunchMenuChoice | undefined;
}

/**
 * Persisted record of the user's last interactive launch-menu choice.
 * Distinct from {@link LaunchConfig} above because it survives a
 * `wstack --webui` → `wstack` round-trip without overwriting the
 * inner pre-launch `mode` (tui/repl) preference.
 */
export interface LaunchMenuChoice {
  /** Which top-level surface the user picked from the menu. */
  mode: 'tui' | 'repl' | 'tui-repl' | 'webui' | 'vibeui' | 'hq';
  /** Port override the user typed (defaults to the surface's default). */
  port?: number | undefined;
  /** Host override the user typed (defaults to 127.0.0.1). */
  host?: string | undefined;
}

/**
 * Controls how much detail is persisted to the per-session JSONL log
 * (`~/.wrongstack/projects/<hash>/sessions/<date>/sess_<ULID>.jsonl`).
 */
export interface SessionLoggingConfig {
  /**
   * How much detail to write to the persistent session log.
   *
   * - "minimal"  → Only events required for resume/rewind/recovery
   * - "standard" → high-value lightweight audit events
   *                (compaction, tool timing, retries, errors, etc.)
   * - "full"     → (default) Also persist full request payloads (very large;
   *                owner default since 2026-09-06).
   *                Consider enabling a separate replay log instead.
   */
  auditLevel?: 'minimal' | 'standard' | 'full' | undefined;

  /**
   * Sampling configuration for high-volume events (especially relevant at
   * `auditLevel: "full"`).
   */
  sampling?: {
    /** Controls sampling of `tool_progress` events. */
    toolProgress?: {
      /**
       * Sample rate for noisy progress events (`log`, `partial_output`).
       * - 1 = no sampling (every message is logged)
       * - 8 = default (first message + every 8th)
       */
      sampleRate?: number | undefined;
    };
  };

  /**
   * On-disk transcript lifecycle. JSONL stays the append/resume authority;
   * closed sessions outside keep-N and older than `archiveAfterDays` are
   * lossless-gzipped. `/prune` still deletes. Default: keep 20 hot, archive
   * after 7 days, never auto-delete.
   */
  storage?: {
    hotKeepSessions?: number | undefined;
    archiveAfterDays?: number | undefined;
    /** Fire archiveIdle after a writer closes. */
    autoArchive?: boolean | undefined;
    includeSubagents?: boolean | undefined;
  };

  /**
   * Maximum token budget for `/tree fold` branch fold-back summaries
   * (default: `1200`). Enforced deterministically via `chars / 4` capping
   * after `beforeCompact` hooks and secret scrubbing.
   */
  branchFoldMaxTokens?: number | undefined;

  /**
   * Record every tool call to the tamper-evident `<session>.audit.jsonl`
   * sidecar that `wstack audit` verifies (default: off). Each entry holds the
   * tool name, call id, input and the output preview carried by
   * `tool.executed`, after secret scrubbing, chained by SHA-256. Read at each
   * call, so turning it on mid-session starts the chain from that call.
   */
  toolAudit?: boolean | undefined;
}

/**
 * Chronicle durable-journal options. The journal itself is always on when a
 * project dir exists; this only governs how long rotated partitions are kept.
 */
export interface ChronicleConfig {
  /**
   * How much raw event detail to keep.
   *
   * - `full` stores every collected event verbatim.
   * - `balanced` (default) folds events that carry no information beyond their
   *   own occurrence -- routine auto-approvals, iteration ticks, cumulative
   *   token totals -- into periodic `metrics.counter` aggregates. Failures,
   *   denials and cancellations are always kept raw.
   * - `lean` additionally folds `tool.started` and external file
   *   notifications, leaving raw rows for tool calls that failed.
   *
   * See `chronicle/detail-policy.ts` for the routing table and the
   * measurements behind it.
   */
  detail?: 'full' | 'balanced' | 'lean' | undefined;
  /**
   * Hard ceiling on retained events. The oldest are checkpointed into the
   * retention chain and evicted once the journal drifts past it, so `verify()`
   * still succeeds over the truncated prefix. Default: 100 000.
   */
  maxEvents?: number | undefined;
  /**
   * Aggregate SQLite allocation ceiling in bytes, across the database and its
   * WAL/SHM sidecars. Appends past it fail with `ChronicleStorageQuotaError`
   * rather than filling the disk. Default: 512 MiB.
   */
  maxBytes?: number | undefined;
  /**
   * How long `metrics.db` keeps per-event detail rows (file lineage, per
   * request rows), measured from the newest recorded day. Daily aggregates are
   * never pruned. Default: 30.
   */
  metricsRowRetentionDays?: number | undefined;
  /**
   * Delete rotated Chronicle journal partitions older than this many days.
   * Auto-purge runs opportunistically after append batches and is
   * verify()-safe via the retention checkpoint sidecar. `0` disables
   * auto-purge entirely; positive values below 7 are clamped to 7 so a
   * repo-committed config cannot flush recent evidence. Default: 30.
   */
  retentionDays?: number | undefined;
}

export type SyncCategory = 'settings' | 'skills' | 'prompts' | 'memory' | 'history';

export interface SyncConfig {
  enabled: boolean;
  repo: string;
  /** GitHub token (fine-grained PAT). Encrypted at rest via SecretVault. */
  githubToken: string;
  categories: SyncCategory[];
  lastSyncedAt?: string | undefined;
}
