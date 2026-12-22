import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventBus } from '@wrongstack/contracts/kernel';
import { DefaultLogger } from '@wrongstack/core/infrastructure';
import { ToolRegistry } from '@wrongstack/core/registry';
import { expect, it, vi } from 'vitest';
import { manifestConfigHash, readManifest, writeManifest } from '../src/manifest-cache.js';
import { MCPRegistry } from '../src/registry.js';

it.each(['--fail-list', '--empty-list'] as const)(
  'lazy SDK wake: keeps the last snapshot only on failure (%s)',
  async (mode) => {
    const cacheDir = await mkdtemp(join(tmpdir(), 'mcp-sdk-cache-'));
    const config = {
      name: 'sdk',
      transport: 'stdio' as const,
      command: 'node',
      lazy: true,
      args: [fileURLToPath(new URL('./sdk-peer.mjs', import.meta.url)), mode],
    };
    const hash = manifestConfigHash(config);
    const cached = [{ name: 'previous', description: 'previous', inputSchema: { type: 'object' } }];
    const events = new EventBus();
    const connected = vi.fn();
    events.on('mcp.server.connected', connected);
    const createRegistry = () =>
      new MCPRegistry({
        cacheDir,
        events,
        toolRegistry: new ToolRegistry(),
        log: new DefaultLogger({ stderr: false }),
      });
    let registry = createRegistry();
    try {
      await writeManifest(cacheDir, config.name, hash, cached);
      const snapshot = () => readFile(join(cacheDir, 'mcp-tools', 'sdk.json'), 'utf8');
      const original = await snapshot();
      await registry.start(config);
      expect(registry.list()[0]).toMatchObject({ state: 'dormant', tools: ['mcp__sdk__previous'] });
      expect(connected).not.toHaveBeenCalled();
      if (mode === '--fail-list') {
        await expect(registry.ensureConnected(config.name)).rejects.toThrow(/failed to connect/);
        expect(connected).not.toHaveBeenCalled();
        expect(await snapshot()).toBe(original);
      } else {
        await registry.ensureConnected(config.name);
        expect(connected).toHaveBeenCalledOnce();
        expect(registry.list()[0]).toMatchObject({ state: 'connected', tools: [] });
        expect(registry.describeTools(config.name)).toEqual([]);
      }
      await registry.stopAll();
      expect(await readManifest(cacheDir, config.name, hash)).toEqual(
        mode === '--fail-list' ? cached : [],
      );
      registry = createRegistry();
      await registry.start(config);
      expect(registry.list()[0]).toMatchObject({
        state: 'dormant',
        tools: mode === '--fail-list' ? ['mcp__sdk__previous'] : [],
      });
    } finally {
      try {
        await registry.stopAll();
      } finally {
        await rm(cacheDir, { recursive: true, force: true });
      }
    }
  },
  // The failing case starts three Node processes with a pause between them:
  // four seconds alone, over twenty beside the full suite.
  60_000,
);
