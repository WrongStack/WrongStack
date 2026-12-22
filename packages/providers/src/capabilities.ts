import type {
  Capabilities,
  CustomModelDefinition,
  ModelsRegistry,
  ResolvedProvider,
  WireFamily,
} from '@wrongstack/contracts/types';
import { classifyFamily } from '@wrongstack/core/models';
import { capabilitiesForFamily } from './family-capabilities.js';

/**
 * Per-registry capability cache, tagged with the registry's catalog generation
 * when it exposes one. A generation mismatch means the catalog changed since
 * the entry was built, so the whole map is discarded — pull-based, so it never
 * depends on when (or in which order) refresh listeners run.
 */
const REGISTRY_CAP_CACHE = new WeakMap<
  ModelsRegistry,
  { generation: number | undefined; map: Map<string, Capabilities> }
>();
const CUSTOM_MODEL_IDS = new WeakMap<Record<string, CustomModelDefinition>, number>();
const WRAPPED_REFRESH = new WeakSet<ModelsRegistry>();
const WRAPPED_OVERLAY = new WeakSet<ModelsRegistry>();
let nextCustomModelId = 1;

export const FAMILY_BY_PROVIDER_ID: Partial<Record<string, WireFamily>> = {
  'anthropic-oauth': 'anthropic-oauth',
  kiro: 'kiro',
  'github-copilot': 'github-copilot',
  'google-antigravity': 'google-antigravity',
  'openai-codex': 'openai-codex',
  'openai-chatgpt': 'openai',
  'openai-compatible': 'openai-compatible',
  ollama: 'openai-compatible',
  lmstudio: 'openai-compatible',
  vllm: 'openai-compatible',
  llamacpp: 'openai-compatible',
};

/**
 * Providers absent from models.dev whose per-model facts live under another
 * catalog id. Shared with `model-output-limits.ts` so the per-request output
 * ceiling resolves through exactly the same aliasing rules as the capability
 * overlay.
 */
export const SIBLING_CATALOG_BY_FAMILY: Partial<Record<WireFamily, string>> = {
  'anthropic-oauth': 'anthropic',
  'github-copilot': 'openai',
  // Antigravity serves Gemini, so Gemini's catalog entry carries its per-model
  // facts. It can also serve Claude-branded models through the same envelope;
  // those ids simply are not in the `google` catalog, so the lookup misses and
  // falls back rather than returning another model's numbers.
  'google-antigravity': 'google',
  'openai-codex': 'openai',
};

/**
 * Providers whose catalog entry lives under a models.dev id that is not their
 * own, keyed by provider TYPE rather than wire family (a gateway has no wire
 * family of its own).
 *
 * models.dev publishes the Vercel AI Gateway as provider `vercel`
 * (`npm: @ai-sdk/gateway`), and its model ids are already in gateway form —
 * `anthropic/claude-sonnet-5`. Do NOT try to resolve these by splitting the id
 * and looking the remainder up under `anthropic`: the two catalogs are not
 * guaranteed to agree on a slug. They happen to match for the Claude 5 family,
 * but the 4.x generation diverges (`anthropic/claude-sonnet-4.6` on the gateway
 * vs `claude-sonnet-4-6` on the provider), and a missed lookup silently drops
 * every limit back to a default.
 *
 * Shared with `model-output-limits.ts` so the per-request output ceiling
 * resolves through exactly the same aliasing rules as the capability overlay.
 */
export const CATALOG_ALIAS_BY_PROVIDER_TYPE: Partial<Record<string, string>> = {
  'ai-gateway': 'vercel',
};

/**
 * Providers with a catalog entry of their own that may still MISS a model,
 * keyed by provider type: the model is then looked up here instead.
 *
 * Unlike an alias this never replaces the provider's own entry. `openai-chatgpt`
 * used to alias to `openai` outright, so the plan account's snapshot was never
 * read: every surface showed the public API's 1.05M window instead of the
 * account's, and the TUI picker offered all of the API's models (embeddings,
 * realtime, gpt-3.5) under a plan that serves a handful.
 */
export const SIBLING_CATALOG_BY_PROVIDER_TYPE: Partial<Record<string, string>> = {
  'openai-chatgpt': 'openai',
};

/**
 * The models.dev id to read facts from for a saved provider entry. Checks the
 * config `type` first so a user alias (`gateway-work` → `type: "ai-gateway"`)
 * resolves the same as the canonical id.
 */
