import { streamTimeoutDefaults } from '@wrongstack/providers';
import { describe, expect, it } from 'vitest';
import { buildHostSubagentProvider } from '../src/host-provider.js';

describe('per-role stream timeouts', () => {
  it('a role or tier modelRuntime.streaming reaches the subagent provider', async () => {
    let seen: ReturnType<typeof streamTimeoutDefaults> | undefined;
    const deps = {
      providerRegistry: {
        has: () => true,
        create: () => {
          seen = streamTimeoutDefaults();
          return { id: 'p', capabilities: {} };
        },
      },
    };
    const config = { provider: 'p', model: 'm', providers: { p: { type: 'p', apiKey: 'k' } } };
    await buildHostSubagentProvider(deps as never, config as never, 'p', 'm', {
      hangTimeoutMs: 7_000,
    });
    expect(seen?.hangTimeoutMs).toBe(7_000);
    expect(streamTimeoutDefaults().hangTimeoutMs).toBe(60_000);
  });
});
