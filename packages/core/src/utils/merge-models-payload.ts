import type {
  ModelCatalogSource,
  ModelProvenance,
  ModelsDevModel,
  ModelsDevPayload,
  ModelsDevProvider,
} from '@wrongstack/contracts/types/models-registry';

// Magic keys in the overlay payload that signal deletions rather than additions.
export const REMOVE_PROVIDERS_KEY = '_removeProviders';
export const REMOVE_MODELS_KEY = '_removeModels';

/**
 * The overlay directive keys as a set, for every consumer that has to tell an
 * instruction apart from a provider entry — the payload shape gate
 * (`looksLikeModelsPayload`) and the provenance pass (`annotatePayload`) both
 * need it and must agree with the merge below. Keep this in sync with the two
 * constants above; they are the same keys.
 */
export const OVERLAY_DIRECTIVE_KEYS: ReadonlySet<string> = new Set([
  REMOVE_PROVIDERS_KEY,
  REMOVE_MODELS_KEY,
]);

/**
 * Keys that must never be copied with `map[key] = …`: a JSON-parsed catalog
 * keeps `"__proto__"` as an own key, and assigning it re-parents the map.
 */
function isReservedKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

/**
 * Deep-merge a curated `overlay` payload on top of a `base` payload (both in
 * the models.dev `api.json` shape). The overlay always wins: it can add
 * providers/models the base lacks and override fields the base gets wrong.
 *
 * NEW: The overlay also supports two magic keys for removal:
 *
 *   `_removeProviders` (string[])  — provider ids to DELETE from the result.
 *   `_removeModels` (Record<string, string[]>) — per-provider model ids to
 *     delete from that provider's model list.
 *
 * Removals are applied AFTER the merge pass so the overlay can add and then
 * selectively strip away unwanted entries from the base catalog.
 *
 * Precedence rules:
 *  - Provider present in both → scalar fields (`name`, `npm`, `api`, `env`,
 *    `doc`, `client_version`) come from the overlay when set; `models` maps merge by model id.
 *  - Provider only in the overlay → added wholesale.
 *  - Model present in both → overlay model fields override base model fields
 *    (`{ ...base, ...overlay }`), with the nested `limit` / `cost` /
 *    `modalities` objects merged one level deeper so an overlay can fix just
 *    `limit.context` without restating the rest of the model.
 *  - Model only in the overlay → added.
 *
 * Pure: never mutates its inputs.
 */
export function mergeModelsPayload(
  base: ModelsDevPayload,
  overlay: ModelsDevPayload,
): ModelsDevPayload {
  const safeBase = base && typeof base === 'object' ? base : {};
  const safeOverlay = overlay && typeof overlay === 'object' ? overlay : {};

  // Step 1: extract removal directives before the merge loop
  const removeProviders: string[] = Array.isArray(safeOverlay[REMOVE_PROVIDERS_KEY])
    ? (safeOverlay[REMOVE_PROVIDERS_KEY] as string[])
    : [];
  const removeModels: Record<string, string[]> =
    safeOverlay[REMOVE_MODELS_KEY] && typeof safeOverlay[REMOVE_MODELS_KEY] === 'object'
      ? (safeOverlay[REMOVE_MODELS_KEY] as unknown as Record<string, string[]>)
      : {};

  // Step 2: conventional deep-merge (add/override only)
  const out: ModelsDevPayload = {};
  for (const [id, provider] of Object.entries(safeBase)) {
    if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
    if (provider && typeof provider === 'object') {
      out[id] = cloneProvider(provider);
    }
  }
  for (const [id, ovProvider] of Object.entries(safeOverlay)) {
    // Skip magic keys
    if (id === REMOVE_PROVIDERS_KEY || id === REMOVE_MODELS_KEY) continue;
    if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
    if (!ovProvider || typeof ovProvider !== 'object') continue;
    const existing = Object.hasOwn(out, id) ? out[id] : undefined;
    out[id] = existing ? mergeProvider(existing, ovProvider) : cloneProvider(ovProvider);
  }

  // Step 3: apply removals
  for (const providerId of removeProviders) {
    if (typeof providerId === 'string') {
      delete out[providerId];
    }
  }
  for (const [providerId, modelIds] of Object.entries(removeModels)) {
    const provider = out[providerId];
    if (!provider?.models || !Array.isArray(modelIds)) continue;
    for (const modelId of modelIds) {
      if (typeof modelId === 'string') {
        delete provider.models[modelId];
      }
    }
  }

  return out;
}

