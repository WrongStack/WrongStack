/**
 * Regression: capabilitiesFor() memoises per registry, and its key covers the provider, the model
 * and the custom-model object — but NOT `options`. A transport's self-declared `baseCapabilities`
 * (provider-factory.ts) or a `catalogProviderId` alias (CLI/WebUI turn input) therefore used to
 * inherit whatever answer a previous call had cached for the same pair, pinning a capable gateway
 * to the `unsupported` baseline: tools, streaming and systemPrompt silently off. Found
 * 2026-11-30 (bug-hunt round 8). Proof: the same pair resolved without options must not decide a
 * later call that declares its own base.
 */
import { describe, expect, it } from 'vitest';
import { capabilitiesFor } from '../src/capabilities.js';
import { capabilitiesForFamily } from '../src/family-capabilities.js';

const declared = {
  ...capabilitiesForFamily('unsupported'),
  tools: true,
  streaming: true,
  systemPrompt: true,
};

function registry() {
  const provider = { id: 'acp', name: 'ACP', family: 'unsupported', models: [] };
  return {
    getProvider: async (id: string) => (id === 'acp' ? provider : undefined),
    getModel: async () => undefined,
    refresh: async () => {},
  } as never;
}

describe('capabilitiesFor per-call options', () => {
  it('honours baseCapabilities on a fresh registry', async () => {
    const caps = await capabilitiesFor(registry(), 'acp', 'model-1', undefined, {
      baseCapabilities: declared,
    });
    expect(caps.tools).toBe(true);
    expect(caps.streaming).toBe(true);
  });

  it('does not serve a cached baseline to a call that declares its own base', async () => {
    const reg = registry();
    expect((await capabilitiesFor(reg, 'acp', 'model-1')).tools).toBe(false);
    const declaredCaps = await capabilitiesFor(reg, 'acp', 'model-1', undefined, {
      baseCapabilities: declared,
    });
    expect(declaredCaps.tools).toBe(true);
    expect(declaredCaps.streaming).toBe(true);
  });

  it('does not cache a declared base under the shared key', async () => {
    const reg = registry();
    await capabilitiesFor(reg, 'acp', 'model-1', undefined, { baseCapabilities: declared });
    // The plain call must still get the unsupported baseline, not the cached declared one.
    expect((await capabilitiesFor(reg, 'acp', 'model-1')).tools).toBe(false);
  });
});
