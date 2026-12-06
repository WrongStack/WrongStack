import * as os from 'node:os';
import * as path from 'node:path';
import type {
  Capabilities,
  ModelsDevModel,
  ModelsDevPayload,
  Provider,
} from '@wrongstack/contracts/types';
import { DefaultModelsRegistry } from '@wrongstack/core/models';
import { describe, expect, it, vi } from 'vitest';
import { capabilitiesForFamily } from '../src/family-capabilities.js';
import { withCatalogCapabilities } from '../src/index.js';
import { createNativeCatalogProvider } from '../src/native-catalog.js';

const SAMPLE: ModelsDevPayload = {
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic',
    env: ['ANTHROPIC_API_KEY'],
    npm: '@ai-sdk/anthropic',
    models: {
      'anthropic-test-model': {
        id: 'anthropic-test-model',
        name: 'Anthropic Catalog Test',
        tool_call: true,
        modalities: { input: ['text', 'image'], output: ['text'] },
        limit: { context: 200_000, output: 64_000 },
      } satisfies ModelsDevModel,
    },
  },
  mixed: {
    id: 'mixed',
    name: 'Mixed',
    env: ['MIXED_API_KEY'],
    npm: '@ai-sdk/openai-compatible',
    api: 'https://mixed.example/v1',
    models: {
      claude: {
        id: 'claude',
        name: 'Claude',
        provider: { npm: '@ai-sdk/anthropic', api: 'https://mixed.example/anthropic/v1' },
        tool_call: true,
        limit: { context: 500_000 },
      },
    },
  },
};

function reg() {
  return new DefaultModelsRegistry({
    cacheFile: path.join(os.tmpdir(), `wstack-wcc-${Date.now()}-${Math.random()}.json`),
    seed: SAMPLE,
  });
}

function fakeProvider(initialCaps: Capabilities): Provider {
  return { id: 'fake', capabilities: initialCaps } as Provider;
}

describe('withCatalogCapabilities', () => {
  it('overlays the catalog-resolved maxOutput on the provider', async () => {
    const baseline: Capabilities = {
      tools: true,
      parallelTools: true,
      vision: true,
      streaming: true,
      promptCache: true,
      systemPrompt: true,
      jsonMode: false,
      reasoning: false,
      maxContext: 200_000,
      cacheControl: 'native',
    };
    const provider = fakeProvider(baseline);

    const out = await withCatalogCapabilities(reg(), 'anthropic', provider, {
      type: 'anthropic',
      model: 'anthropic-test-model',
    });

    expect(out.capabilities.maxOutput).toBe(64_000);
    // The family baseline still applies for non-catalog fields:
    expect(out.capabilities.cacheControl).toBe('native');
    expect(out.capabilities.maxContext).toBe(200_000);
  });

  it('leaves the provider untouched when capabilitiesFor throws', async () => {
    const baseline: Capabilities = {
      tools: true,
      parallelTools: true,
      vision: true,
      streaming: true,
      promptCache: true,
      systemPrompt: true,
      jsonMode: false,
      reasoning: false,
      maxContext: 8_192,
      cacheControl: 'none',
    };
    const provider = fakeProvider(baseline);
    const debug = vi.fn();
    const log = { debug, info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never;

    // Force a failure: a registry whose getProvider throws.
    const broken = {
      getProvider: vi.fn().mockRejectedValue(new Error('catalog offline')),
      getModel: vi.fn().mockRejectedValue(new Error('catalog offline')),
      listProviders: vi.fn().mockResolvedValue([]),
    };

    const out = await withCatalogCapabilities(
      broken as never,
      'openai-compatible',
      provider,
      { type: 'openai-compatible', model: 'unknown' },
      log,
    );

    // The original capabilities stand — Chimera's 8192 safety net in
    // agent-response.ts is what covers the undefined maxOutput case.
    expect(out.capabilities).toBe(baseline);
    expect(out.capabilities.maxContext).toBe(8_192);
    expect(out.capabilities.cacheControl).toBe('none');
    expect(debug).toHaveBeenCalledWith(expect.stringContaining('catalog offline'));
  });

  it('returns the same provider reference it was given', async () => {
    const provider = fakeProvider({
      tools: true,
      parallelTools: true,
      vision: false,
      streaming: true,
      promptCache: false,
      systemPrompt: true,
      jsonMode: false,
      reasoning: false,
      maxContext: 0,
      cacheControl: 'none',
    });

    const out = await withCatalogCapabilities(reg(), 'anthropic', provider, {
      type: 'anthropic',
      model: 'anthropic-test-model',
    });

    expect(out).toBe(provider);
  });

  it('uses the model-level wire family as the capability baseline', async () => {
    const provider = fakeProvider({
      tools: true,
      parallelTools: true,
      vision: false,
      streaming: true,
      promptCache: false,
      systemPrompt: true,
      jsonMode: false,
      reasoning: false,
      maxContext: 0,
      cacheControl: 'none',
    });

    const out = await withCatalogCapabilities(reg(), 'mixed', provider, {
      type: 'mixed',
      model: 'claude',
    });

    expect(out.capabilities.promptCache).toBe(true);
    expect(out.capabilities.cacheControl).toBe('native');
    expect(out.capabilities.maxContext).toBe(500_000);
  });

  it('lets customModels override the catalog value', async () => {
    const baseline: Capabilities = {
      tools: true,
      parallelTools: true,
      vision: true,
      streaming: true,
      promptCache: true,
      systemPrompt: true,
      jsonMode: false,
      reasoning: false,
      maxContext: 200_000,
      cacheControl: 'native',
    };
    const provider = fakeProvider(baseline);

    const out = await withCatalogCapabilities(reg(), 'anthropic', provider, {
      type: 'anthropic',
      model: 'anthropic-test-model',
      customModels: {
        'anthropic-test-model': { capabilities: { maxOutput: 32_000 } },
      },
    });

    expect(out.capabilities.maxOutput).toBe(32_000);
  });

  it('does not alias native catalog AiGatewayProvider instances to the vercel catalog', async () => {
    const nativeAnthropic = createNativeCatalogProvider({
      id: 'anthropic',
      npm: 'ai-gateway-provider',
      capabilities: capabilitiesForFamily('anthropic'),
      models: [SAMPLE.anthropic!.models['anthropic-test-model']!],
    });

    const out = await withCatalogCapabilities(reg(), 'my-anthropic-alias', nativeAnthropic, {
      type: 'anthropic',
      model: 'anthropic-test-model',
    });

    expect(out.capabilities.vision).toBe(true);
    expect(out.capabilities.maxOutput).toBe(64_000);
    expect(out.capabilities.cacheControl).toBe('native');
  });
});
