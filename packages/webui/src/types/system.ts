import type { ModelProvenance } from '@wrongstack/contracts/types';
import type { SessionScopedPayload } from './protocol-core.js';

/** Moved to webui-protocol (conversation-core.ts), the single source the SDK shares. */
export type { WSSessionsList } from '@wrongstack/webui-protocol';

export interface WSDiagGet {
  type: 'diag.get';
  payload: SessionScopedPayload & {
    provider: string;
    model: string;
    cwd: string;
    sessionId: string;
    tools: { count: number; names: string[] };
    /** Provider maxTools limit (0 = no limit). */
    maxTools: number;
    /** Tools dropped from requests because they exceed maxTools. */
    droppedTools: number;
    features: { memory: boolean; skills: boolean; modelsRegistry: boolean };
    mode: string;
    usage: { input: number; output: number; cacheRead?: number | undefined };
    messages: number;
    todos: number;
  };
}

/** The slash commands the engine runs itself (`command.list`). */
export interface WSCommandCatalog {
  type: 'command.catalog';
  payload: {
    requestId?: string | undefined;
    commands: Array<{
      name: string;
      aliases: string[];
      description: string;
      category: string;
      argsHint?: string | undefined;
      help?: string | undefined;
      destructive: boolean;
    }>;
  };
}

/** What an engine command printed (`command.run`), or why it failed. */
export interface WSCommandResult {
  type: 'command.result';
  payload: {
    requestId?: string | undefined;
    name: string;
    message?: string | undefined;
    error?: string | undefined;
    runText?: string | undefined;
  };
}

export interface WSStatsGet {
  type: 'stats.get';
  payload: SessionScopedPayload & {
    sessionId: string;
    provider: string;
    model: string;
    usage: {
      input: number;
      output: number;
      cacheRead?: number | undefined;
      cacheWrite?: number | undefined;
    };
    cache: {
      readTokens: number;
      writeTokens: number;
      hitRatio: number;
      providers?: Array<{
        provider: string;
        input: number;
        cacheRead: number;
        cacheWrite: number;
        hitRatio: number;
      }>;
    } | null;
    currentRequest?: { input: number; cacheRead: number; cacheWrite: number } | undefined;
    cost: number;
    messages: number;
    readFiles: number;
    tools: number;
    sideEffectCount?: number | undefined;
    elapsedMs: number;
  };
}

export interface WSSideEffects {
  type: 'side_effects';
  payload: SessionScopedPayload & {
    sideEffects: Array<{
      toolUseId: string;
      toolName: string;
      ts: string;
      input: Record<string, unknown>;
      outcome?: string | undefined;
      risk: string;
    }>;
  };
}

export interface WSSessionInspect {
  type: 'session.inspect';
  payload: {
    id: string;
    title?: string | undefined;
    name?: string | undefined;
    model?: string | undefined;
    provider?: string | undefined;
    startedAt?: string | undefined;
    endedAt?: string | undefined;
    tokenTotal?: number | undefined;
    outcome?: 'completed' | 'error' | 'timeout' | 'aborted' | undefined;
    messageCount?: number | undefined;
    iterationCount?: number | undefined;
    toolCallCount?: number | undefined;
    toolErrorCount?: number | undefined;
    fileChangeCount?: number | undefined;
    compactionCount?: number | undefined;
    toolBreakdown?: Record<string, number> | undefined;
    events?: Array<{ ts: string; type: string; label: string; detail: string }> | undefined;
    fileEvents?:
      | Array<{ operation: string; filePath: string; toolName: string; ts: string }>
      | undefined;
    lastUserMessage?: string | undefined;
    error?: string | undefined;
  };
}

// --- Provider/Model/Key management (mirrors TUI/CLI auth-menu experience) ---

export interface WSProviderCatalog {
  type: 'provider.catalog';
  payload: {
    providers: Array<{
      id: string;
      name: string;
      family: string;
      apiBase?: string | undefined;
      envVars: string[];
      modelCount: number;
      hasApiKey: boolean;
    }>;
  };
}

