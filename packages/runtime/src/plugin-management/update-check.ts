import * as fs from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Config } from '@wrongstack/contracts/types';
import { readInstalledPackageVersion } from './changelog.js';
import { globalPluginsRoot } from './config.js';

const DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 2500;

export interface PluginUpdateAvailable {
  name: string;
  current: string;
  latest: string;
}

export interface PluginUpdateCheckOptions {
  config: Config;
  globalRoot?: string | undefined;
  cachePath?: string | undefined;
  ttlMs?: number | undefined;
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
  fetchImpl?: typeof fetch | undefined;
  now?: (() => number) | undefined;
}

interface PluginUpdateCacheFile {
  timestamp: number;
  latestByPackage: Record<string, string>;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

function parseSemver(version: string): ParsedSemver | null {
  const match = version
    .trim()
    .match(
      /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/,
    );
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4]?.split('.') ?? [],
  };
}

function comparePrerelease(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) {
    if (a.length === b.length) return 0;
    return a.length === 0 ? 1 : -1;
  }
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const ai = a[i];
    const bi = b[i];
    if (ai === undefined || bi === undefined) return ai === undefined ? -1 : 1;
    if (ai === bi) continue;
    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) return Number(ai) > Number(bi) ? 1 : -1;
    if (aNum !== bNum) return aNum ? -1 : 1;
    return ai > bi ? 1 : -1;
  }
  return 0;
}

function isNewerSemver(candidate: string, current: string): boolean {
  const av = parseSemver(candidate);
  const bv = parseSemver(current);
  if (!av || !bv) return false;
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (av[key] > bv[key]) return true;
    if (av[key] < bv[key]) return false;
  }
  return comparePrerelease(av.prerelease, bv.prerelease) > 0;
}

function isManagedInstallPath(installRoot: string, candidatePath: string): boolean {
  const rel = relative(resolve(installRoot), resolve(candidatePath));
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

async function readCache(cacheFile: string): Promise<PluginUpdateCacheFile | undefined> {
  try {
    const raw = await fs.readFile(cacheFile, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as PluginUpdateCacheFile).timestamp === 'number' &&
      typeof (parsed as PluginUpdateCacheFile).latestByPackage === 'object' &&
      (parsed as PluginUpdateCacheFile).latestByPackage !== null
    ) {
      return parsed as PluginUpdateCacheFile;
    }
  } catch {
    // Missing or corrupt cache is ignored.
  }
  return undefined;
}

async function writeCache(cacheFile: string, data: PluginUpdateCacheFile): Promise<void> {
  try {
    await fs.writeFile(cacheFile, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  } catch {
    // Best-effort cache write.
  }
}

async function fetchLatestVersion(
  pkgName: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<string | undefined> {
  const url = `https://registry.npmjs.org/${encodeURIComponent(pkgName)}/latest`;
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!res.ok) return undefined;
    const json = (await res.json()) as { version?: unknown };
    return typeof json.version === 'string' && json.version.trim().length > 0
      ? json.version.trim()
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Check npm registry for newer versions of package-manager-installed plugins
 * under `~/.wrongstack/plugins/node_modules`.
 *
 * Uses a 24-hour disk cache and fails silently when offline or timed out so
 * startup latency is never blocked.
 */
export async function checkPluginUpdates(
  opts: PluginUpdateCheckOptions,
): Promise<PluginUpdateAvailable[]> {
  if (opts.signal?.aborted) return [];
  const pluginsRoot = globalPluginsRoot({
    config: opts.config,
    configPath: '',
    ...(opts.globalRoot ? { globalRoot: opts.globalRoot } : {}),
  });
  const nodeModulesDir = join(pluginsRoot, 'node_modules');
  const configured = opts.config.plugins ?? [];

  const managed: Array<{ name: string; path: string }> = [];
  for (const entry of configured) {
    if (typeof entry === 'string' || !entry.path || !entry.name) continue;
    if (!isManagedInstallPath(nodeModulesDir, entry.path)) continue;
    managed.push({ name: entry.name, path: entry.path });
  }
  if (managed.length === 0) return [];

  const installed: Array<{ name: string; current: string }> = [];
  for (const item of managed) {
    const version = await readInstalledPackageVersion(item.path);
    if (version) installed.push({ name: item.name, current: version });
  }
  if (installed.length === 0) return [];

  const now = (opts.now ?? Date.now)();
  const ttlMs = opts.ttlMs ?? DEFAULT_CACHE_TTL_MS;
  const cacheFile = opts.cachePath ?? join(pluginsRoot, '.update-check-cache.json');
  const cached = await readCache(cacheFile);
  const cacheFresh = cached !== undefined && now - cached.timestamp < ttlMs;

  const latestByPackage: Record<string, string> = cacheFresh ? { ...cached.latestByPackage } : {};
  const missing = installed.filter(
    (item) => !Object.hasOwn(latestByPackage, item.name) || !latestByPackage[item.name],
  );

  if (missing.length > 0) {
    if (opts.signal?.aborted) return [];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const onOuterAbort = () => controller.abort();
    opts.signal?.addEventListener('abort', onOuterAbort, { once: true });
    const fetchImpl = opts.fetchImpl ?? fetch;
    try {
      const results = await Promise.all(
        missing.map(async (item) => ({
          name: item.name,
          latest: await fetchLatestVersion(item.name, fetchImpl, controller.signal),
        })),
      );
      let fetchedAny = false;
      for (const r of results) {
        if (r.latest) {
          Object.defineProperty(latestByPackage, r.name, {
            value: r.latest,
            enumerable: true,
            writable: true,
            configurable: true,
          });
          fetchedAny = true;
        }
      }
      if (fetchedAny) {
        await writeCache(cacheFile, { timestamp: now, latestByPackage });
      }
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onOuterAbort);
    }
  }

  const updates: PluginUpdateAvailable[] = [];
  for (const item of installed) {
    const latest = Object.hasOwn(latestByPackage, item.name)
      ? latestByPackage[item.name]
      : undefined;
    if (latest && isNewerSemver(latest, item.current)) {
      updates.push({ name: item.name, current: item.current, latest });
    }
  }
  return updates;
}

/** Format a concise one-line notice for stderr/banner display, or `undefined` if empty. */
export function formatPluginUpdateNotice(
  updates: readonly PluginUpdateAvailable[],
): string | undefined {
  if (updates.length === 0) return undefined;
  const shown = updates.slice(0, 3).map((u) => `${u.name} (${u.current} → ${u.latest})`);
  const extra = updates.length > 3 ? ` +${updates.length - 3} more` : '';
  return `↑ Plugin updates available: ${shown.join(', ')}${extra}. Run \`wstack plugin update\` to upgrade.`;
}
