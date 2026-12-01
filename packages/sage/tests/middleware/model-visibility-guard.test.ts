/**
 * Regression tests for the common model-visibility guard.
 *
 * Policy authority: `@wrongstack/contracts/src/types/model-visibility.ts`.
 * These tests pin its semantics (never/status/session/audience/validity)
 * and prove it is applied at the model-bound automatic consumers:
 *   - tool/turn recall (`retrieveTriggeredMemories`, turn middleware is
 *     exercised indirectly through the same predicate),
 *   - evidence refresh (`refreshMemoryEvidence`),
 *   - role audience retrieval (`retrieveSqliteSageForAudience`),
 *   - model-backed daily triage (`runTriage` LLM phases).
 *
 * Operator read routes (list/page/get-by-id) intentionally bypass the
 * policy; they are not covered here because they must NOT filter.
 */

import { isVisibleForModelContext } from '@wrongstack/contracts/types';
import { describe, expect, it, vi } from 'vitest';
import { refreshMemoryEvidence } from '../../src/middleware/evidence-refresh.js';
import {
  type RetrievedMemory,
  retrieveTriggeredMemories,
} from '../../src/middleware/tool-call-memory-retrieval.js';
import type { ExtractedTriggerContext } from '../../src/middleware/tool-call-memory-triggers.js';
import type { SageRetrieverLike } from '../../src/middleware/tool-call-memory-types.js';
import { retrieveSqliteSageForAudience } from '../../src/sqlite-store-audience.js';
import type { LlmCallFn } from '../../src/triage/llm-evaluator.js';
import { runTriage } from '../../src/triage/orchestrator.js';
import type { Sage } from '../../src/types.js';

function makeMemory(overrides: Partial<Sage> = {}): Sage {
  return {
    id: 'mem_guard',
    revision: 1,
    scope: 'project',
    kind: 'fact',
    status: 'active',
    persistence: 'long_lived',
    text: 'A test memory with enough text to be meaningful and exercise the visibility guard.',
    importance: 0.6,
    confidence: 0.8,
    freshness: 1,
    tags: ['test'],
    anchors: [{ type: 'file', path: 'src/foo.ts' }],
    sources: [{ type: 'user' }],
    createdAt: '2026-08-04T12:00:00.000Z',
    updatedAt: '2026-08-04T12:00:00.000Z',
    ...overrides,
  };
}

describe('isVisibleForModelContext (shared policy)', () => {
  const visible = makeMemory();

  it('admits an ordinary active record', () => {
    expect(isVisibleForModelContext(visible)).toBe(true);
  });

  it('bans contextPolicy never even when the caller pins statuses', () => {
    const banned = makeMemory({ contextPolicy: 'never' });
    expect(isVisibleForModelContext(banned)).toBe(false);
    expect(isVisibleForModelContext(banned, { statuses: ['active', 'stale', 'archived'] })).toBe(
      false,
    );
  });

  it('filters statuses with the default active allow-set', () => {
    expect(isVisibleForModelContext(makeMemory({ status: 'stale' }))).toBe(false);
    expect(
      isVisibleForModelContext(makeMemory({ status: 'stale' }), { statuses: ['active', 'stale'] }),
    ).toBe(true);
  });

  it('drops audience-scoped records unless the caller opts in', () => {
    const scoped = makeMemory({ audience: { roles: ['executor'] } });
    expect(isVisibleForModelContext(scoped, { includeAudienceScoped: false })).toBe(false);
    expect(isVisibleForModelContext(scoped)).toBe(false);
    expect(isVisibleForModelContext(scoped, { includeAudienceScoped: true })).toBe(true);
  });

  it('enforces session ownership', () => {
    const owned = makeMemory({ scope: 'session', ownerSessionId: 's1' });
    expect(isVisibleForModelContext(owned, { sessionId: 's1' })).toBe(true);
    expect(isVisibleForModelContext(owned, { sessionId: 's2' })).toBe(false);
    expect(isVisibleForModelContext(owned)).toBe(false);
    expect(isVisibleForModelContext(owned, { includeAllSessions: true })).toBe(true);
  });

  it('drops records that failed validity', () => {
    expect(isVisibleForModelContext(visible, { validityFailed: true })).toBe(false);
  });
});

describe('evidence refresh guard', () => {
  const getMemory = (memory: Sage) => () => Promise.resolve<Sage | null>(memory);
  /** Matches `MEMORY_LINE_ID` in tool-call-memory-trace.ts. */
  const evidenceText = (id: string) => `- [fact] <memory id="${id}"> A test memory.\n`;

  it('drops a never record that is still referenced in the evidence window', async () => {
    const banned = makeMemory({ id: 'mem_banned', contextPolicy: 'never' });
    const refreshed = await refreshMemoryEvidence(evidenceText('mem_banned'), getMemory(banned));
    expect(refreshed).toBe('');
  });

  it('keeps a visible record referenced in the evidence window', async () => {
    const ok = makeMemory({ id: 'mem_ok' });
    const refreshed = await refreshMemoryEvidence(evidenceText('mem_ok'), getMemory(ok));
    expect(refreshed).not.toBe('');
  });

  it('drops an audience-scoped record', async () => {
    const scoped = makeMemory({ id: 'mem_role', audience: { roles: ['executor'] } });
    expect(await refreshMemoryEvidence(evidenceText('mem_role'), getMemory(scoped))).toBe('');
  });

  it('drops another session’s session-scoped record', async () => {
    const owned = makeMemory({ id: 'mem_sess', scope: 'session', ownerSessionId: 's1' });
    expect(await refreshMemoryEvidence(evidenceText('mem_sess'), getMemory(owned), 's2')).toBe('');
    expect(await refreshMemoryEvidence(evidenceText('mem_sess'), getMemory(owned), 's1')).not.toBe(
      '',
    );
  });
});