export function catalogProviderIdFor(providerId: string, type?: string | undefined): string {
  return (
    (type && Object.hasOwn(CATALOG_ALIAS_BY_PROVIDER_TYPE, type)
      ? CATALOG_ALIAS_BY_PROVIDER_TYPE[type]
      : undefined) ??
    (Object.hasOwn(CATALOG_ALIAS_BY_PROVIDER_TYPE, providerId)
      ? CATALOG_ALIAS_BY_PROVIDER_TYPE[providerId]
      : undefined) ??
    (type && type !== providerId ? type : providerId)
  );
}

function customCacheKey(customModels?: Record<string, CustomModelDefinition>): string {
  if (!customModels) return '';
  let id = CUSTOM_MODEL_IDS.get(customModels);
  if (id === undefined) {
    id = nextCustomModelId++;
    CUSTOM_MODEL_IDS.set(customModels, id);
  }
  return String(id);
}

function cacheKey(
  providerId: string,
  modelId: string,
  customModels?: Record<string, CustomModelDefinition>,
): string {
  return `${providerId}\u0000${modelId}\u0000${customCacheKey(customModels)}`;
}

/**
 * Split a gateway model id (`"anthropic/claude-sonnet-5"`) into the upstream
 * catalog provider and its native model id. Only the FIRST separator is
 * significant — model ids may themselves contain slashes
 * (`"meta/llama-3.1-70b/instruct"`).
 */
export function splitGatewayModelId(
  modelId: string,
): { providerId: string; modelId: string } | undefined {
  const slash = modelId.indexOf('/');
  if (slash <= 0 || slash === modelId.length - 1) return undefined;
  return { providerId: modelId.slice(0, slash), modelId: modelId.slice(slash + 1) };
}

export interface CapabilitiesForOptions {
  /**
   * models.dev id to read per-model facts from, when it differs from the
   * user-visible provider id (see {@link CATALOG_ALIAS_BY_PROVIDER_TYPE}).
   * Without it an AI Gateway provider resolves to the `unsupported` family —
   * whose baseline has `tools: false`, `streaming: false` and
   * `systemPrompt: false` — and the overlay silently strips every capability
   * the transport actually has.
   */
  catalogProviderId?: string | undefined;
  /**
   * Baseline to overlay catalog facts onto, replacing the wire-family default.
   * Pass a transport's self-declared capabilities when the family map cannot
   * describe it — otherwise an unknown provider id silently downgrades a fully
   * capable transport to the `unsupported` baseline.
   */
  baseCapabilities?: Capabilities | undefined;
}

/**
 * A model fact AND-ed with the wire-family baseline. An UNKNOWN fact
 * (`undefined`) inherits the baseline rather than restricting it — see the
 * tri-state note in `capabilitiesFor`.
 */
function gate(fact: boolean | undefined, baseline: boolean): boolean {
  return fact === undefined ? baseline : fact && baseline;
}

/**
 * Vision is gated on whether the WIRE can carry an image, not on the family's
 * default. `openai-compatible` defaults to no vision because an unknown model
 * behind it is most likely text-only — but its transport sends `image_url`
 * parts, so a model the catalog says takes images must get them. AND-ing that
 * fact with the default reported every vision model on OpenRouter, xAI, Poe,
 * DeepInfra, … as text-only, and images were refused or detoured through a
 * vision MCP. Only the `unsupported` family has no transport to carry one.
 */
function gateVision(
  fact: boolean | undefined,
  baseline: boolean,
  family: WireFamily,
  hasBaseCapabilities = false,
): boolean {
  if (fact === undefined) return baseline;
  return fact && (baseline || family !== 'unsupported' || hasBaseCapabilities);
}

/**
 * `mergeOverlay` injects runtime-discovered models into the catalog. It is not
 * on the `ModelsRegistry` interface, so probe for it.
 *
 * Without this the cache negative-caches: any `(provider, model)` resolved
 * BEFORE discovery lands is pinned to the family baseline until the next
 * `refresh()`. That is exactly the "I entered a key but the model still has no
 * tools" failure, and it only reproduces when something touches capabilities
 * early — so it would surface as an intermittent bug, not a consistent one.
 */
