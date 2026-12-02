// Kiro model catalog: bootstrap ids plus the authenticated management catalog.

import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { getKiroEndpoints } from './endpoints.js';
import { getKiroEffortConfig } from './effort.js';
import { fetchKiroModelCatalog, type KiroCatalogModel } from './management.js';
import type { KiroModelDescriptor } from './pi-compat.js';

export const KIRO_MODEL_CACHE_VERSION = 1;
export const KIRO_MODEL_CACHE_PATH = join(homedir(), '.wrongstack', 'cache', 'kiro-models.json');

const DEFAULT_CONTEXT_WINDOW = 200_000;

export interface KiroModel extends KiroModelDescriptor {
  kiroModelId: string;
  additionalModelRequestFieldsSchema?: Record<string, unknown>;
  tokenLimits?: {
    maxInputTokens?: number;
    maxOutputTokens?: number;
    [key: string]: unknown;
  };
  recoverTextToolCalls?: boolean;
}

const bootstrap: Array<
  Pick<
    KiroModel,
    | 'id'
    | 'kiroModelId'
    | 'name'
    | 'reasoning'
    | 'input'
    | 'contextWindow'
    | 'maxTokens'
    | 'firstTokenTimeout'
  >
> = [
  { id: 'claude-opus-4-8', kiroModelId: 'claude-opus-4.8', name: 'Claude Opus 4.8', reasoning: true, input: ['text', 'image'], contextWindow: 1_000_000, maxTokens: 128_000, firstTokenTimeout: 180_000 },
  { id: 'claude-opus-4-7', kiroModelId: 'claude-opus-4.7', name: 'Claude Opus 4.7', reasoning: true, input: ['text', 'image'], contextWindow: 1_000_000, maxTokens: 128_000, firstTokenTimeout: 180_000 },
  { id: 'claude-opus-4-6', kiroModelId: 'claude-opus-4.6', name: 'Claude Opus 4.6', reasoning: true, input: ['text', 'image'], contextWindow: 1_000_000, maxTokens: 32_768 },
  { id: 'claude-sonnet-5', kiroModelId: 'claude-sonnet-5', name: 'Claude Sonnet 5', reasoning: true, input: ['text', 'image'], contextWindow: 1_000_000, maxTokens: 65_536 },
  { id: 'claude-sonnet-4-6', kiroModelId: 'claude-sonnet-4.6', name: 'Claude Sonnet 4.6', reasoning: true, input: ['text', 'image'], contextWindow: 1_000_000, maxTokens: 65_536 },
  { id: 'claude-sonnet-4-5', kiroModelId: 'claude-sonnet-4.5', name: 'Claude Sonnet 4.5', reasoning: true, input: ['text', 'image'], contextWindow: 200_000, maxTokens: 65_536 },
  { id: 'claude-sonnet-4', kiroModelId: 'claude-sonnet-4', name: 'Claude Sonnet 4', reasoning: true, input: ['text', 'image'], contextWindow: 200_000, maxTokens: 65_536 },
  { id: 'claude-haiku-4-5', kiroModelId: 'claude-haiku-4.5', name: 'Claude Haiku 4.5', reasoning: false, input: ['text', 'image'], contextWindow: 200_000, maxTokens: 65_536 },
  { id: 'claude-fable-5', kiroModelId: 'claude-fable-5', name: 'Claude Fable 5', reasoning: true, input: ['text', 'image'], contextWindow: 1_000_000, maxTokens: 65_536 },
  { id: 'deepseek-3-2', kiroModelId: 'deepseek-3.2', name: 'DeepSeek 3.2', reasoning: true, input: ['text'], contextWindow: 164_000 },
  { id: 'minimax-m2-5', kiroModelId: 'minimax-m2.5', name: 'MiniMax M2.5', reasoning: false, input: ['text'], contextWindow: 196_000 },
  { id: 'minimax-m2-1', kiroModelId: 'minimax-m2.1', name: 'MiniMax M2.1', reasoning: false, input: ['text'], contextWindow: 196_000 },
  { id: 'glm-5', kiroModelId: 'glm-5', name: 'GLM 5', reasoning: true, input: ['text'], contextWindow: 200_000 },
  { id: 'qwen3-coder-next', kiroModelId: 'qwen3-coder-next', name: 'Qwen3 Coder Next', reasoning: true, input: ['text'], contextWindow: 256_000 },
  { id: 'auto', kiroModelId: 'auto', name: 'Auto', reasoning: true, input: ['text', 'image'], contextWindow: 1_000_000, maxTokens: 65_536 },
];

export const kiroModels: KiroModel[] = bootstrap.map((model) => ({
  ...model,
  api: 'kiro-api',
  provider: 'kiro',
  baseUrl: getKiroEndpoints('us-east-1').runtime,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
}));

/** Static ids for provider definitions and offline picker use. */
export const KIRO_MODEL_IDS: readonly string[] = kiroModels.map((model) => model.id);

interface CacheRegion {
  region: string;
  fetchedAt: number;
  models: KiroModel[];
}
interface KiroModelCache {
  version: typeof KIRO_MODEL_CACHE_VERSION;
  regions: Record<string, CacheRegion>;
}