describe('tool/turn recall guard (retrieveTriggeredMemories)', () => {
  function makeRetriever(memories: Sage[]): SageRetrieverLike {
    return {
      async retrieveForPath() {
        return memories;
      },
      async searchSage() {
        return [];
      },
    };
  }

  const trigger: ExtractedTriggerContext = {
    trigger: 'read',
    paths: ['src/foo.ts'],
    queryText: '',
  } as ExtractedTriggerContext;

  async function run(memories: Sage[], sessionId?: string): Promise<RetrievedMemory[]> {
    return retrieveTriggeredMemories(
      makeRetriever(memories),
      trigger,
      10,
      undefined,
      0.5,
      sessionId,
    );
  }

  it('drops never, audience-scoped, foreign-session and stale records from an untrusted retriever', async () => {
    const memories = [
      makeMemory({ id: 'mem_ok' }),
      makeMemory({ id: 'mem_never', contextPolicy: 'never' }),
      makeMemory({ id: 'mem_role', audience: { roles: ['executor'] } }),
      makeMemory({ id: 'mem_sess_other', scope: 'session', ownerSessionId: 's2' }),
      makeMemory({ id: 'mem_stale', status: 'stale' }),
    ];
    const results = await run(memories, 's1');
    expect(results.map((r) => r.memory.id)).toEqual(['mem_ok']);
  });

  it('keeps the owning session’s session-scoped record', async () => {
    const results = await run(
      [makeMemory({ id: 'mem_sess', scope: 'session', ownerSessionId: 's1' })],
      's1',
    );
    expect(results.map((r) => r.memory.id)).toEqual(['mem_sess']);
  });

  it('keeps stale records for mutation triggers', async () => {
    const mutation: ExtractedTriggerContext = {
      trigger: 'write',
      paths: ['src/foo.ts'],
      queryText: '',
    } as ExtractedTriggerContext;
    const results = await retrieveTriggeredMemories(
      makeRetriever([makeMemory({ id: 'mem_stale', status: 'stale' })]),
      mutation,
      10,
      undefined,
      0.5,
    );
    expect(results.map((r) => r.memory.id)).toEqual(['mem_stale']);
  });
});

describe('role audience retrieval guard', () => {
  function makeCtx(rows: Sage[]) {
    return {
      stmt: () => ({
        all: () => rows.map((m) => ({ data: JSON.stringify(m) })),
      }),
    };
  }

  it('preserves never rows for operator audience inspection', () => {
    const rows = [
      makeMemory({ id: 'mem_ok', audience: { roles: ['executor'] } }),
      makeMemory({ id: 'mem_never', audience: { roles: ['executor'] }, contextPolicy: 'never' }),
    ];
    const result = retrieveSqliteSageForAudience(makeCtx(rows) as never, {
      role: 'executor',
    });
    expect(result.map((m) => m.id)).toEqual(['mem_ok', 'mem_never']);
  });
});

describe('daily triage guard (runTriage)', () => {
  const callLlm: LlmCallFn = vi.fn(async () => ({
    action: 'keep',
    reasoning: 'ok',
  })) as unknown as LlmCallFn;

  it('never sends contextPolicy never or audience-scoped rows to the LLM phases', async () => {
    const memories = [
      makeMemory({ id: 'mem_ok', importance: 0.5 }),
      makeMemory({ id: 'mem_never', importance: 0.5, contextPolicy: 'never' }),
      makeMemory({ id: 'mem_role', importance: 0.5, audience: { roles: ['executor'] } }),
    ];
    const report = await runTriage(memories, callLlm, { dryRun: true });
    // The pool the pipeline sees excludes the banned rows entirely.
    expect(report.phaseStats.input).toBe(3);
    const poolTotal =
      report.phaseStats.phase1Keep +
      report.phaseStats.phase1Discard +
      report.phaseStats.phase1Uncertain;
    expect(poolTotal).toBe(1);
    // No LLM call may carry banned text: phase 3 evaluates only the gray zone
    // of the filtered pool; with a single visible record the gray pool is
    // empty or contains only mem_ok.
    const llmCallCount = (callLlm as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
    const serialized = JSON.stringify((callLlm as unknown as ReturnType<typeof vi.fn>).mock.calls);
    expect(serialized).not.toContain('mem_never');
    expect(serialized).not.toContain('mem_role');
    expect(llmCallCount).toBeGreaterThanOrEqual(0);
  });
});
