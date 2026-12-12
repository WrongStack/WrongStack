/**
 * Mirror of the models.dev/api.json schema. Top-level is keyed by provider id.
 * We keep `unknown` for fields we don't read so the cached payload stays faithful.
 */

import type { ReasoningConfig, ReasoningEffort } from './provider.js';

export type ModelCatalogSource =
  | 'models-dev'
  | 'wrongstack-overlay'
  | 'provider-discovery'
  | 'user-config';

export interface ModelProvenance {
  /** Highest-precedence source that supplied fields for the effective model. */
  primary: ModelCatalogSource;
  /** Every source that contributed to this model, lowest to highest precedence. */
  sources: ModelCatalogSource[];
  /** Time a live provider snapshot observed the model. */
  observedAt?: string | undefined;
  /** True when the source's provider snapshot defines the complete available set. */
  authoritative?: boolean | undefined;
}

export type ModelsDevReasoningOption =
  | { type: 'toggle' }
  | { type: 'effort'; values?: ReasoningEffort[] | undefined }
  | { type: 'budget_tokens'; min?: number | undefined; max?: number | undefined };

export interface ModelsDevModel {
  id: string;
  name: string;
  /** WrongStack merge metadata; absent in raw upstream models.dev payloads. */
  provenance?: ModelProvenance | undefined;
  family?: string | undefined;
  /** Per-model SDK/wire override supplied by models.dev for mixed providers. */
  provider?: { npm?: string | undefined; api?: string | undefined } | undefined;
  /**
   * One-line capability blurb. Not part of the upstream models.dev schema —
   * carried by our curated overlay (`packages/cli/data/providers.json`, synced
   * from raw GitHub) for subscription models like openai-codex.
   */
  description?: string | undefined;
  attachment?: boolean | undefined;
  reasoning?: boolean | undefined;
  /** Native models.dev reasoning controls; normalized to reasoningConfig by the registry. */
  reasoning_options?: ModelsDevReasoningOption | ModelsDevReasoningOption[] | undefined;
  /** Provider field that must be replayed for interleaved reasoning/tool turns. */
  interleaved?: { field?: string | undefined } | boolean | undefined;
  reasoningConfig?: ReasoningConfig | undefined;
  tool_call?: boolean | undefined;
  temperature?: boolean | undefined;
  knowledge?: string | undefined;
  release_date?: string | undefined;
  last_updated?: string | undefined;
  open_weights?: boolean | undefined;
  /** Upstream lifecycle marker: `deprecated` / `beta` (absent = generally available). */
  status?: string | undefined;
  modalities?:
    | {
        input?: string[] | undefined;
        output?: string[] | undefined;
      }
    | undefined;
  cost?:
    | {
        input?: number | undefined;
        output?: number | undefined;
        cache_read?: number | undefined;
        cache_write?: number | undefined;
        cache_write_5m?: number | undefined;
        cache_write_1h?: number | undefined;
        /**
         * Unknown cost keys: upstream is NOT number-only (e.g. `tiers` is an
         * array of tier objects on ~300 models, census 2026-08-03). Keep this
         * index `unknown` — named keys above stay typed for consumers.
         */
        [k: string]: unknown;
      }
    | undefined;
  limit?:
    | {
        context?: number | undefined;
        output?: number | undefined;
      }
    | undefined;
  [k: string]: unknown;
}

export interface ModelsDevProvider {
  id: string;
  name: string;
  /** Env vars that hold the API key, in priority order. */
  env?: string[] | undefined;
  /** Identifies the wire format family (e.g. @ai-sdk/anthropic). */
  npm?: string | undefined;
  /** Default base URL when not provided by SDK defaults. */
  api?: string | undefined;
  /** Documentation URL. */
  doc?: string | undefined;
  /**
   * ChatGPT account providers only (curated overlay): the Codex
   * `client_version` the account catalog was verified at. Raises the
   * built-in pin without a release; never lowers it.
   */
  client_version?: string | undefined;
  models: Record<string, ModelsDevModel>;
}

export type ModelsDevPayload = Record<string, ModelsDevProvider>;

/**
 * Canonical wire-format families WrongStack knows how to speak natively.
 * Used by the provider registry to pick a transport.
 */
export type WireFamily =
  | 'anthropic'
  | 'anthropic-oauth'
  | 'openai'
  | 'openai-compatible'
  | 'openai-codex'
  | 'github-copilot'
  | 'google'
  | 'google-antigravity'
  | 'kiro'
  | 'unsupported';

export interface ResolvedProvider {
  id: string;
  name: string;
  family: WireFamily;
  apiBase?: string | undefined;
  envVars: string[];
  doc?: string | undefined;
  models: ModelsDevModel[];
  npm?: string | undefined;
}

export interface ResolvedModel {
  providerId: string;
  modelId: string;
  provenance?: ModelProvenance | undefined;
  capabilities: {
    tools: boolean;
    vision: boolean;
    /** Catalog `modalities.input` lists `pdf`. */
    pdf?: boolean | undefined;
    reasoning: boolean;
    maxContext: number;
    maxOutput?: number | undefined;
    knowledge?: string | undefined;
    reasoningConfig?: ReasoningConfig | undefined;
  };
  cost?: ModelsDevModel['cost'] | undefined;
}

export interface ModelsRegistry {
  /** Load (from cache or network). Idempotent; second call returns cached value. */
  load(opts?: { force?: boolean | undefined }): Promise<ModelsDevPayload>;
  /** Force-refresh from network and overwrite cache. */
  refresh(): Promise<ModelsDevPayload>;
  /** All providers, classified by wire family. */
  listProviders(): Promise<ResolvedProvider[]>;
  /** A single provider by id, or undefined. */
  getProvider(id: string): Promise<ResolvedProvider | undefined>;
  /** A model lookup with capabilities + cost. */
  getModel(providerId: string, modelId: string): Promise<ResolvedModel | undefined>;
  /** Suggest a default model for the given provider (latest by release_date). */
  suggestModel(providerId: string): Promise<string | undefined>;
  /** Cache freshness in seconds since last successful network fetch (Infinity if never). */
  ageSeconds(): Promise<number>;
  /**
   * Serve the on-disk cache (within the stale-age limit) without touching the
   * network. Resolves `true` when a base catalog was loaded, `false` when
   * there is no usable cache and the caller must fetch. Optional: minimal
   * registries (tests, stubs) omit it and callers fall back to `refresh()`.
   */
  loadCached?(): Promise<boolean>;
  /**
   * Monotonic counter bumped every time the served payload changes (first
   * load, refresh, runtime overlay merge). Derived caches compare it to know
   * they are stale without depending on listener registration order.
   */
  catalogGeneration?(): number;
  /**
   * Subscribe to payload replacements. Fired after the new payload is live,
   * so a listener reading the registry sees the new catalog. Returns an
   * unsubscribe function.
   */
  onCatalogChanged?(listener: (payload: ModelsDevPayload) => void): () => void;
}