function readCache(): KiroModelCache | undefined {
  try {
    if (!existsSync(KIRO_MODEL_CACHE_PATH)) return undefined;
    const parsed = JSON.parse(readFileSync(KIRO_MODEL_CACHE_PATH, 'utf8')) as KiroModelCache;
    if (parsed.version !== KIRO_MODEL_CACHE_VERSION || !parsed.regions) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

function writeCache(cache: KiroModelCache): void {
  mkdirSync(dirname(KIRO_MODEL_CACHE_PATH), { recursive: true });
  const temporary = `${KIRO_MODEL_CACHE_PATH}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(cache, null, 2), 'utf8');
    renameSync(temporary, KIRO_MODEL_CACHE_PATH);
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function getCachedModels(region: string): KiroModel[] {
  return readCache()?.regions[region]?.models ?? kiroModels;
}

export function isCacheStale(region: string, maxAgeMs = 3_600_000): boolean {
  const entry = readCache()?.regions[region];
  return !entry || Date.now() - entry.fetchedAt > maxAgeMs;
}

export function toPiModelId(kiroModelId: string): string {
  return kiroModelId.replace(/(\d)\.(\d)/g, '$1-$2');
}

function humanize(modelId: string): string {
  return modelId
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function mapCatalogModel(catalog: KiroCatalogModel, region: string): KiroModel {
  const id = toPiModelId(catalog.modelId);
  const existing = kiroModels.find((model) => model.id === id);
  const schema =
    catalog.additionalModelRequestFieldsSchema &&
    typeof catalog.additionalModelRequestFieldsSchema === 'object'
      ? (catalog.additionalModelRequestFieldsSchema as Record<string, unknown>)
      : undefined;
  const tokenLimits = catalog.tokenLimits;
  const isClaude = id.startsWith('claude-');
  const reasoning = schema !== undefined || existing?.reasoning === true;
  return {
    id,
    kiroModelId: catalog.modelId,
    name:
      typeof catalog.displayName === 'string' && catalog.displayName
        ? catalog.displayName
        : (existing?.name ?? humanize(id)),
    api: 'kiro-api',
    provider: 'kiro',
    baseUrl: getKiroEndpoints(region).runtime,
    reasoning,
    input: existing?.input ?? (isClaude ? ['text', 'image'] : ['text']),
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: tokenLimits?.maxInputTokens ?? existing?.contextWindow ?? DEFAULT_CONTEXT_WINDOW,
    maxTokens: tokenLimits?.maxOutputTokens ?? existing?.maxTokens,
    ...(existing?.firstTokenTimeout ? { firstTokenTimeout: existing.firstTokenTimeout } : {}),
    ...(schema ? { additionalModelRequestFieldsSchema: schema } : {}),
    ...(tokenLimits ? { tokenLimits } : {}),
    ...(isClaude ? { recoverTextToolCalls: false } : {}),
    ...(reasoning
      ? (() => {
          const effort = getKiroEffortConfig(schema, catalog.modelId);
          return effort ? { thinkingLevelMap: effortMap(effort.values) } : {};
        })()
      : {}),
  };
}

function effortMap(values: readonly string[]): Record<string, string> | undefined {
  const map: Record<string, string> = {};
  if (values.includes('xhigh')) map['xhigh'] = 'xhigh';
  if (values.includes('max')) map['max'] = 'max';
  return Object.keys(map).length > 0 ? map : undefined;
}

export function mapKiroCatalogModels(
  catalogModels: KiroCatalogModel[],
  region: string,
): KiroModel[] {
  if (catalogModels.length === 0) throw new Error('Kiro returned an empty model catalog');
  const seen = new Set<string>();
  return catalogModels.map((catalog) => {
    const model = mapCatalogModel(catalog, region);
    if (seen.has(model.id)) throw new Error(`Kiro catalog has duplicate model ${model.id}`);
    seen.add(model.id);
    return model;
  });
}

export async function updateKiroModelsCache(
  accessToken: string,
  region: string,
  profileArn?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<KiroModel[]> {
  const response = await fetchKiroModelCatalog({ accessToken, region }, profileArn, fetchImpl);
  const models = mapKiroCatalogModels(response.models, region);
  const cache = readCache() ?? {
    version: KIRO_MODEL_CACHE_VERSION,
    regions: {},
  };
  cache.regions[region] = { region, fetchedAt: Date.now(), models };
  writeCache(cache);
  return models;
}

/** Resolve a user-facing model id (dashes) to the Kiro service id (dots). */
export function resolveKiroModel(modelId: string, exactKiroModelId?: string): string {
  if (exactKiroModelId) return exactKiroModelId;
  for (const region of Object.values(readCache()?.regions ?? {})) {
    const cached = region.models.find((model) => model.id === modelId);
    if (cached) return cached.kiroModelId;
  }
  const bootstrapModel = kiroModels.find((model) => model.id === modelId);
  if (bootstrapModel) return bootstrapModel.kiroModelId;
  const normalized = modelId.replace(/(\d)-(\d)/g, '$1.$2');
  const known = new Set(kiroModels.map((model) => model.kiroModelId));
  if (!known.has(normalized)) throw new Error(`Unknown Kiro model ID: ${modelId}`);
  return normalized;
}

export { getKiroEffortConfig };
