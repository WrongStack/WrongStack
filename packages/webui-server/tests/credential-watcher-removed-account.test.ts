/**
 * F3305: once the active account is removed, the engine blocks its provider.
 * Every later config change used to rebuild it from nothing: an account alias
 * failed again with a misleading "explicit family" warning, and a built-in
 * provider id came back to life without the removed credentials.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  notify: undefined as undefined | (() => Promise<void>),
  makeProviderFromConfig: vi.fn((id: string, cfg: unknown) => ({ id, cfg, capabilities: {} })),
}));

vi.mock('@wrongstack/core/storage', () => ({
  watchProviderConfig: (_path: string, _vault: unknown, callback: () => Promise<void>) => {
    mocks.notify = callback;
    return { close: vi.fn() };
  },
}));
vi.mock('@wrongstack/providers', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  makeProviderFromConfig: mocks.makeProviderFromConfig,
}));
vi.mock('../src/server/standalone-acp-leader.js', () => ({ standaloneHostProviders: () => [] }));

import { setupWebuiCredentialWatcher } from '../src/server/start-webui-credential-watcher.js';

const account = { type: 'openai', family: 'openai', apiKey: 'test-key' };

function boot(id: string) {
  let config: Record<string, unknown> = { version: 1, providers: { [id]: account } };
  let saved = config;
  const first = { id, capabilities: {} };
  const context = { provider: first as { id: string }, model: 'm', meta: {} };
  const logger = { warn: vi.fn() };
  setupWebuiCredentialWatcher({
    watchConfigPath: 'config.json',
    vault: {} as never,
    logger: logger as never,
    state: {
      getConfig: () => config,
      setConfig: (next: Record<string, unknown>) => {
        config = next;
      },
    } as never,
    deps: {
      context,
      configStore: { replace: vi.fn() },
      providerRegistry: { has: () => false },
    } as never,
    clients: new Map(),
    loadConfig: async () => saved as never,
    updateAutoCompactionMaxContext: vi.fn(async () => {}),
  });
  const save = async (next: Record<string, unknown>) => {
    saved = { version: 1, ...next };
    await mocks.notify?.();
  };
  return { context, first, logger, save };
}

describe('credential watcher after the active account is removed', () => {
  beforeEach(() => {
    mocks.makeProviderFromConfig.mockClear();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  it.each(['openai-2', 'openai'])(
    'keeps %s blocked through unrelated changes and restores it when it returns',
    async (id) => {
      const { context, first, logger, save } = boot(id);
      await save({ providers: {} });
      const blocked = context.provider;
      expect(blocked).not.toBe(first);
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.warn.mock.calls[0]?.[0]).toContain('Auth profile was removed');

      await save({ providers: {}, uiLocale: 'tr' });
      expect(context.provider).toBe(blocked);
      expect(mocks.makeProviderFromConfig).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalledTimes(1);

      await save({ providers: { [id]: account } });
      expect(mocks.makeProviderFromConfig).toHaveBeenCalledTimes(1);
      expect(context.provider).toBe(mocks.makeProviderFromConfig.mock.results[0]?.value);
    },
  );
});