export interface ProviderCatalogModelMatch {
  providerId: string;
  providerName: string;
  modelId: string;
  name: string;
  description?: string | undefined;
  releaseDate?: string | undefined;
  contextWindow?: number | undefined;
  maxOutput?: number | undefined;
  inputCost?: number | undefined;
  outputCost?: number | undefined;
  provenance?: ModelProvenance | undefined;
  capabilities: string[];
}

export type FallbackSuggestionId = 'strong' | 'balanced' | 'fast' | 'budget';

/** One model in a suggested chain — mirrors core `FallbackSuggestionEntry`. */
export interface FallbackSuggestionEntry {
  ref: string;
  provider: string;
  model: string;
  name: string;
  strength: number;
  speed: number;
  cheapness: number;
  contextWindow?: number | undefined;
  inputCost?: number | undefined;
  outputCost?: number | undefined;
  releaseDate?: string | undefined;
  reasoning: boolean;
  unstable: boolean;
}

/** Mirrors core `FallbackSuggestion` (`@wrongstack/core/models`). */
export interface FallbackSuggestion {
  id: FallbackSuggestionId;
  chain: string[];
  entries: FallbackSuggestionEntry[];
  score: number;
  providerCount: number;
  source: 'heuristic' | 'llm';
  rationale?: string | undefined;
}

export interface WSFallbackSuggest {
  type: 'fallback.suggest';
  payload: {
    requestId?: string | undefined;
    sessionId?: string | undefined;
    mode?: 'heuristic' | 'llm' | undefined;
    chainLength?: number | undefined;
    /** Live exclusion lists — the server's config copy can lag a fresh toggle. */
    disabledModels?: string[] | undefined;
    disabledProviders?: string[] | undefined;
  };
}

export interface WSFallbackSuggestions {
  type: 'fallback.suggestions';
  payload: {
    requestId?: string | undefined;
    sessionId?: string | undefined;
    mode: 'heuristic' | 'llm';
    suggestions: FallbackSuggestion[];
    /** Size of the reachable pool the suggestions were drawn from. */
    candidateCount: number;
    /** `provider/model` that ran the LLM pass. */
    llmModel?: string | undefined;
    /** Why the LLM pass fell back to the heuristic result (or a collection failure). */
    error?: string | undefined;
    /** LLM chains rejected for naming a model outside the pool. */
    rejected?: number | undefined;
  };
}

export interface WSCatalogModelSearchResult {
  type: 'provider.models.search_result';
  payload: {
    query: string;
    matches: ProviderCatalogModelMatch[];
  };
}

export interface WSProviderModels {
  type: 'provider.models';
  payload: {
    provider: string;
    models: Array<{
      id: string;
      name: string;
      description?: string | undefined;
      releaseDate?: string | undefined;
      contextWindow?: number | undefined;
      maxOutput?: number | undefined;
      inputCost?: number | undefined;
      outputCost?: number | undefined;
      provenance?: ModelProvenance | undefined;
      capabilities: string[];
    }>;
  };
}

export interface WSSavedProviders {
  type: 'providers.saved';
  payload: {
    providers: Array<{
      id: string;
      type?: string | undefined;
      family?: string | undefined;
      baseUrl?: string | undefined;
      /** Saved model allowlist, in the order the user pinned them. */
      models?: string[] | undefined;
      /** Per-model metadata. Mirrors CustomModelDefinition + ME-2 modelsDev. */
      customModels?:
        | Record<
            string,
            {
              name?: string | undefined;
              maxOutput?: number | undefined;
              capabilities?:
                | Partial<{
                    tools: boolean;
                    parallelTools: boolean;
                    vision: boolean;
                    streaming: boolean;
                    promptCache: boolean;
                    systemPrompt: boolean;
                    jsonMode: boolean;
                    reasoning: boolean;
                    maxContext: number;
                    maxOutput: number;
                    cacheControl: string;
                  }>
                | undefined;
              modelsDev?: Record<string, unknown> | undefined;
            }
          >
        | undefined;
      /** First entry of `models`, surfaced for the panel's "Using" line. */
      pickedModelId?: string | undefined;
      /** Set when an HQ key vault manages this provider. */
      hq?: { profileId: string } | undefined;
      apiKeys: Array<{
        label: string;
        maskedKey: string;
        isActive: boolean;
        createdAt: string;
        fromHq?: boolean | undefined;
      }>;
    }>;
  };
}