function ensureOverlayInvalidatesCache(registry: ModelsRegistry): void {
  // Its own guard: a registry without `refresh` never enters WRAPPED_REFRESH,
  // so relying on that set would re-wrap on every call and build an unbounded
  // wrapper chain.
  if (WRAPPED_OVERLAY.has(registry)) return;
  const holder = registry as { mergeOverlay?: (payload: unknown, opts?: unknown) => void };
  if (typeof holder.mergeOverlay !== 'function') return;
  WRAPPED_OVERLAY.add(registry);
  const original = holder.mergeOverlay.bind(registry);
  holder.mergeOverlay = (payload: unknown, opts?: unknown) => {
    REGISTRY_CAP_CACHE.delete(registry);
    original(payload, opts);
  };
}

function capabilityCacheFor(registry: ModelsRegistry): Map<string, Capabilities> {
  const generation = registry.catalogGeneration?.();
  const entry = REGISTRY_CAP_CACHE.get(registry);
  if (entry && entry.generation === generation) return entry.map;
  const fresh = { generation, map: new Map<string, Capabilities>() };
  REGISTRY_CAP_CACHE.set(registry, fresh);
  return fresh.map;
}

function ensureRefreshInvalidatesCache(registry: ModelsRegistry): void {
  // A registry with a catalog generation invalidates through
  // `capabilityCacheFor` — covering refresh AND runtime overlay merges — so
  // it needs no method wrapping.
  if (typeof registry.catalogGeneration === 'function') return;
  if (WRAPPED_REFRESH.has(registry)) return;
  ensureOverlayInvalidatesCache(registry);
  // Registries in tests (or minimal mocks) may not expose refresh; skip wrapping
  // so the cache stays per-process for the lifetime of the registry. A real
  // catalog refresh on such a registry would be a no-op anyway.
  if (typeof registry.refresh !== 'function') return;
  const originalRefresh = registry.refresh.bind(registry);
  registry.refresh = async () => {
    REGISTRY_CAP_CACHE.delete(registry);
    return originalRefresh();
  };
  WRAPPED_REFRESH.add(registry);
}

/**
 * Resolve capabilities for a (provider, model) pair using the family default
 * as a baseline and overlaying per-model facts from the ModelsRegistry.
 *
 * Priority chain (highest first):
 *  1. customModels[modelId].capabilities  — user-defined per-model overrides
 *  2. model facts from registry           — sub-fields AND-ed with base
 *  3. family default                      — e.g. 32K for openai-compatible
 */