function mergeProvider(base: ModelsDevProvider, overlay: ModelsDevProvider): ModelsDevProvider {
  const models: Record<string, ModelsDevModel> = {};
  for (const [mid, m] of Object.entries(base.models ?? {})) {
    if (isReservedKey(mid)) continue;
    models[mid] = cloneModel(m);
  }
  for (const [mid, ovModel] of Object.entries(overlay.models ?? {})) {
    if (isReservedKey(mid)) continue;
    const existing = Object.hasOwn(models, mid) ? models[mid] : undefined;
    models[mid] = existing ? mergeModel(existing, ovModel) : cloneModel(ovModel);
  }
  return {
    ...base,
    // Overlay scalar fields win when explicitly provided; otherwise keep base.
    ...stripUndefined({
      id: overlay.id,
      name: overlay.name,
      npm: overlay.npm,
      api: overlay.api,
      env: overlay.env,
      doc: overlay.doc,
      client_version: overlay.client_version,
    }),
    models,
  };
}

function mergeModel(base: ModelsDevModel, overlay: ModelsDevModel): ModelsDevModel {
  const merged: ModelsDevModel = { ...base, ...overlay };
  const provenance = mergeProvenance(base.provenance, overlay.provenance);
  if (provenance) merged.provenance = provenance;
  // One level deeper for the structured fields so a partial overlay (e.g. only
  // `limit.context`) doesn't blow away the base's other sub-fields.
  if (base.limit || overlay.limit) {
    merged.limit = { ...base.limit, ...overlay.limit };
  }
  if (base.cost || overlay.cost) {
    merged.cost = { ...base.cost, ...overlay.cost };
  }
  if (base.modalities || overlay.modalities) {
    merged.modalities = { ...base.modalities, ...overlay.modalities };
  }
  return merged;
}

function mergeProvenance(
  base: ModelProvenance | undefined,
  overlay: ModelProvenance | undefined,
): ModelProvenance | undefined {
  if (!base) return overlay ? cloneProvenance(overlay) : undefined;
  if (!overlay) return cloneProvenance(base);
  const sources: ModelCatalogSource[] = [];
  for (const source of [...base.sources, ...overlay.sources]) {
    if (!sources.includes(source)) sources.push(source);
  }
  return {
    primary: overlay.primary,
    sources,
    ...(overlay.observedAt ? { observedAt: overlay.observedAt } : {}),
    ...(overlay.authoritative !== undefined
      ? { authoritative: overlay.authoritative }
      : base.authoritative !== undefined
        ? { authoritative: base.authoritative }
        : {}),
  };
}

function cloneProvenance(value: ModelProvenance): ModelProvenance {
  return { ...value, sources: [...value.sources] };
}

function cloneProvider(p: ModelsDevProvider): ModelsDevProvider {
  const models: Record<string, ModelsDevModel> = {};
  for (const [mid, m] of Object.entries(p.models ?? {})) {
    if (isReservedKey(mid)) continue;
    models[mid] = cloneModel(m);
  }
  return { ...p, models };
}

function cloneModel(model: ModelsDevModel): ModelsDevModel {
  return {
    ...model,
    ...(model.provenance ? { provenance: cloneProvenance(model.provenance) } : {}),
  };
}

/** Drop keys whose value is `undefined` so they don't clobber base fields. */
function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k as keyof T] = v as T[keyof T];
  }
  return out;
}