/** This machine's HQ key-vault connection ("Import from HQ"). */
export interface WSHqState {
  type: 'hq.state';
  payload: {
    available: boolean;
    enrolled: boolean;
    hqUrl?: string | undefined;
    hqFingerprint?: string | undefined;
    deviceFingerprint?: string | undefined;
    status?: string | undefined;
    granted?:
      | Array<{
          id: string;
          type: string;
          family?: string | undefined;
          baseUrl?: string | undefined;
          keyCount: number;
          activeKey?: string | undefined;
        }>
      | undefined;
    grantedError?: string | undefined;
    report?: string[] | undefined;
    error?: string | undefined;
  };
}

export interface WSProviderModelTestStarted {
  type: 'provider.test.started';
  payload: {
    requestId: string;
    providerId: string;
    modelIds: string[];
    total: number;
    timeoutMs: number;
    maxTokens: number;
  };
}

export interface WSProviderModelTestResult {
  type: 'provider.test.result';
  payload: {
    requestId: string;
    providerId: string;
    modelId: string;
    status: 'passed' | 'failed' | 'cancelled';
    diagnosis: string;
    latencyMs: number;
    stopReason?: string | undefined;
    usage?: { input: number; output: number; cacheRead?: number; cacheWrite?: number } | undefined;
    error?: string | undefined;
    errorKind?: string | undefined;
    httpStatus?: number | undefined;
    family?: string | undefined;
    wire?: string | undefined;
    maxContext?: number | undefined;
    maxOutput?: number | undefined;
    inputCost?: number | undefined;
    outputCost?: number | undefined;
    capabilities?: string[] | undefined;
  };
}

export interface WSProviderModelTestComplete {
  type: 'provider.test.complete';
  payload: {
    requestId: string;
    providerId: string;
    passed: number;
    failed: number;
    cancelled: number;
    error?: string | undefined;
  };
}

/**
 * Health-probe result for a single provider, broadcast in reply to a
 * `provider.probe` client message. Mirrors the `ProbeResult` shape
 * from `@wrongstack/runtime/probe`, plus the `providerId` so panels
 * can route the reply to the right card.
 */
export interface WSProviderProbe {
  type: 'provider.probe';
  payload: {
    providerId: string;
    ok: boolean;
    status: string;
    httpStatus?: number | undefined;
    elapsedMs?: number | undefined;
    modelCount?: number | undefined;
    modelIds?: string[] | undefined;
    detail?: string | undefined;
  };
}

export interface WSKeyOperationResult {
  type: 'key.operation_result';
  payload: {
    success: boolean;
    message: string;
    /** Correlates an acknowledged operation with its submitting form. */
    requestId?: string | undefined;
    /** A `user_message` that met a running turn: it waits in the prompt queue. */
    queued?: boolean | undefined;
    /**
     * The tab whose request this answers.
     *
     * This is the server's general-purpose result channel — provider keys,
     * prefs, session operations, MCP, git, shell, the worklist — and it used
     * to carry no session at all. One socket serves up to four tabs, so a
     * background tab's failure toast popped on whichever tab was in front
     * while the tab that actually failed showed nothing.
     *
     * Optional because a result raised outside a dispatch (a watcher, a
     * timer) genuinely has no asking tab; those still fall back to the tab in
     * front. The server stamps this at the dispatch boundary — see
     * `runWithDispatchSession` in webui-server/ws-utils.ts, and
     * docs/archive/local/audit/webui-full-review-2026-09-03.md B-05.
     */
    sessionId?: string | undefined;
  };
}

