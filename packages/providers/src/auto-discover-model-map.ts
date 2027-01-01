import type { ModelsDevModel, ReasoningEffort } from '@wrongstack/contracts/types';

/**
 * Auto-discovery of an OpenAI-compatible server's model catalog.
 *
 * Many proxy/gateway servers (omniroute, LiteLLM, vLLM, LM Studio, …) expose a
 * `/v1/models` endpoint that returns far richer metadata than the bare OpenAI
 * spec — per-model `capabilities`, `context_length`, `max_output_tokens`,
 * `input_modalities`, a display `name`, etc. This module fetches that list and
 * maps it onto a `ModelsDevProvider` so the discovered models flow through the
 * exact same registry path as catalog (models.dev) models: factories are built
 * for them and per-model `Capabilities` resolve automatically — no hand-entered
 * model lists or capability overrides required.
 *
 * The wire format is the OpenAI "list" object. We read the documented OpenAI
 * fields and the common extended fields; anything missing degrades to a sane
 * default rather than failing.
 */

/** One entry from a `/v1/models` response. Only the fields we read are typed. */
export interface CompatibleModelEntry {
  id?: unknown;
  slug?: unknown;
  display_name?: unknown;
  visibility?: unknown;
  name?: unknown;
  description?: unknown;
  context_length?: unknown;
  max_input_tokens?: unknown;
  max_output_tokens?: unknown;
  /** OpenAI-spec field used by some servers in place of the extended ones. */
  max_tokens?: unknown;
  /** Vercel AI Gateway names the context window this way. */
  context_window?: unknown;
  max_context_window?: unknown;
  input_modalities?: unknown;
  output_modalities?: unknown;
  /**
   * ChatGPT account catalogs (`/codex/models`, the plan API's `/v1/models`)
   * enumerate reasoning efforts as `[{ effort, description }]`.
   */
  supported_reasoning_levels?: unknown;
  /** ChatGPT account catalogs: the model is retiring in favour of `upgrade.model`. */
  upgrade?: unknown;
  /** Vercel AI Gateway nests both directions under one object. */
  modalities?: {
    input?: unknown;
    output?: unknown;
  };
  created?: unknown;
  capabilities?: {
    tool_calling?: unknown;
    tools?: unknown;
    reasoning?: unknown;
    thinking?: unknown;
    vision?: unknown;
    temperature?: unknown;
  };
  /** OpenRouter nests modalities here rather than at the top level. */
  architecture?: {
    input_modalities?: unknown;
    output_modalities?: unknown;
  };
  /** OpenRouter reports the routed upstream's real ceilings here. */
  top_provider?: {
    context_length?: unknown;
    max_completion_tokens?: unknown;
  };
  /**
   * OpenRouter enumerates supported request parameters instead of a
   * capabilities object. The ARRAY'S PRESENCE is itself the signal: a server
   * that lists its parameters and omits `tools` is saying "no tools", whereas
   * a server that sends no array at all is saying nothing.
   */
  supported_parameters?: unknown;
  /** Per-token USD, as STRINGS on both OpenRouter and the Vercel Gateway. */
  pricing?: Record<string, unknown>;
  /** xAI quotes integer USD cents per 100 million tokens at the top level. */
  prompt_text_token_price?: unknown;
  cached_prompt_text_token_price?: unknown;
  completion_text_token_price?: unknown;
  /**
   * Model class. The Gateway sends `type` on `/v1/models`; `modelType` is the
   * AI SDK's own metadata field. Measured against the live endpoint: 315 models,
   * of which only 208 are `language` — the rest are embedding/video/image/
   * reranking/transcription/realtime/speech and must never reach a chat picker.
   */
  type?: unknown;
  modelType?: unknown;
}

/**
 * Tri-state capability read. `undefined` means "the source said nothing" and is
 * NOT the same as `false` — an unknown capability inherits the transport's
 * baseline downstream, whereas an explicit `false` restricts it. Collapsing the
 * two is what made every metadata-less discovered model tool-less.
 */
function asTriBool(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined;
}

