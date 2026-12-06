import type { Config } from '@wrongstack/contracts/types/config';
import type { Capabilities, Provider, Response } from '@wrongstack/contracts/types/provider';
import { describe, expect, it } from 'vitest';
import { FallbackProfileManager } from '@wrongstack/core/agent';
import { createConceptSummarizer } from '../src/wiring/concept-summarizer.js';

const CAPS: Capabilities = {
  tools: false,
  parallelTools: false,
  vision: false,
  streaming: false,
  promptCache: false,
  systemPrompt: true,
  jsonMode: true,
  reasoning: false,
  maxContext: 128_000,
  cacheControl: 'none',
};

function config(): Config {
  return {
    provider: 'test',
    model: 'test-model',
    providers: { test: { type: 'test', apiKey: 'sk-test', models: ['test-model'] } },
  } as unknown as Config;
}

function providerReturning(text: string): Provider {
  return {
    id: 'test',
    capabilities: CAPS,
    complete: async (): Promise<Response> => ({
      model: 'test-model',
      content: [{ type: 'text', text }],
      stopReason: 'end_turn',
      usage: { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 },
    }),
    stream: async () => {},
  } as unknown as Provider;
}

function summarizerFor(text: string) {
  const cfg = config();
  return createConceptSummarizer({
    buildProvider: async () => providerReturning(text),
    getConfig: () => cfg,
    fallbackProfileManager: new FallbackProfileManager(cfg),
  });
}

const input = {
  file: 'src/widget.ts',
  absolutePath: '/repo/src/widget.ts',
  language: 'typescript',
  source: 'export function widget() {}\n',
  truncated: false,
  declarations: [{ name: 'widget', kind: 'function', line: 1 }],
};

describe('createConceptSummarizer crux span validation', () => {
  it('drops a reversed model crux span instead of storing L100–L3', async () => {
    const result = await summarizerFor(
      '{"summary":"Core widget logic","cruxStart":100,"cruxEnd":3}',
    ).describeFile(input);
    expect(result).not.toBeNull();
    expect(result!.cruxStart).toBeUndefined();
    expect(result!.cruxEnd).toBeUndefined();
  });

  it('drops a crux span longer than MAX_CRUX_LINES', async () => {
    const result = await summarizerFor(
      '{"summary":"Core widget logic","cruxStart":1,"cruxEnd":99}',
    ).describeFile(input);
    expect(result!.cruxStart).toBeUndefined();
    expect(result!.cruxEnd).toBeUndefined();
  });

  it('drops a fractional line number', async () => {
    const result = await summarizerFor(
      '{"summary":"Core widget logic","cruxStart":2.5,"cruxEnd":4}',
    ).describeFile(input);
    expect(result!.cruxStart).toBeUndefined();
    expect(result!.cruxEnd).toBeUndefined();
  });

  it('keeps a valid in-range span', async () => {
    const result = await summarizerFor(
      '{"summary":"Core widget logic","cruxStart":1,"cruxEnd":3}',
    ).describeFile(input);
    expect(result!.cruxStart).toBe(1);
    expect(result!.cruxEnd).toBe(3);
  });
});
