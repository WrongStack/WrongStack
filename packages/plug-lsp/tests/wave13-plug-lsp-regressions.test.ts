import { describe, expect, it } from 'vitest';
import { LSPRegistry } from '../src/registry.js';
import { nextReconnectDelay } from '../src/server/lifecycle.js';
import { languageServerForWorkspace } from '../src/slash-commands/install.js';

describe('Wave 13A plug-lsp regressions (F1197)', () => {
  it('F1197: LSPRegistry.upsertServer stores __proto__ as own property without mutating prototype', async () => {
    const cfg = { enabled: true, servers: {} as Record<string, unknown> };
    const registry = new LSPRegistry(cfg as never, {} as never, { cwd: '/tmp/ws' } as never);
    const serverCfg = {
      command: 'tsserver',
      languages: ['typescript'],
      rootPatterns: [],
      enabled: true,
    };
    await registry.upsertServer('__proto__', serverCfg as never);
    expect(Object.getPrototypeOf(cfg.servers)).toBe(Object.prototype);
    expect(Object.hasOwn(cfg.servers, '__proto__')).toBe(true);
    const updated = await registry.setServerEnabled('__proto__', false);
    expect(updated.enabled).toBe(false);
  });

  it('uses the first reconnect delay when the attempt is not a finite number', () => {
    expect(nextReconnectDelay(Number.NaN)).toBe(1000);
    expect(nextReconnectDelay(Number.POSITIVE_INFINITY)).toBe(1000);
    expect(nextReconnectDelay(1.9)).toBe(4000);
    expect(nextReconnectDelay(9)).toBe(16_000);
  });

  it('knows no language server for an unknown or inherited language name', async () => {
    expect(await languageServerForWorkspace('toString', '/tmp/ws')).toBeUndefined();
    expect(await languageServerForWorkspace('no-such-language', '/tmp/ws')).toBeUndefined();
  });
});
