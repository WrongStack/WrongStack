import * as fs from 'node:fs/promises';
import type * as http from 'node:http';
import * as path from 'node:path';
import type { Config } from '@wrongstack/contracts/types';
import { sanitizeApiError } from '@wrongstack/core/security';
import {
  checkPluginUpdates,
  formatPluginUpdateNotice,
  globalPluginsRoot,
  readPluginChangelogSummary,
} from '@wrongstack/runtime/plugin-management';

const VALID_PKG_NAME_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i;

export function isValidPluginPackageName(name: string): boolean {
  if (!name || name.includes('..') || name.includes('\\')) return false;
  return VALID_PKG_NAME_RE.test(name);
}

async function resolvePluginConfig(
  globalRoot: string | undefined,
  getConfig?: (() => Config | undefined) | undefined,
): Promise<Config> {
  const fromHost = getConfig?.();
  if (fromHost) return fromHost;
  if (!globalRoot) return {} as Config;
  try {
    const raw = await fs.readFile(path.join(globalRoot, 'config.json'), 'utf8');
    const parsed: unknown = JSON.parse(raw.replace(/^\uFEFF/, ''));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Config;
    }
  } catch {
    // Missing or unreadable config falls back to empty plugin list.
  }
  return {} as Config;
}

/**
 * `GET /api/plugins/updates` — return cached/live npm registry update checks
 * for managed third-party plugins installed under `~/.wrongstack/plugins`.
 */
export async function handleApiPluginUpdates(
  res: http.ServerResponse,
  opts: {
    globalRoot?: string | undefined;
    getConfig?: (() => Config | undefined) | undefined;
    fetchImpl?: typeof fetch | undefined;
  },
): Promise<void> {
  try {
    const config = await resolvePluginConfig(opts.globalRoot, opts.getConfig);
    const updates = await checkPluginUpdates({
      config,
      ...(opts.globalRoot ? { globalRoot: opts.globalRoot } : {}),
      ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
    });
    const notice = formatPluginUpdateNotice(updates) ?? null;
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ updates, notice }));
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: sanitizeApiError(err) }));
  }
}

/**
 * `GET /api/plugins/:name/changelog?from=<ver>&all=0|1` — return the safely
 * bounded changelog excerpt for a managed installed plugin.
 */
export async function handleApiPluginChangelog(
  res: http.ServerResponse,
  pluginName: string,
  opts: {
    globalRoot?: string | undefined;
    getConfig?: (() => Config | undefined) | undefined;
    fromVersion?: string | undefined;
    all?: boolean | undefined;
  },
): Promise<void> {
  if (!isValidPluginPackageName(pluginName)) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: `Invalid plugin package name "${pluginName}".` }));
    return;
  }
  try {
    const config = await resolvePluginConfig(opts.globalRoot, opts.getConfig);
    const pluginsRoot = globalPluginsRoot({
      config,
      configPath: '',
      ...(opts.globalRoot ? { globalRoot: opts.globalRoot } : {}),
    });
    const pkgDir = path.join(pluginsRoot, 'node_modules', ...pluginName.split('/'));
    const summary = await readPluginChangelogSummary(pkgDir, {
      ...(opts.fromVersion ? { fromVersion: opts.fromVersion } : {}),
      ...(opts.all ? { all: true } : {}),
      maxLines: opts.all ? 80 : 32,
    });
    if (!summary) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `No changelog found for plugin "${pluginName}".` }));
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    res.end(
      JSON.stringify({
        plugin: pluginName,
        version: summary.version ?? null,
        fromVersion: summary.fromVersion ?? null,
        source: summary.source,
        excerpt: summary.excerpt,
      }),
    );
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: sanitizeApiError(err) }));
  }
}