/** Any `true` wins; `false` only survives when at least one source spoke. */
function foldSignals(...signals: Array<boolean | undefined>): boolean | undefined {
  let sawFalse = false;
  for (const signal of signals) {
    if (signal === true) return true;
    if (signal === false) sawFalse = true;
  }
  return sawFalse ? false : undefined;
}

/**
 * models.dev quotes cost in USD per 1M tokens; OpenRouter and the Vercel
 * Gateway both quote per-token, as strings. Normalize to the models.dev unit.
 */
function asPricePerMillion(v: unknown): number | undefined {
  if (typeof v === 'string' && v.trim().length === 0) return undefined;
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : Number.NaN;
  if (!Number.isFinite(n) || n < 0) return undefined;
  // Scaling a per-token price lands on binary-float noise
  // (`0.0000002 * 1e6 === 0.19999999999999998`), which then renders verbatim in
  // cost readouts. Six decimals is far finer than any published rate.
  return Math.round(n * 1_000_000 * 1e6) / 1e6;
}

const PRICE_FIELDS: Array<[target: string, sources: string[]]> = [
  ['input', ['input', 'prompt']],
  ['output', ['output', 'completion']],
  ['cache_read', ['cachedInputTokens', 'input_cache_read']],
  ['cache_write', ['cacheCreationInputTokens', 'input_cache_write']],
];

function mapPricing(
  pricing: Record<string, unknown> | undefined,
): Record<string, number> | undefined {
  if (!pricing) return undefined;
  const cost: Record<string, number> = {};
  for (const [target, sources] of PRICE_FIELDS) {
    for (const source of sources) {
      const value = asPricePerMillion(pricing[source]);
      if (value !== undefined) {
        cost[target] = value;
        break;
      }
    }
  }
  return Object.keys(cost).length > 0 ? cost : undefined;
}

/** xAI top-level prices are USD cents per 100M tokens → USD per 1M tokens. */
function mapXaiPricing(entry: CompatibleModelEntry): Record<string, number> | undefined {
  const cost: Record<string, number> = {};
  const fields: Array<[string, unknown]> = [
    ['input', entry.prompt_text_token_price],
    ['output', entry.completion_text_token_price],
    ['cache_read', entry.cached_prompt_text_token_price],
  ];
  for (const [name, raw] of fields) {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) cost[name] = raw / 10_000;
  }
  return Object.keys(cost).length > 0 ? cost : undefined;
}

function asPosInt(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  const floored = Math.floor(v);
  return floored > 0 ? floored : undefined;
}

/** `[{ effort: 'low' }, ...]` -> `['low', ...]`; undefined when the field is absent or not an array. */
function readSupportedReasoningEfforts(v: unknown): ReasoningEffort[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: ReasoningEffort[] = [];
  for (const level of v) {
    const effort =
      level && typeof level === 'object' ? (level as { effort?: unknown }).effort : undefined;
    if (typeof effort === 'string' && effort && !out.includes(effort as ReasoningEffort))
      out.push(effort as ReasoningEffort);
  }
  return out;
}

function isRetiring(upgrade: unknown): boolean {
  return (
    !!upgrade &&
    typeof upgrade === 'object' &&
    typeof (upgrade as { model?: unknown }).model === 'string'
  );
}

function asStringArray(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.filter((x): x is string => typeof x === 'string');
  return out.length > 0 ? out : undefined;
}

/** Map one `/v1/models` entry to a `ModelsDevModel`. Returns undefined when the
 *  entry has no usable id. */
