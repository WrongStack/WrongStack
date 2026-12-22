import { vi } from 'vitest';

vi.mock('@wrongstack/providers', () => ({
  // Fresh capabilities object per call (each provider owns its own), with the
  // openai-compatible family default so the maxContext overlay is observable.
  makeProviderFromConfig: vi.fn(() => ({
    id: 'mock',
    capabilities: { streaming: false, tools: true, maxContext: 32_000 },
    complete: vi.fn(async () => ({
      content: [{ type: 'text', text: 'ok' }],
      stopReason: 'end_turn',
      usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
    })),
  })),
  capabilitiesFor: vi.fn(async () => ({ maxContext: 128_000 })),
  withStreamTimeouts: (_streaming: unknown, build: () => unknown) => build(),
  // Subagents overlay their own model's catalog facts onto the freshly built
  // provider. Mirror the real helper: mutate `capabilities` in place with a
  // COPY so each provider keeps its own object, and let the maxContext
  // refinement that runs afterwards stay observable.
  withCatalogCapabilities: vi.fn(async (_registry, _providerId, provider) => {
    Object.defineProperty(provider, 'capabilities', {
      value: { ...provider.capabilities, maxOutput: 64_000 },
      writable: true,
      configurable: true,
      enumerable: true,
    });
    return provider;
  }),
}));
