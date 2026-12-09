import { describe, expect, it } from 'vitest';
import { selectSubagentTools } from '../src/host-helpers.js';
import { buildHostSubagentProvider } from '../src/host-provider.js';
import { createParentSubagentSessionWriter } from '../src/host-session-writer.js';
import { installSubagentSessionAudit } from '../src/host-subagent-session-audit.js';

describe('fleet subagent allowlist, provider alias catalog, and parent session isolation', () => {
  it('F39: selectSubagentTools treats explicit empty allowlist [] as floor-only', () => {
    const makeTool = (name: string) =>
      ({
        name,
        description: name,
        parameters: { type: 'object', properties: {} },
        execute: async () => ({ output: 'ok' }),
      }) as never;
    const allTools = [makeTool('bash'), makeTool('read'), makeTool('custom_no_cap')];

    expect(
      selectSubagentTools(allTools, new Map(), [])
        .map((t) => t.name)
        .sort(),
    ).toEqual(['session_note', 'submit_result']);
    expect(
      selectSubagentTools(allTools, new Map(), undefined)
        .map((t) => t.name)
        .sort(),
    ).toEqual(['bash', 'custom_no_cap', 'read', 'session_note', 'submit_result']);
  });

  it('F40: buildHostSubagentProvider preserves alias type for modelsRegistry catalog lookup', async () => {
    const queriedProviders: string[] = [];
    const deps = {
      providerRegistry: {
        has: (id: string) => id === 'anthropic',
        create: () => ({
          id: 'anthropic',
          capabilities: {
            maxContext: 200_000,
            streaming: true,
            tools: true,
            vision: false,
            promptCaching: false,
            reasoning: false,
          },
          stream: async function* () {},
        }),
      },
      modelsRegistry: {
        ensureFresh: async () => {},
        getProvider: async (id: string) => (id === 'anthropic' ? { id: 'anthropic' } : undefined),
        getModel: async (providerId: string, modelId: string) => {
          queriedProviders.push(providerId);
          if (providerId === 'anthropic' && modelId === 'claude-sonnet-4-6') {
            return { id: modelId, capabilities: { maxContext: 1_000_000, maxOutput: 64_000 } };
          }
          return undefined;
        },
      },
    };
    const config = {
      provider: 'anthropic',
      model: 'claude-sonnet-4-6',
      providers: {
        anthropic: { apiKey: 'test-key' },
        work: { type: 'anthropic', apiKey: 'test-key' },
      },
    };

    const provider = await buildHostSubagentProvider(
      deps as never,
      config as never,
      'work',
      'claude-sonnet-4-6',
    );
    expect(provider.capabilities.maxContext).toBe(1_000_000);
    expect(queriedProviders).toContain('anthropic');
  });

  it('F41: createParentSubagentSessionWriter drops session_end terminal markers', async () => {
    const appended: Array<{ type: string; agentId?: string }> = [];
    const parentWriter = {
      id: 'leader-1',
      transcriptPath: '/tmp/leader-1.jsonl',
      pendingToolUses: [],
      append: async (ev: { type: string; agentId?: string }) => {
        appended.push(ev);
      },
      appendBatch: async (evs: Array<{ type: string; agentId?: string }>) => {
        appended.push(...evs);
      },
      flush: async () => {},
      close: async () => {},
      recordFileChange: () => {},
      recordSideEffect: () => {},
      writeCheckpoint: async () => {},
      writeFileSnapshot: async () => {},
      truncateToCheckpoint: async () => 0,
      clearSession: async () => {},
      writeInFlightMarker: async () => {},
      clearInFlightMarker: async () => {},
    };

    const subSession = createParentSubagentSessionWriter(parentWriter as never, 'worker-1');
    const audit = installSubagentSessionAudit({
      events: { on: () => () => {}, emit: () => {} } as never,
      session: subSession,
      tokenCounter: {
        total: () => ({
          inputTokens: 10,
          outputTokens: 5,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        }),
      } as never,
      bridge: { allows: () => true } as never,
    });
    await audit.finalize();
    expect(appended.some((e) => e.type === 'session_end')).toBe(false);

    await subSession.appendBatch([
      { type: 'tool_call_start', ts: '2026-01-01T00:00:00Z' } as never,
      { type: 'session_end', ts: '2026-01-01T00:00:01Z' } as never,
    ]);
    expect(appended).toHaveLength(1);
    expect(appended[0]?.type).toBe('tool_call_start');
    expect(appended[0]?.agentId).toBe('worker-1');
  });
});
