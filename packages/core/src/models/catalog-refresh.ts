import type { Logger } from '@wrongstack/contracts/types/logger';
import type { ModelsRegistry, ResolvedModel } from '@wrongstack/contracts/types/models-registry';
import { toErrorMessage } from '../utils/error.js';

/**
 * A catalog fetched this recently is treated as current: a model switch or a
 * model-picker open skips the network instead of re-downloading models.dev.
 */
export const RECENT_CATALOG_REFRESH_SECONDS = 10 * 60;

/** How often a long-lived process re-checks the catalog in the background. */
export const BACKGROUND_CATALOG_REFRESH_INTERVAL_MS = 30 * 60 * 1000;

export type CatalogRefreshOutcome = 'refreshed' | 'recent';

/** How a cache-first read obtained the catalog (or that it could not). */
export type CatalogEnsureOutcome = 'cache' | 'fetched' | 'unavailable';

/**
 * Make the catalog readable WITHOUT paying for a models.dev download when a
 * usable copy already exists.
 *
 * Extra/custom model workflows (`models add`, `models caps`, the provider
 * editor's model form) only need reference values — a context window, a price.
 * A short-lived CLI process used to force a fresh 3.45 MB fetch on first read
 * (the boot registry runs with `ttlSeconds: 0`), so adding one model cost a
 * network round-trip, and an offline machine paid the full timeout. This
 * serves the on-disk cache first — the same catalog a REPL boot uses, within
 * the registry's stale-age limit — and touches the network only when there is
 * no usable copy.
 *
 * Never throws: a workflow that cannot read the catalog degrades to its own
 * "not in catalog" path instead of failing. Callers that need current data use
 * `registry.refresh()` (or `wstack models refresh`) explicitly.
 */
export async function ensureCatalogLoaded(registry: ModelsRegistry): Promise<CatalogEnsureOutcome> {
  // Already live in this process (the REPL, a server, or an earlier read in a
  // multi-step workflow): reuse it rather than re-reading the cache file.
  if ((registry.catalogGeneration?.() ?? 0) > 0) return 'cache';
  if (typeof registry.loadCached === 'function') {
    try {
      if (await registry.loadCached()) return 'cache';
    } catch {
      // A poisoned or unreadable cache file must not block the network path.
    }
  }
  try {
    await registry.load();
    return 'fetched';
  } catch {
    return 'unavailable';
  }
}

/**
 * Cache-first single-model lookup for the extra/custom model forms.
 *
 * Resolves `undefined` when the catalog cannot be read at all, so a form that
 * shows "catalog reference: ?" keeps working offline instead of throwing out
 * of the workflow.
 */
export async function lookupCatalogModel(
  registry: ModelsRegistry,
  providerId: string,
  modelId: string,
): Promise<ResolvedModel | undefined> {
  const outcome = await ensureCatalogLoaded(registry);
  // `unavailable` with a real `load` means the catalog could not be read at
  // all. A registry without one (a stub or a host-provided minimal registry)
  // answers model reads directly, so ask it rather than assuming failure.
  if (outcome === 'unavailable' && typeof registry.load === 'function') return undefined;
  try {
    return await registry.getModel(providerId, modelId);
  } catch {
    return undefined;
  }
}

/**
 * Refresh the catalog unless the last successful fetch is younger than
 * `maxAgeSeconds`. Throws when the network refresh itself fails, so callers
 * keep their own "using cached catalog" diagnostics.
 */
export async function refreshCatalogIfStale(
  registry: ModelsRegistry,
  opts: { maxAgeSeconds?: number | undefined } = {},
): Promise<CatalogRefreshOutcome> {
  const maxAgeSeconds = opts.maxAgeSeconds ?? RECENT_CATALOG_REFRESH_SECONDS;
  if (maxAgeSeconds > 0 && typeof registry.ageSeconds === 'function') {
    const age = await registry.ageSeconds();
    if (Number.isFinite(age) && age >= 0 && age < maxAgeSeconds) return 'recent';
  }
  await registry.refresh();
  return 'refreshed';
}

export interface CatalogStartupOptions {
  registry: ModelsRegistry;
  logger?: Pick<Logger, 'info' | 'warn' | 'debug'> | undefined;
  /**
   * Short-lived processes (single-shot prompts) cannot outlive a background
   * fetch, so a stale cache is refreshed in the foreground there.
   */
  shortLived?: boolean | undefined;
  /** Re-check interval for long-lived processes; `0` disables the timer. */
  intervalMs?: number | undefined;
}

export interface CatalogStartupResult {
  /** How the catalog became available before boot continued. */
  mode: 'cache+background' | 'foreground';
  /** Settles when the startup refresh (foreground or background) finishes. */
  settled: Promise<void>;
  /** Stop the periodic refresh timer (no-op when none was started). */
  stop: () => void;
}

/**
 * Boot-time catalog policy shared by every surface:
 *
 *  - usable cache on disk → serve it immediately and refresh in the
 *    background (derived caches follow via `onCatalogChanged` /
 *    `catalogGeneration`), then keep re-checking on an unref'd timer;
 *  - no usable cache, a short-lived process, or a registry without
 *    `loadCached` → the old blocking refresh, falling back to whatever
 *    `load()` can serve when the network is down.
 *
 * Never throws: a failed refresh is logged and the cached catalog stays.
 */
export async function startCatalog(opts: CatalogStartupOptions): Promise<CatalogStartupResult> {
  const { registry, logger } = opts;
  const refreshLogged = async (reason: string, maxAgeSeconds?: number): Promise<void> => {
    try {
      const outcome = await refreshCatalogIfStale(registry, { maxAgeSeconds });
      if (outcome === 'refreshed') logger?.info(`models.dev catalog refreshed (${reason})`);
    } catch (err) {
      logger?.warn(`models.dev refresh failed (${toErrorMessage(err)}); using cached catalog`);
    }
  };

  const hasCache =
    typeof registry.loadCached === 'function'
      ? await registry.loadCached().catch(() => false)
      : undefined;

  if (!hasCache || opts.shortLived) {
    // A recent fetch timestamp cannot make a rejected cache usable.
    await refreshLogged('startup', hasCache === false ? 0 : undefined);
    return { mode: 'foreground', settled: Promise.resolve(), stop: () => {} };
  }

  const settled = refreshLogged('background');
  const rawInterval = opts.intervalMs ?? BACKGROUND_CATALOG_REFRESH_INTERVAL_MS;
  const intervalMs = Number.isFinite(rawInterval)
    ? rawInterval > 0
      ? Math.max(1, Math.min(Math.floor(rawInterval), 2_147_483_647))
      : 0
    : BACKGROUND_CATALOG_REFRESH_INTERVAL_MS;
  let timer: ReturnType<typeof setInterval> | undefined;
  if (intervalMs > 0) {
    timer = setInterval(() => {
      void refreshLogged('periodic');
    }, intervalMs);
    timer.unref?.();
  }
  return {
    mode: 'cache+background',
    settled,
    stop: () => {
      if (timer) clearInterval(timer);
      timer = undefined;
    },
  };
}
