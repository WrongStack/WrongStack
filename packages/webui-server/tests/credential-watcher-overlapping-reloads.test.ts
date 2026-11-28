/**
 * FIX30 — credential/config hot-reload is last-write-wins: two overlapping
 * reloads can both pass the guard, so an older (deferred) loadConfig overwrites
 * a newer provider install. Contract: start-webui-credential-watcher.ts:97-100
 * (canonical layered reload + atomic swap) and lease generation identity.
 * Gated completion order — no sleeps.
 */
import { describe, expect, it, vi } from 'vitest';

let leaseCb: (() => void) | undefined;
vi.mock('@wrongstack/core/storage', () => ({
  watchProviderConfig: () => ({ close: () => {} }),
}));
vi.mock('@wrongstack/providers', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    onLeasedCredentialsChanged: (cb: () => void) => {
      leaseCb = cb;
      return () => {};
    },
    leasedCredentialsGeneration: () => 1,
    makeProviderFromConfig: (id: string, cfg: { apiKey?: string }) => ({ id, cfg }),
    withCatalogCapabilities: async (_r: unknown, _id: string, built: unknown) => built,
    unavailableProviderCredentials: () => ({ id: 'blocked' }),
  };
});
vi.mock('@wrongstack/runtime/acp-leader-host', () => ({ isHostBuiltLeader: () => false }));

const { setupWebuiCredentialWatcher } = await import(
  '../src/server/start-webui-credential-watcher.js'
);

type Cfg = Record<string, unknown>;
const config = (apiKey: string): Cfg => ({
  provider: 'p1',
  model: 'm1',
  apiKey,
  providers: { p1: { type: 'p1', apiKey } },
});

function harness(loadConfig: () => Promise<Cfg>) {
  let current: Cfg = config('old');
  const deps = {
    context: { provider: { id: 'p1', capabilities: [] }, model: 'm1', meta: {} },
    configStore: {
      replace: (c: Cfg) => {
        current = c;
      },
    },
    providerRegistry: { has: () => false },
    modelsRegistry: null,
    sessionAgentIds: () => [],
    peekAgent: () => undefined,
  };
  const state = {
    getConfig: () => current,
    setConfig: (c: Cfg) => {
      current = c;
    },
  };
  setupWebuiCredentialWatcher({
    watchConfigPath: '/tmp/config.json',
    vault: {} as never,
    logger: { warn: vi.fn() } as never,
    state: state as never,
    deps: deps as never,
    clients: new Map(),
    loadConfig: loadConfig as never,
    updateAutoCompactionMaxContext: async () => {},
  });
  return { deps, state };
}

describe('FIX30 — overlapping reloads', () => {
  it('control: watcher wiring is callable', () => {
    expect(typeof setupWebuiCredentialWatcher).toBe('function');
    console.log('FIX30 CONTROL OK');
  });

  it('a stale reload must not overwrite a newer provider', async () => {
    let resolveA!: (c: Cfg) => void;
    let call = 0;
    const { deps } = harness(async () => {
      call++;
      if (call === 1)
        return new Promise<Cfg>((r) => {
          resolveA = r;
        });
      return config('new');
    });
    const flush = async () => {
      for (let i = 0; i < 12; i++) await Promise.resolve();
    };
    leaseCb?.(); // start reload A; blocked at loadConfig
    await flush();
    leaseCb?.(); // start reload B (gated: completes first)
    await flush();
    const afterB = (deps.context.provider as { cfg?: { apiKey?: string } }).cfg?.apiKey;
    resolveA(config('stale')); // release A AFTER B completed
    await flush();
    const final = (deps.context.provider as { cfg?: { apiKey?: string } }).cfg?.apiKey;
    console.log('EXPECTED: provider from newer reload remains after stale A resolves');
    console.log('ACTUAL:', JSON.stringify({ afterB, final }));
    console.log(final === afterB ? 'PROBLEM NOT REPRODUCED' : 'PROBLEM CONFIRMED');
    expect(final).toBe(afterB);
  });
});
