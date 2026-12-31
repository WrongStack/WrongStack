import { readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import * as path from 'node:path';
import type { ModelsDevModel } from '@wrongstack/contracts/types';
import { mapCompatibleModel } from './auto-discover-model-map.js';

/**
 * Unloaded local GGUF model discovery for `llama.cpp` routers and `/model`
 * pickers. Scans configured `--models-dir` directories, `LLAMA_CACHE`, and
 * the Hugging Face Hub cache (`HF_HUB_CACHE` / `HF_HOME/hub` /
 * `~/.cache/huggingface/hub`), coalescing split shards
 * (`*-00001-of-00004.gguf`) into a single model entry and skipping multimodal
 * projector sidecars (`mmproj*.gguf`).
 *
 * @module providers/local-gguf-discovery
 */

export type GgufModelSource = 'models-dir' | 'llama-cache' | 'huggingface-cache';

export interface DiscoveredGgufModel {
  /** Canonical model identifier (e.g. `org/repo:Q4_K_M` or relative file stem). */
  id: string;
  /** Human-readable display label for model pickers. */
  name: string;
  /** Absolute path to the primary `.gguf` file (shard 00001 for split models). */
  filePath: string;
  /** Where this unloaded model was discovered. */
  source: GgufModelSource;
  /** Quantization tag parsed from the filename when present (e.g. `Q4_K_M`, `IQ4_XS`, `F16`). */
  quantization?: string | undefined;
  /** Combined size in bytes across all shards of this model. */
  sizeBytes: number;
  /** Number of shard files (1 for single-file GGUF, >1 for split GGUF). */
  shards: number;
  /** Hugging Face `org/repo` identifier when discovered from the HF cache. */
  hfRepo?: string | undefined;
}

export interface DiscoverLocalGgufOptions {
  /** Explicit `--models-dir` paths (in addition to `LLAMA_MODELS_DIR`). */
  modelsDirs?: readonly string[] | undefined;
  /** Override Hugging Face Hub cache directory (defaults to env/standard cache). */
  hfHubCacheDir?: string | undefined;
  /** Override llama.cpp cache directory (defaults to `LLAMA_CACHE` / `~/.cache/llama.cpp`). */
  llamaCacheDir?: string | undefined;
  /** Environment variable lookup (defaults to `process.env`). */
  env?: NodeJS.ProcessEnv | undefined;
  /** Home directory override for tests (defaults to `os.homedir()`). */
  homeDir?: string | undefined;
  /** Maximum recursion depth inside a models directory (default: `4`). */
  maxDepth?: number | undefined;
  /** Hard cap on discovered GGUF files to keep scans fast (default: `500`). */
  maxFiles?: number | undefined;
}

const GGUF_EXT_RE = /\.gguf$/i;
const MMPROJ_RE = /(?:^|[-_.])mmproj(?:[-_.]|$)/i;
const SHARD_SUFFIX_RE = /-(\d{5})-of-(\d{5})\.gguf$/i;
const QUANT_RE =
  /(?:^|[-_.])((?:I?Q[1-8](?:_[0-9A-Z]+)*)|(?:B?F16)|(?:F32)|(?:MXFP4(?:_MOE)?))(?:[-_.]|$)/i;
const HF_MODEL_DIR_RE = /^models--([^/\\]+)--([^/\\]+)$/;

interface RawGgufEntry {
  filePath: string;
  /** The scanned directory; a Hugging Face repo has one per downloaded revision. */
  rootDir: string;
  stem: string;
  baseStem: string;
  shardIndex: number;
  shardTotal: number;
  sizeBytes: number;
  source: GgufModelSource;
  hfRepo?: string | undefined;
}

function parseQuantization(filename: string): string | undefined {
  const withoutExt = filename.replace(SHARD_SUFFIX_RE, '').replace(GGUF_EXT_RE, '');
  const match = QUANT_RE.exec(withoutExt);
  return match?.[1]?.toUpperCase();
}

function parseShardInfo(filename: string): {
  baseStem: string;
  shardIndex: number;
  shardTotal: number;
} {
  const match = SHARD_SUFFIX_RE.exec(filename);
  if (!match) {
    return {
      baseStem: filename.replace(GGUF_EXT_RE, ''),
      shardIndex: 1,
      shardTotal: 1,
    };
  }
  const shardIndex = Math.max(1, Number.parseInt(match[1] ?? '1', 10) || 1);
  const shardTotal = Math.max(shardIndex, Number.parseInt(match[2] ?? '1', 10) || 1);
  return {
    baseStem: filename.slice(0, match.index),
    shardIndex,
    shardTotal,
  };
}

function resolveHfHubCacheDir(
  opts: DiscoverLocalGgufOptions,
  env: NodeJS.ProcessEnv,
  home: string,
): string {
  if (opts.hfHubCacheDir) return opts.hfHubCacheDir;
  if (env['HF_HUB_CACHE']?.trim()) return env['HF_HUB_CACHE'].trim();
  if (env['HF_HOME']?.trim()) return path.join(env['HF_HOME'].trim(), 'hub');
  if (env['XDG_CACHE_HOME']?.trim()) {
    return path.join(env['XDG_CACHE_HOME'].trim(), 'huggingface', 'hub');
  }
  return path.join(home, '.cache', 'huggingface', 'hub');
}

function resolveLlamaCacheDir(
  opts: DiscoverLocalGgufOptions,
  env: NodeJS.ProcessEnv,
  home: string,
): string {
  if (opts.llamaCacheDir) return opts.llamaCacheDir;
  if (env['LLAMA_CACHE']?.trim()) return env['LLAMA_CACHE'].trim();
  if (env['XDG_CACHE_HOME']?.trim()) {
    return path.join(env['XDG_CACHE_HOME'].trim(), 'llama.cpp');
  }
  return path.join(home, '.cache', 'llama.cpp');
}

async function walkGgufDir(
  rootDir: string,
  source: GgufModelSource,
  maxDepth: number,
  budget: { remaining: number },
  out: RawGgufEntry[],
  hfRepo?: string,
): Promise<void> {
  async function visit(dir: string, depth: number): Promise<void> {
    if (depth > maxDepth || budget.remaining <= 0) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (budget.remaining <= 0) return;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.')) continue;
        await visit(fullPath, depth + 1);
        continue;
      }
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;
      if (!GGUF_EXT_RE.test(entry.name) || MMPROJ_RE.test(entry.name)) continue;

      let sizeBytes = 0;
      try {
        const st = await stat(fullPath);
        if (!st.isFile()) continue;
        sizeBytes = st.size;
      } catch {
        continue;
      }

      budget.remaining -= 1;
      const { baseStem, shardIndex, shardTotal } = parseShardInfo(entry.name);
      const relDir = path.relative(rootDir, dir);
      const stem =
        relDir && relDir !== '.' ? `${relDir.replace(/\\/g, '/')}/${baseStem}` : baseStem;
      out.push({
        filePath: fullPath,
        rootDir,
        stem,
        baseStem,
        shardIndex,
        shardTotal,
        sizeBytes,
        source,
        ...(hfRepo ? { hfRepo } : {}),
      });
    }
  }

  await visit(rootDir, 0);
}

