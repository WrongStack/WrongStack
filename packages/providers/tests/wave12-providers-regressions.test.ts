import type { Tool } from '@wrongstack/contracts/types';
import { describe, expect, it } from 'vitest';
import { convertMessages } from '../src/ai-gateway-wire.js';
import { discoverOpenAICompatibleModels } from '../src/auto-discover.js';
import { OAuthRefreshCoordinator } from '../src/oauth-refresh-coordinator.js';
import { codexSendCeiling } from '../src/openai-codex-model-policy.js';
import { positiveContextLimit } from '../src/openai-codex-request.js';
import { applyOpenAICompatiblePolicy } from '../src/openai-compatible-policy.js';
import { filterToolsByMaxCount } from '../src/tool-priority.js';

describe('Wave 12 providers regressions (F1148-F1152, F1154-F1156)', () => {
  it('F1148: discoverOpenAICompatibleModels stores __proto__ model id as own property without mutating prototype', async () => {
    const mockFetch = async () =>
      new Response(JSON.stringify({ data: [{ id: '__proto__' }, { id: 'm1' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    const provider = await discoverOpenAICompatibleModels('p', {
      baseUrl: 'https://example.test/v1',
      fetchImpl: mockFetch as typeof fetch,
    });
    expect(provider).toBeDefined();
    expect(Object.getPrototypeOf(provider!.models)).toBe(Object.prototype);
    expect(Object.hasOwn(provider!.models, '__proto__')).toBe(true);
    expect(Object.hasOwn(provider!.models, 'm1')).toBe(true);
  });

  it('F1149: discoverOpenAICompatibleModels does not overflow setTimeout on Infinity timeoutMs', async () => {
    const slowFetch = async (_url: unknown, init?: RequestInit) => {
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, 25);
        init?.signal?.addEventListener('abort', () => {
          clearTimeout(t);
          resolve();
        });
      });
      if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      return new Response(JSON.stringify({ data: [{ id: 'm1' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const provider = await discoverOpenAICompatibleModels('p', {
      baseUrl: 'https://example.test/v1',
      timeoutMs: Number.POSITIVE_INFINITY,
      fetchImpl: slowFetch as typeof fetch,
    });
    expect(provider?.models['m1']).toBeDefined();
  });

  it('F1150: convertMessages preserves __proto__ in providerMeta as own property', () => {
    const meta = JSON.parse('{"__proto__":{"polluted":true},"openai":{"a":1}}') as Record<
      string,
      unknown
    >;
    const msgs = convertMessages([
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'c1', name: 'read', input: {}, providerMeta: meta }],
      },
    ]);
    const part = (
      msgs[0]?.content as Array<{ providerOptions?: Record<string, unknown> }> | undefined
    )?.[0];
    expect(part?.providerOptions).toBeDefined();
    expect(Object.getPrototypeOf(part!.providerOptions!)).toBe(Object.prototype);
    expect(Object.hasOwn(part!.providerOptions!, '__proto__')).toBe(true);
  });

  it('F1151: filterToolsByMaxCount rejects NaN and negative maxTools', () => {
    const mk = (name: string): Tool =>
      ({
        name,
        description: name,
        inputSchema: { type: 'object', properties: {} },
        execute: async () => '',
      }) as unknown as Tool;
    const tools = [mk('tool_search'), mk('tool_use'), mk('t1')];
    expect(() => filterToolsByMaxCount(tools, Number.NaN)).toThrow();
    expect(() => filterToolsByMaxCount(tools, -1)).toThrow();
  });

  it('F1152: OAuthRefreshCoordinator treats NaN refreshSkewMs as default and marks expired tokens stale', () => {
    const coord = new OAuthRefreshCoordinator({
      label: 'test',
      hooks: {
        refreshFn: async () => ({ accessToken: 'new' }),
        projectTokens: (tokens) => ({
          accessToken: tokens.accessToken,
          expiresAt: Date.now() + 3600_000,
        }),
        applyTokens: () => {},
        formatPayload: () => ({}),
      },
      refreshSkewMs: Number.NaN,
      initialExpiresAt: Date.now() - 10_000,
      initialRefreshKey: 'rk',
    });
    expect(coord.isStale()).toBe(true);
  });

  it('F1154: applyOpenAICompatiblePolicy ignores prototype-inherited effort keys for Alibaba', () => {
    const body: Record<string, unknown> = { max_tokens: 4096 };
    applyOpenAICompatiblePolicy(
      body,
      {
        model: 'qwen-plus',
        messages: [],
        maxTokens: 4096,
        reasoning: { enabled: true, effort: 'toString' as never },
      } as never,
      'alibaba-token-plan',
    );
    expect(body['thinking_budget']).toBeUndefined();
  });

  it('F1155 & F1156: codexSendCeiling and positiveContextLimit reject non-finite and sub-1 values', () => {
    expect(codexSendCeiling(Number.NaN, 95)).toBe(1);
    expect(codexSendCeiling(Number.POSITIVE_INFINITY, 95)).toBe(1);
    expect(positiveContextLimit(0.5)).toBeUndefined();
    expect(positiveContextLimit(128_000.9)).toBe(128_000);
  });
});