export async function capabilitiesFor(
  registry: ModelsRegistry,
  providerId: string,
  modelId: string,
  customModels?: Record<string, CustomModelDefinition>,
  options?: CapabilitiesForOptions,
): Promise<Capabilities> {
  ensureRefreshInvalidatesCache(registry);
  const registryCache = capabilityCacheFor(registry);

  const key = cacheKey(providerId, modelId, customModels);
  // `options` change the answer but are not part of the key: a transport's declared
  // `baseCapabilities` and a `catalogProviderId` alias both alter what this pair must resolve to.
  // Serving the first call's result to the other pinned a capable gateway to the `unsupported`
  // baseline (tools/streaming/systemPrompt off) for the life of the process.
  const cacheable =
    options?.baseCapabilities === undefined && options?.catalogProviderId === undefined;
  const cached = cacheable ? registryCache.get(key) : undefined;
  if (cached) {
    return cached;
  }

  // Catalog lookups may run against an aliased id; the cache key, the family
  // map and the custom-model overrides all stay on the id the user typed.
  const catalogProviderId = options?.catalogProviderId ?? providerId;
  const provider = await registry.getProvider(catalogProviderId);
  const catalogModel = provider?.models.find((entry) => entry.id === modelId);
  const modelFamily = classifyFamily(catalogModel?.provider?.npm);
  const knownFamily =
    modelFamily !== 'unsupported'
      ? modelFamily
      : (FAMILY_BY_PROVIDER_ID[catalogProviderId] ??
        FAMILY_BY_PROVIDER_ID[providerId] ??
        (provider?.family !== 'unsupported' ? provider?.family : undefined));
  const family = knownFamily ?? 'unsupported';
  const siblingProviderId =
    SIBLING_CATALOG_BY_FAMILY[family] ??
    SIBLING_CATALOG_BY_PROVIDER_TYPE[catalogProviderId] ??
    SIBLING_CATALOG_BY_PROVIDER_TYPE[providerId];
  const needsSiblingLookup =
    Boolean(siblingProviderId) &&
    (!provider ||
      provider.family === 'unsupported' ||
      !catalogModel ||
      catalogModel.modalities?.input === undefined ||
      catalogModel.limit?.output === undefined);
  const siblingProvider =
    siblingProviderId && needsSiblingLookup
      ? await registry.getProvider(siblingProviderId)
      : undefined;
  const gatewaySplit =
    !catalogModel?.modalities?.input && !siblingProvider ? splitGatewayModelId(modelId) : undefined;
  const upstreamProvider =
    gatewaySplit && gatewaySplit.providerId !== catalogProviderId
      ? await registry.getProvider(gatewaySplit.providerId)
      : undefined;
  const model =
    (await registry.getModel(catalogProviderId, modelId)) ??
    (siblingProviderId ? await registry.getModel(siblingProviderId, modelId) : undefined) ??
    (gatewaySplit
      ? await registry.getModel(gatewaySplit.providerId, gatewaySplit.modelId)
      : undefined);
  const base = options?.baseCapabilities ?? capabilitiesForFamily(family);

  // User-defined custom model overrides take top priority when present.
  const customDef = customModels?.[modelId];
  const customCaps = customDef?.capabilities;
  // `CustomModelDefinition` carries the output ceiling in two places: the
  // top-level `maxOutput` (what `/models add --max-output` and the WebUI
  // model editor write) and `capabilities.maxOutput` (a full capability
  // overlay). Reading only the latter silently dropped every value the CLI
  // flag ever set.
  const customMaxOutput = customDef?.maxOutput ?? customCaps?.maxOutput;

  // Without any model info at all, return base (possibly with custom overrides
  // or known vision model heuristic for metadata-less discovered models).
  if (!model && !customCaps && customMaxOutput === undefined) {
    const inferredVision = inferKnownVisionModelId(modelId);
    const value = {
      ...base,
      ...(inferredVision
        ? { vision: gateVision(true, base.vision, family, Boolean(options?.baseCapabilities)) }
        : {}),
    };
    if (cacheable) registryCache.set(key, value);
    return value;
  }

  // maxContext resolution:
  //  1. customCaps.maxContext              — user explicitly overrides
  //  2. model.capabilities.maxContext      — registry getModel()
  //  3. raw model limit.context            — direct provider.models fallback
  //  4. base.maxContext                    — family default
  //
  // NOTE: `limit.output` is deliberately NOT part of this chain. It names the
  // model's per-RESPONSE output ceiling, which is orders of magnitude smaller
  // than the context window (e.g. 8K output vs 200K context). Falling back to
  // it silently collapses the reported/compaction context window — the source
  // of "context window shrinks mid-session" bugs when a refreshed catalog entry
  // has `limit.context` missing but `limit.output` present. When the true
  // context window is unknown, fall through to the family default instead.
  //
  // maxOutput uses its own chain against `limit.output` below — that IS the
  // correct source for the per-response output ceiling and drives subagent
  // `Request.maxTokens` (Chimera etc.).
  const rawProvider = bestRawProvider(provider, siblingProvider);
  const primaryRawModel = rawProvider?.models.find((m) => m.id === modelId);
  const fallbackRawModel =
    siblingProvider?.models.find((m) => m.id === modelId) ??
    (gatewaySplit
      ? upstreamProvider?.models.find((m) => m.id === gatewaySplit.modelId)
      : undefined);
  const rawModel = primaryRawModel ?? fallbackRawModel;
  const rawInputModalities =
    primaryRawModel?.modalities?.input ?? fallbackRawModel?.modalities?.input;
  const catalogMaxContext =
    model?.capabilities.maxContext ||
    primaryRawModel?.limit?.context ||
    fallbackRawModel?.limit?.context ||
    base.maxContext;
  const catalogMaxOutput =
    model?.capabilities.maxOutput ||
    primaryRawModel?.limit?.output ||
    fallbackRawModel?.limit?.output ||
    base.maxOutput;

  // Per-field priority: customCaps (if set) → model facts AND-ed with base → base.
  // AND-ing with base is conservative: a model can't have a capability the
  // wire family doesn't support. Custom overrides skip this guard because
  // the user explicitly opted in.
  //
  // The facts are TRI-STATE. `ResolvedModel` coerces unknowns to `false` at the
  // registry boundary (`tool_call ?? false`), so read them from the raw catalog
  // entry, which preserves the distinction. It matters for runtime-discovered
  // models: a gateway that lists a model without metadata is saying "I don't
  // know", and treating that as "no tools" makes the model unusable as an agent
  // model. Only an EXPLICIT false restricts; silence inherits the baseline.
  const modelTools = rawModel
    ? (primaryRawModel?.tool_call ?? fallbackRawModel?.tool_call)
    : model?.capabilities.tools;
  const modelVision = rawModel
    ? rawInputModalities
      ? rawInputModalities.includes('image')
      : inferKnownVisionModelId(modelId)
    : (model?.capabilities.vision ?? inferKnownVisionModelId(modelId));
  const modelReasoning = rawModel
    ? (primaryRawModel?.reasoning ??
      (primaryRawModel?.reasoningConfig !== undefined ? true : undefined) ??
      fallbackRawModel?.reasoning ??
      (fallbackRawModel?.reasoningConfig !== undefined ? true : undefined))
    : model?.capabilities.reasoning;
  // PDF input only when the catalog says so: there is no family default, and
  // a model without it gets a document's extracted text instead.
  const modelPdf = rawModel
    ? rawInputModalities?.includes('pdf') === true
    : model?.capabilities.pdf === true;

  const value = {
    ...base,
    // Capability booleans: AND model facts with base unless custom overrides
    tools: customCaps?.tools ?? gate(modelTools, base.tools),
    parallelTools: customCaps?.parallelTools ?? gate(modelTools, base.parallelTools),
    vision:
      customCaps?.vision ??
      gateVision(modelVision, base.vision, family, Boolean(options?.baseCapabilities)),
    pdf: customCaps?.pdf ?? modelPdf,
    reasoning: customCaps?.reasoning ?? modelReasoning ?? base.reasoning,
    // Scalar fields: custom override wins, then catalog, then base
    maxContext: customCaps?.maxContext ?? catalogMaxContext,
    maxOutput: customMaxOutput ?? catalogMaxOutput,
    streaming: customCaps?.streaming ?? base.streaming,
    promptCache: customCaps?.promptCache ?? base.promptCache,
    systemPrompt: customCaps?.systemPrompt ?? base.systemPrompt,
    jsonMode: customCaps?.jsonMode ?? base.jsonMode,
    cacheControl: customCaps?.cacheControl ?? base.cacheControl,
    // Extended parameters: custom override wins, then family default
    topK: customCaps?.topK ?? base.topK,
    frequencyPenalty: customCaps?.frequencyPenalty ?? base.frequencyPenalty,
    presencePenalty: customCaps?.presencePenalty ?? base.presencePenalty,
    seed: customCaps?.seed ?? base.seed,
    structuredOutput: customCaps?.structuredOutput ?? base.structuredOutput,
    logprobs: customCaps?.logprobs ?? base.logprobs,
    audio: customCaps?.audio ?? base.audio,
    multipleCompletions: customCaps?.multipleCompletions ?? base.multipleCompletions,
  };
  if (cacheable) registryCache.set(key, value);
  return value;
}

function bestRawProvider(
  provider: ResolvedProvider | undefined,
  siblingProvider: ResolvedProvider | undefined,
): ResolvedProvider | undefined {
  if (provider && provider.family !== 'unsupported') return provider;
  return siblingProvider ?? provider;
}

const KNOWN_VISION_MODEL_RE =
  /(?:^|[/:_-])(?:llava|bakllava|moondream|pixtral|minicpm-v|internvl|molmo|paligemma|idefics|fuyu|cogvlm|qwen[0-9.]*-vl|deepseek-vl|yi-vl|kimi-vl|kimi-k2\.5|glm-4(?:\.\d+)?v|gemma-?3(?:-[0-9]+b|-it|:)|gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-5|claude-3|claude-(?:sonnet|opus|haiku|fable)-[45]|gemini-(?:1\.5|2|3)|grok-(?:2-vision|4))(?:$|[/:._-])|(?:^|[/:_-])(?:vl|vision)(?:$|[/:._-])/i;

function inferKnownVisionModelId(modelId: string): true | undefined {
  if (!modelId) return undefined;
  return KNOWN_VISION_MODEL_RE.test(modelId) ? true : undefined;
}