async function scanHuggingFaceHubCache(
  hubDir: string,
  budget: { remaining: number },
  out: RawGgufEntry[],
): Promise<void> {
  let repoDirs;
  try {
    repoDirs = await readdir(hubDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const repoEntry of repoDirs) {
    if (budget.remaining <= 0) return;
    if (!repoEntry.isDirectory()) continue;
    const match = HF_MODEL_DIR_RE.exec(repoEntry.name);
    if (!match) continue;
    const hfRepo = `${match[1]}/${match[2]}`;
    const snapshotsDir = path.join(hubDir, repoEntry.name, 'snapshots');
    let snapshots;
    try {
      snapshots = await readdir(snapshotsDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const snap of snapshots) {
      if (budget.remaining <= 0) return;
      if (!snap.isDirectory()) continue;
      await walkGgufDir(
        path.join(snapshotsDir, snap.name),
        'huggingface-cache',
        2,
        budget,
        out,
        hfRepo,
      );
    }
  }
}

/**
 * Discover unloaded `.gguf` models across `--models-dir`, `LLAMA_CACHE`, and
 * the Hugging Face Hub cache so `/model` pickers and `llama.cpp` routers can
 * list autoloadable models on disk.
 */
export async function discoverLocalGgufModels(
  opts: DiscoverLocalGgufOptions = {},
): Promise<DiscoveredGgufModel[]> {
  const env = opts.env ?? process.env;
  const home = opts.homeDir ?? homedir();
  const maxDepth =
    typeof opts.maxDepth === 'number' && Number.isFinite(opts.maxDepth) && opts.maxDepth >= 0
      ? Math.floor(opts.maxDepth)
      : 4;
  const budget = {
    remaining:
      typeof opts.maxFiles === 'number' && Number.isFinite(opts.maxFiles) && opts.maxFiles >= 0
        ? Math.floor(opts.maxFiles)
        : 500,
  };

  const rawEntries: RawGgufEntry[] = [];

  const envModelsDirs = (env['LLAMA_MODELS_DIR'] ?? '')
    .split(path.delimiter)
    .map((s) => s.trim())
    .filter(Boolean);
  const modelsDirs = [...new Set([...(opts.modelsDirs ?? []), ...envModelsDirs])];

  for (const dir of modelsDirs) {
    await walkGgufDir(dir, 'models-dir', maxDepth, budget, rawEntries);
  }

  const llamaCacheDir = resolveLlamaCacheDir(opts, env, home);
  await walkGgufDir(llamaCacheDir, 'llama-cache', 2, budget, rawEntries);

  const hfHubDir = resolveHfHubCacheDir(opts, env, home);
  await scanHuggingFaceHubCache(hfHubDir, budget, rawEntries);

  // Coalesce split GGUF shards into one model entry per logical model key. Shards
  // sit in one scanned directory; the same name in another one is a copy.
  const grouped = new Map<
    string,
    {
      primary: RawGgufEntry;
      sizeBytes: number;
      shards: number;
    }
  >();

  for (const entry of rawEntries) {
    const groupKey = `${entry.source}\0${entry.rootDir}\0${entry.stem.toLowerCase()}`;
    const existing = grouped.get(groupKey);
    if (!existing) {
      grouped.set(groupKey, {
        primary: entry,
        sizeBytes: entry.sizeBytes,
        shards: 1,
      });
    } else {
      existing.sizeBytes += entry.sizeBytes;
      existing.shards += 1;
      if (entry.shardIndex < existing.primary.shardIndex) {
        existing.primary = entry;
      }
    }
  }

  // Deduplicate by canonical id (models-dir > llama-cache > huggingface-cache).
  const byId = new Map<string, DiscoveredGgufModel>();
  for (const { primary, sizeBytes, shards } of grouped.values()) {
    const quant = parseQuantization(path.basename(primary.filePath));
    const id = primary.hfRepo
      ? quant
        ? `${primary.hfRepo}:${quant}`
        : `${primary.hfRepo}:${primary.baseStem}`
      : primary.stem;
    if (byId.has(id)) continue;
    byId.set(id, {
      id,
      name: primary.hfRepo ? `${primary.hfRepo}${quant ? ` (${quant})` : ''}` : primary.baseStem,
      filePath: primary.filePath,
      source: primary.source,
      ...(quant ? { quantization: quant } : {}),
      sizeBytes,
      shards,
      ...(primary.hfRepo ? { hfRepo: primary.hfRepo } : {}),
    });
  }

  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Merge unloaded local GGUF models into a provider's discovered model map
 * without overwriting any already-loaded model returned by the live server.
 * Returns the number of newly added entries.
 */
export function mergeDiscoveredGgufModels(
  models: Record<string, ModelsDevModel>,
  discovered: readonly DiscoveredGgufModel[],
): number {
  let added = 0;
  for (const gguf of discovered) {
    if (models[gguf.id]) continue;
    const mapped = mapCompatibleModel({
      id: gguf.id,
      name: `${gguf.name} [unloaded · ${gguf.source}]`,
    });
    if (mapped) {
      models[mapped.id] = mapped;
      added += 1;
    }
  }
  return added;
}
