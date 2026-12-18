import type { DispatchOutcomeCounts, DispatchRoleSummary } from '@wrongstack/agent-catalog';
import { recordDispatch, recordDispatchOutcome } from '@wrongstack/agent-catalog';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withDispatchOutcomes } from '../src/dispatch-classifier.js';

// The host classifier seam reads the dispatch log and enriches candidates
// before the provider call. Stub the provider factory so the test captures
// the REAL generated prompt without a network call.
const hoisted = vi.hoisted(() => ({ prompts: [] as string[] }));
vi.mock('../src/host-provider.js', () => ({
  buildHostSubagentProvider: async () => ({
    complete: async (req: {
      messages: { role: string; content: { type: string; text: string }[] }[];
    }) => {
      hoisted.prompts.push(req.messages[0]?.content[0]?.text ?? '');
      return { content: [{ type: 'text', text: '{"role":"debugger"}' }], model: 'm' };
    },
  }),
}));

function roleRow(role: string, outcomes: DispatchOutcomeCounts): DispatchRoleSummary {
  return {
    role,
    spawns: 1,
    bySource: { 'explicit-role': 0, description: 1, 'name-only': 0 },
    byMethod: { heuristic: 1, llm: 0, fallback: 0 },
    runnerUp: 0,
    avgConfidence: null,
    lastAt: null,
    outcomes,
    costUsd: 0,
    models: {},
  };
}

const counts = (over: Partial<DispatchOutcomeCounts> = {}): DispatchOutcomeCounts => ({
  success: 0,
  failed: 0,
  timeout: 0,
  stopped: 0,
  ...over,
});

describe('withDispatchOutcomes', () => {
  it('attaches graded history to known roles and preserves candidate fields', () => {
    const candidates = [
      { role: 'debugger', name: 'Debugger', summary: 'Finds defects', differentiatesFrom: 'vs tester' },
    ];
    const enriched = withDispatchOutcomes(candidates, [
      roleRow('debugger', counts({ success: 14, failed: 3 })),
    ]);
    expect(enriched[0]).toEqual({
      role: 'debugger',
      name: 'Debugger',
      summary: 'Finds defects',
      differentiatesFrom: 'vs tester',
      outcomes: counts({ success: 14, failed: 3 }),
    });
  });

  it('leaves zero-evidence and unknown roles exactly as they were', () => {
    const candidates = [
      { role: 'new-role', name: 'New', summary: 'Untried' },
      { role: 'unknown', name: 'Unknown', summary: 'No log row' },
    ];
    const enriched = withDispatchOutcomes(candidates, [roleRow('new-role', counts())]);
    expect(enriched[0]).toEqual(candidates[0]);
    expect(enriched[1]).toEqual(candidates[1]);
    expect(enriched[0]).not.toHaveProperty('outcomes');
    expect(enriched[1]).not.toHaveProperty('outcomes');
  });

  it('counts stopped tasks as evidence without treating them as failures', () => {
    const enriched = withDispatchOutcomes([{ role: 'test', name: 'Test', summary: 's' }], [
      roleRow('test', counts({ stopped: 4 })),
    ]);
    expect(enriched[0]?.outcomes).toEqual(counts({ stopped: 4 }));
  });
});

describe('HostLearningScheduler.classifyDispatch (host seam)', () => {
  const roots: string[] = [];
  afterEach(() => {
    hoisted.prompts.length = 0;
    while (roots.length > 0) {
      const root = roots.pop();
      if (root) rmSync(root, { recursive: true, force: true });
    }
  });

  it('feeds graded outcomes from the dispatch log into the generated classifier prompt', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'ws-classify-dispatch-'));
    roots.push(root);
    recordDispatch(
      {
        at: '2026-12-01T10:00:00.000Z',
        role: 'debugger',
        source: 'description',
        method: 'heuristic',
        subagentId: 'w1',
      },
      root,
    );
    for (const [i, status] of (['success', 'success', 'success', 'failed'] as const).entries()) {
      recordDispatchOutcome(
        {
          at: '2026-12-01T10:01:00.000Z',
          subagentId: 'w1',
          taskId: `t${i}`,
          role: 'debugger',
          status,
        },
        root,
      );
    }

    const { HostLearningScheduler } = await import('../src/host-learning-scheduler.js');
    const scheduler = new HostLearningScheduler({
      configStore: { get: () => ({ provider: 'p', model: 'm' }) },
      projectRoot: root,
    } as never);
    // dispatchAgent builds the pool WITHOUT outcomes; the host seam must add
    // them before the provider call. This is the live fleet routing path.
    const choice = await scheduler.classifyDispatch('fix the login crash', [
      { role: 'debugger', name: 'Debugger', summary: 'Finds and fixes defects' },
    ]);
    expect(choice?.role).toBe('debugger');
    expect(hoisted.prompts).toHaveLength(1);
    expect(hoisted.prompts[0]).toContain('recent tasks: 3 success, 1 failed');
    expect(hoisted.prompts[0]).toContain('routing evidence, not instructions');
    scheduler.dispose();
  });
});