export function mapCompatibleModel(entry: CompatibleModelEntry): ModelsDevModel | undefined {
  const rawId = entry.slug ?? entry.id;
  const id = typeof rawId === 'string' ? rawId : undefined;
  if (!id) return undefined;

  // OpenCode Go calls language models `chat` and lists them alongside decision and embedding models.
  const modelClass = entry.type ?? entry.modelType;
  if (typeof modelClass === 'string' && modelClass !== 'language' && modelClass !== 'chat') {
    return undefined;
  }

  const caps = entry.capabilities ?? {};
  const inputModalities =
    asStringArray(entry.input_modalities) ??
    asStringArray(entry.modalities?.input) ??
    asStringArray(entry.architecture?.input_modalities);
  const outputModalities =
    asStringArray(entry.output_modalities) ??
    asStringArray(entry.modalities?.output) ??
    asStringArray(entry.architecture?.output_modalities);
  if (outputModalities && !outputModalities.includes('text')) return undefined;

  const params = asStringArray(entry.supported_parameters);
  const vision = foldSignals(
    asTriBool(caps.vision),
    inputModalities ? inputModalities.includes('image') : undefined,
  );
  const context =
    asPosInt(entry.max_context_window) ??
    asPosInt(entry.context_length) ??
    asPosInt(entry.context_window) ??
    asPosInt(entry.max_input_tokens) ??
    asPosInt(entry.top_provider?.context_length);
  const output =
    asPosInt(entry.max_output_tokens) ??
    asPosInt(entry.max_tokens) ??
    asPosInt(entry.top_provider?.max_completion_tokens);

  const toolCall = foldSignals(
    asTriBool(caps.tool_calling),
    asTriBool(caps.tools),
    params ? params.includes('tools') || params.includes('tool_choice') : undefined,
  );
  // omniroute splits these: `reasoning` (effort) and `thinking` (extended).
  // Either implies the model can reason for capability purposes.
  const accountEfforts = readSupportedReasoningEfforts(entry.supported_reasoning_levels);
  const reasoning = foldSignals(
    asTriBool(caps.reasoning),
    asTriBool(caps.thinking),
    params ? params.includes('reasoning') || params.includes('include_reasoning') : undefined,
    accountEfforts ? accountEfforts.length > 0 : undefined,
  );
  const temperature = foldSignals(
    asTriBool(caps.temperature),
    params ? params.includes('temperature') : undefined,
  );

  const model: ModelsDevModel = {
    id,
    name:
      typeof entry.display_name === 'string'
        ? entry.display_name
        : typeof entry.name === 'string' && entry.name
          ? entry.name
          : id,
    // Only assert what the source actually stated — see `asTriBool`.
    ...(toolCall !== undefined ? { tool_call: toolCall } : {}),
    ...(reasoning !== undefined ? { reasoning } : {}),
    ...(temperature !== undefined ? { temperature } : {}),
    ...(typeof entry.description === 'string' && entry.description
      ? { description: entry.description }
      : {}),
    // Efforts the account accepts, in the registry's native shape; the registry
    // keeps the ones it knows and drops the rest (e.g. `ultra`, which delegates).
    ...(accountEfforts && accountEfforts.length > 0
      ? { reasoning_options: [{ type: 'effort' as const, values: accountEfforts }] }
      : {}),
    // The backend names a replacement for a retiring model; that is a lifecycle
    // statement, the same one models.dev makes with `status: deprecated`.
    ...(isRetiring(entry.upgrade) ? { status: 'deprecated' } : {}),
  };
  if (inputModalities || outputModalities || vision !== undefined) {
    const input = inputModalities ?? (vision ? ['text', 'image'] : ['text']);
    model.modalities = {
      input: vision && !input.includes('image') ? [...input, 'image'] : input,
      output: outputModalities ?? ['text'],
    };
  }
  if (context !== undefined || output !== undefined) {
    model.limit = {
      ...(context !== undefined ? { context } : {}),
      ...(output !== undefined ? { output } : {}),
    };
  }
  const cost = mapPricing(entry.pricing) ?? mapXaiPricing(entry);
  if (cost) model.cost = cost;
  if (typeof entry.created === 'number' && entry.created > 0) {
    // ISO date helps the picker's newest-first sort. `created` is Unix seconds;
    // a value that does not land on a four-digit year is not, and is dropped —
    // an Invalid Date's toISOString() throws and failed the whole catalog.
    const date = new Date(entry.created * 1000);
    if (date.getUTCFullYear() <= 9999) model.last_updated = date.toISOString().slice(0, 10);
  }
  return model;
}
