import type { AcpNativeModeSelector, AcpRuntimeCommand } from '../../types/acp-runtime.js';
import type { ContentBlock } from '../../types/blocks.js';
import type { ChroniclePromptManifest } from '../../types/chronicle-prompt-manifest.js';
import type { AgentContext } from '../../types/context.js';
import type { ProviderErrorBody, ProviderErrorKind, Usage } from '../../types/provider.js';
import type { TodoItem } from '../../types/todo.js';

export interface ProviderEventMap {
  /** Fired before every physical provider/model attempt, including attempt zero. */
  'provider.attempt.started': {
    sessionId: string;
    traceId?: string | undefined;
    agentId?: string | undefined;
    logicalRequestId: string;
    promptManifestId?: string | undefined;
    attemptId: string;
    attempt: number;
    providerId: string;
    model: string;
    streaming: boolean;
    messageCount: number;
    toolCount: number;
    promptManifest?: ChroniclePromptManifest | undefined;
    startedAt: string;
    /** Kanban task this provider call belongs to, when known. */
    taskId?: string | undefined;
    /** Kanban board this provider call belongs to, when known. */
    boardId?: string | undefined;
  };
  /** Fired when one physical attempt returns a usable response. */
  'provider.attempt.completed': {
    sessionId: string;
    traceId?: string | undefined;
    agentId?: string | undefined;
    logicalRequestId: string;
    promptManifestId?: string | undefined;
    attemptId: string;
    attempt: number;
    providerId: string;
    model: string;
    startedAt: string;
    endedAt: string;
    durationMs: number;
    stopReason: string;
    usage: Usage;
    /** Kanban task this provider call belongs to, when known. */
    taskId?: string | undefined;
    /** Kanban board this provider call belongs to, when known. */
    boardId?: string | undefined;
  };
  /** Fired for every failed attempt, whether or not another retry follows. */
  'provider.attempt.failed': {
    sessionId: string;
    traceId?: string | undefined;
    agentId?: string | undefined;
    logicalRequestId: string;
    promptManifestId?: string | undefined;
    attemptId: string;
    attempt: number;
    providerId: string;
    model: string;
    startedAt: string;
    endedAt: string;
    durationMs: number;
    status: number;
    failureKind: string;
    description: string;
    retryable: boolean;
    retryScheduled: boolean;
    retryDelayMs?: number | undefined;
    providerRequestId?: string | undefined;
    /** Scrubbed provider failure envelope/body retained for diagnostics. */
    errorBody?: ProviderErrorBody | undefined;
    /** Kanban task this provider call belongs to, when known. */
    taskId?: string | undefined;
    /** Kanban board this provider call belongs to, when known. */
    boardId?: string | undefined;
  };
  'provider.response': {
    sessionId?: string | undefined;
    ctx: AgentContext;
    model: string;
    content?: ContentBlock[] | undefined;
    usage: Usage;
    /** Usage can cover multiple requests when the agent manages its own context. */
    agentOwned?: true | undefined;
    stopReason: string;
  };
  'provider.text_delta': { sessionId?: string | undefined; ctx: AgentContext; text: string };
  'provider.thinking_delta': { sessionId?: string | undefined; ctx: AgentContext; text: string };
  'provider.todos_updated': {
    sessionId: string;
    ctx: AgentContext;
    todos: TodoItem[];
    revision: number;
  };
  /** Fired when a live ACP leader session updates its native modes (`current_mode_update` / `config_option_update`). */
  'provider.acp_mode_updated': {
    sessionId: string;
    agentId: string;
    modes: AcpNativeModeSelector[];
  };
  /** Fired when a live ACP leader session advertises updated native slash commands (`available_commands_update`). */
  'provider.acp_commands_updated': {
    sessionId: string;
    agentId: string;
    commands: AcpRuntimeCommand[];
  };
  /**
   * Model output a provider measured but never streamed as text: an external
   * agent's tool-call steps (WrongForge leader). `tokens` were generated over
   * the last `durationMs`. Feeds the live token/speed meter only.
   */
  'provider.output_progress': {
    sessionId?: string | undefined;
    tokens: number;
    durationMs: number;
  };
  'provider.tool_use_start': {
    sessionId?: string | undefined;
    ctx: AgentContext;
    id: string;
    name: string;
  };
  'provider.tool_use_stop': {
    sessionId?: string | undefined;
    ctx: AgentContext;
    id: string;
    name: string;
  };
  /**
   * Fired when a single SSE event handler throws mid-stream. Best-effort: the
   * malformed event is skipped and the partial response built from earlier
   * events is preserved, so the stream is not aborted. `eventType` is the SSE
   * event's `type`; `msg` is the handler error message.
   */
  'provider.stream_error': {
    sessionId?: string | undefined;
    ctx: AgentContext;
    eventType: string;
    msg: string;
  };
  /**
   * Fired before each retry of a failed provider call. `attempt` is 1-based
   * (the first retry is attempt 1, etc.). `description` is the human-readable
   * one-liner from `ProviderError.describe()` — render this in the CLI/TUI
   * instead of grepping logger output for the raw JSON body.
   */
  'provider.retry': {
    sessionId?: string | undefined;
    providerId: string;
    attempt: number;
    delayMs: number;
    status: number;
    description: string;
    /** Scrubbed provider failure envelope/body retained for diagnostics. */
    errorBody?: ProviderErrorBody | undefined;
  };
  /**
   * Fired once when a provider call ultimately fails (retries exhausted, or
   * non-retryable error). Same shape as `provider.retry` minus the delay.
   * `retryable` is true when the failure is transient (timeout, 5xx, network,
   * rate limit) so re-running the turn later can succeed; hosts gate their
   * failed-run auto-resume on it.
   */
  'provider.error': {
    sessionId?: string | undefined;
    providerId: string;
    status: number;
    description: string;
    retryable: boolean;
    /** Scrubbed provider failure envelope/body retained for diagnostics. */
    errorBody?: ProviderErrorBody | undefined;
  };
  /**
   * Fired by the fallback-model extension when the primary model is overloaded
   * (after its own retries are exhausted) and the agent switches to the next
   * model in the configured `fallbackModels` chain. `providerSwitched` is true
   * when the fallback also changed the active provider (cross-provider). UIs
   * render this as a notice: "⚠ opus overloaded — falling back to planner".
   */
  'provider.fallback': {
    sessionId?: string | undefined;
    from: { providerId: string; model: string };
    to: { providerId: string; model: string };
    status: number;
    providerSwitched: boolean;
    /** Gate correlation id — set when a fallback gate mediated the switch. */
    requestId?: string | undefined;
    contextWindowWarning?:
      | {
          fromMaxContext: number;
          toMaxContext: number;
          currentTokens?: number | undefined;
        }
      | undefined;
  };
  /**
   * The fallback extension moved a conversation back from its fallback model to its primary
   * (the half-open recovery probe). The next request goes to `to`; if it fails, the chain
   * engages again and `provider.fallback` follows.
   */
  'provider.primary_restored': {
    sessionId?: string | undefined;
    from: { providerId: string; model: string };
    to: { providerId: string; model: string };
    timestamp: number;
  };
  /**
   * The fallback extension deferred a half-open primary recovery probe because
   * the target model's known context window cannot fit the current request.
   * The active fallback stays selected; no doomed primary request is sent.
   */
  'provider.primary_probe_context_blocked': {
    sessionId?: string | undefined;
    providerId: string;
    model: string;
    currentTokens: number;
    maxContext: number;
    timestamp: number;
  };
  /**
   * Fired by the fallback gate function (supplied to the fallback-model
   * extension via `FallbackModelDeps.fallbackGate`) when the chain is about
   * to engage, BEFORE attempting any fallback entry. Carries the full
   * candidate list so the UI can show a modal with a countdown and manual
   * pick. The gate waits for a `provider.fallback_choice` event bus emission
   * (or the countdown timer) before proceeding with the chosen model or
   * auto-switching to the next candidate.
   */
  'provider.fallback_pending': {
    sessionId?: string | undefined;
    from: { providerId: string; model: string };
    status: number;
    candidates: Array<{
      providerId: string;
      model: string;
    }>;
    /** Seconds the UI should count down before auto-switching to the next model. */
    autoSwitchSeconds: number;
    /** Unique request id — the UI echoes this back in the choice message. */
    requestId: string;
    timestamp: number;
  };
  /**
   * Fired when a (providerId, model) pair transitions between
   * healthy/degraded/blocked states. The tracker emits this so the
   * CLI/TUI/WebUI can render a live status indicator.
   */
  'provider.status_changed': {
    providerId: string;
    model: string;
    oldState: 'healthy' | 'degraded' | 'blocked';
    newState: 'healthy' | 'degraded' | 'blocked';
    reason: string;
    timestamp: number;
    stateExpiresAt?: number | undefined;
    /** Last-error context for durable audit logs; absent on clean transitions. */
    lastErrorKind?: ProviderErrorKind | undefined;
    lastErrorStatus?: number | null | undefined;
    lastErrorMessage?: string | null | undefined;
    lastSessionId?: string | null | undefined;
    lastAgentId?: string | null | undefined;
  };
  /**
   * Fired by the UI when the user manually picks a model from the
   * fallback modal. The fallback gate listens for this event (matched
   * by `requestId`) to resolve with the chosen model instead of waiting
   * for the countdown.
   */
  'provider.fallback_choice': {
    requestId: string;
    providerId?: string | undefined;
    model?: string | undefined;
    /** When true, auto-switch to the next candidate (countdown expired or Esc). */
    autoSwitch?: boolean | undefined;
  };
  /**
   * Fired when the agent's actively selected (primary, not fallback)
   * provider/model is blocked and will be skipped. The CLI/TUI should
   * surface this prominently — the user's chosen provider has a known
   * problem and the agent has rotated to a fallback. The user can then
   * decide whether to switch providers, wait, or overrule the block.
   *
   * This is a one-shot event (one per agent turn when blocked).
   */
  'provider.active_blocked': {
    providerId: string;
    model: string;
    state: 'blocked';
    /** The fallback provider/model the agent will try instead. */
    fallbackProviderId: string;
    fallbackModel: string;
    /** Description of the last error that led to this state. */
    lastError: string;
    sessionId?: string | undefined;
    timestamp: number;
  };
  /**
   * The backend answered with another model than the one requested — e.g. the
   * ChatGPT backend routes accounts flagged for high-risk cyber activity to a
   * fallback model. Provider-reported (never inferred from a model-name diff,
   * which aliases would trip), and emitted once per change, not per request.
   */
  'provider.model_rerouted': {
    sessionId?: string | undefined;
    providerId: string;
    requested: string;
    served: string;
    reason?: string | undefined;
    timestamp: number;
  };
  /**
   * Fired when the active provider/model is switched (e.g. via /model, UI switcher, or API).
   */
  'provider.model_switched': {
    sessionId?: string | undefined;
    from?: { providerId: string; model: string } | undefined;
    to: { providerId: string; model: string };
    timestamp: number;
  };
}