export interface WSModelSwitchResult {
  type: 'model.switch_result';
  payload: {
    requestId?: string | undefined;
    success: boolean;
    message: string;
    provider?: string | undefined;
    model?: string | undefined;
    previousProvider?: string | undefined;
    previousModel?: string | undefined;
    /** A leader run was active when the atomic switch committed. */
    runActive: boolean;
  };
}

/** Which subscription OAuth login a flow is running. */
export type OAuthKind = string;

export interface OAuthProviderMetadata {
  id: string;
  providerId: string;
  label: string;
  description?: string | undefined;
  /** Extended guidance, one entry per paragraph, rendered wrapped below the label. */
  notes?: readonly string[] | undefined;
  aliases?: readonly string[] | undefined;
  interactionTypes: readonly ('browser' | 'device_code')[];
}

export interface WSAuthOAuthProviders {
  type: 'auth.oauth.providers';
  payload: { providers: OAuthProviderMetadata[] };
}

/**
 * Progress for an in-flight subscription OAuth login, broadcast in reply to
 * `auth.oauth.start` / `auth.oauth.code`. `phase` drives the UI:
 *  - `awaiting_browser` — loopback flows: open `authorizeUrl` in a new tab.
 *  - `awaiting_code` — copilot device flow: show `userCode` + `verificationUri`.
 *  - `exchanging` / `fetching_models` — spinner states.
 *  - `success` — `providerId` is now saved (the `providers.saved` broadcast follows).
 *  - `error` — `message` carries the reason.
 */
export interface WSAuthOAuthStatus {
  type: 'auth.oauth.status';
  payload: {
    kind: OAuthKind;
    attemptId?: string | undefined;
    phase:
      | 'awaiting_browser'
      | 'awaiting_code'
      | 'exchanging'
      | 'fetching_models'
      | 'success'
      | 'error';
    providerId?: string | undefined;
    authorizeUrl?: string | undefined;
    verificationUri?: string | undefined;
    userCode?: string | undefined;
    /** True when a loopback listener bound (false → manual paste needed). */
    bound?: boolean | undefined;
    message?: string | undefined;
  };
}

export interface WSFilesList {
  type: 'files.list';
  payload: {
    files: string[];
    /** The request's query exactly as sent (absent from older engines). */
    query?: string | undefined;
  };
}

export type CompletionItemKind =
  | 'text'
  | 'method'
  | 'function'
  | 'constructor'
  | 'field'
  | 'variable'
  | 'class'
  | 'interface'
  | 'module'
  | 'property'
  | 'unit'
  | 'value'
  | 'enum'
  | 'keyword'
  | 'snippet'
  | 'file'
  | 'reference';

export interface WSCompletionRequest {
  type: 'completion.request';
  payload: {
    requestId: string;
    filePath: string;
    language: string;
    lineNumber: number;
    column: number;
    content?: string | undefined;
    prefix: string;
    suffix?: string | undefined;
    triggerCharacter?: string | undefined;
    triggerKind?: number | undefined;
    allowLlm?: boolean | undefined;
  };
}

export interface WSCompletionResult {
  type: 'completion.result';
  payload: {
    requestId: string;
    filePath: string;
    items: Array<{
      label: string;
      insertText: string;
      kind?: CompletionItemKind | undefined;
      detail?: string | undefined;
      documentation?: string | undefined;
      sortText?: string | undefined;
      source?: 'llm' | 'index' | 'lsp' | undefined;
    }>;
    error?: string | undefined;
  };
}

export interface WSTodosUpdated {
  type: 'todos.updated';
  payload: SessionScopedPayload & {
    todos: Array<{
      id: string;
      content: string;
      status: 'pending' | 'in_progress' | 'completed';
      activeForm?: string | undefined;
      /** Board-derived titles of the unfinished work this row waits on. */
      blockedBy?: string[] | undefined;
      kanbanBoardId?: string | undefined;
      kanbanTaskId?: string | undefined;
    }>;
  };
}

export interface WSTodosCleared {
  type: 'todos.cleared';
  payload?: Record<string, never>;
}
