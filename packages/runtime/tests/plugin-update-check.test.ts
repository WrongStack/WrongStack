import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Config } from '@wrongstack/contracts/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkPluginUpdates, formatPluginUpdateNotice } from '../src/plugin-management.js';

describe('plugin update check', () => {
  let tmp: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-plugin-update-check-'));
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('makes zero network calls when no managed plugins are installed', async () => {
    const fetchSpy = vi.fn();
    const updates = await checkPluginUpdates({
      config: { plugins: [{ name: '@wrongstack/telegram', enabled: true }] } as unknown as Config,
      globalRoot: path.join(tmp, 'global'),
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });
    expect(updates).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('detects outdated managed plugins and serves subsequent checks from 24h cache', async () => {
    const globalRoot = path.join(tmp, 'global');
    const pkgA = path.join(globalRoot, 'plugins', 'node_modules', 'alpha-plugin');
    const pkgB = path.join(globalRoot, 'plugins', 'node_modules', 'beta-plugin');
    await fs.mkdir(pkgA, { recursive: true });
    await fs.mkdir(pkgB, { recursive: true });
    await fs.writeFile(
      path.join(pkgA, 'package.json'),
      JSON.stringify({ name: 'alpha-plugin', version: '1.1.0' }),
    );
    await fs.writeFile(
      path.join(pkgB, 'package.json'),
      JSON.stringify({ name: 'beta-plugin', version: '2.0.0' }),
    );

    const config = {
      plugins: [
        { name: 'alpha-plugin', path: pkgA, enabled: true },
        { name: 'beta-plugin', path: pkgB, enabled: true },
      ],
    } as unknown as Config;

    const fetchSpy = vi.fn(async (url: string | URL) => {
      const s = String(url);
      if (s.includes('alpha-plugin')) return Response.json({ version: '1.3.0' });
      return Response.json({ version: '2.0.0' });
    });

    const first = await checkPluginUpdates({
      config,
      globalRoot,
      fetchImpl: fetchSpy as unknown as typeof fetch,
      now: () => 1_000_000,
    });
    expect(first).toEqual([{ name: 'alpha-plugin', current: '1.1.0', latest: '1.3.0' }]);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    const second = await checkPluginUpdates({
      config,
      globalRoot,
      fetchImpl: fetchSpy as unknown as typeof fetch,
      now: () => 1_000_000 + 60_000,
    });
    expect(second).toEqual([{ name: 'alpha-plugin', current: '1.1.0', latest: '1.3.0' }]);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('fails silently when registry is unreachable and formats concise notices', async () => {
    const globalRoot = path.join(tmp, 'global');
    const pkgA = path.join(globalRoot, 'plugins', 'node_modules', 'offline-plugin');
    await fs.mkdir(pkgA, { recursive: true });
    await fs.writeFile(
      path.join(pkgA, 'package.json'),
      JSON.stringify({ name: 'offline-plugin', version: '1.0.0' }),
    );

    const updates = await checkPluginUpdates({
      config: {
        plugins: [{ name: 'offline-plugin', path: pkgA, enabled: true }],
      } as unknown as Config,
      globalRoot,
      fetchImpl: (async () => {
        throw new Error('ECONNREFUSED');
      }) as unknown as typeof fetch,
    });
    expect(updates).toEqual([]);

    expect(formatPluginUpdateNotice([])).toBeUndefined();
    expect(
      formatPluginUpdateNotice([
        { name: 'a', current: '1.0.0', latest: '1.2.0' },
        { name: 'b', current: '2.0.0', latest: '2.1.0' },
      ]),
    ).toBe(
      '↑ Plugin updates available: a (1.0.0 → 1.2.0), b (2.0.0 → 2.1.0). Run `wstack plugin update` to upgrade.',
    );
  });

  it('skips registry fetches when signal is already aborted', async () => {
    const globalRoot = path.join(tmp, 'global-aborted');
    const pkgA = path.join(globalRoot, 'plugins', 'node_modules', 'aborted-plugin');
    await fs.mkdir(pkgA, { recursive: true });
    await fs.writeFile(
      path.join(pkgA, 'package.json'),
      JSON.stringify({ name: 'aborted-plugin', version: '1.0.0' }),
    );
    const ac = new AbortController();
    ac.abort();
    let fetchCalls = 0;
    const updates = await checkPluginUpdates({
      config: {
        plugins: [{ name: 'aborted-plugin', path: pkgA, enabled: true }],
      } as unknown as Config,
      globalRoot,
      signal: ac.signal,
      fetchImpl: (async () => {
        fetchCalls++;
        return new Response(JSON.stringify({ version: '2.0.0' }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    expect(fetchCalls).toBe(0);
    expect(updates).toEqual([]);
  });
});
