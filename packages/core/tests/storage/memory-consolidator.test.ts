import type { MemoryStore } from '@wrongstack/contracts/types/memory';
import type { Provider } from '@wrongstack/contracts/types/provider';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunResult } from '../../src/core/agent-types.js';
import type { Context } from '../../src/core/context.js';
import {
  type ConsolidatorSage,
  SessionMemoryConsolidator,
} from '../../src/storage/memory-consolidator.js';

const mkStore = () =>
  ({
    list: vi.fn(async () => [] as never[]),
    remember: vi.fn(async () => {}),
    forget: vi.fn(async () => 1),
  }) as never as MemoryStore & {
    list: ReturnType<typeof vi.fn>;
    remember: ReturnType<typeof vi.fn>;
    forget: ReturnType<typeof vi.fn>;
  };

/**
 * Store mock that also exposes a SAGE–shaped backend via `getBackend()`.
 * Used to prove the consolidator never routes deletions through the SAGE
 * memory deletion API either — not just the legacy `forget()` path.
 */
const mkStoreWithBackend = () => {
  const deleteSage = vi.fn(async () => {});
  const listSage = vi.fn(async () => [] as never[]);
  const store = {
    list: vi.fn(async () => [] as never[]),
    remember: vi.fn(async () => {}),
    forget: vi.fn(async () => 1),
    getBackend: vi.fn(() => ({ deleteSage, listSage })),
  };
  return {
    store: store as never as MemoryStore & Record<string, ReturnType<typeof vi.fn>>,
    deleteSage,
    listSage,
  };
};

const mkSage = () =>
  ({
    rememberSage: vi.fn(async () => ({})),
    searchSage: vi.fn(async () => [] as unknown[]),
    createCandidate: vi.fn(async () => ({})),
  }) satisfies ConsolidatorSage;

const mkProvider = (text: string): Provider =>
  ({
    complete: vi.fn(async () => ({ content: [{ type: 'text', text }], stopReason: 'end_turn' })),
  }) as never as Provider;

const ctx = (provider?: Provider): Context =>
  ({
    provider,
    model: 'haiku',
    session: { id: '2026-07-18/sess_consolidator' },
    // Default host-verified evidence so fixtures that prove promotion cite
    // something the session actually observed; tests that prove the evidence
    // gate override these with their own (or empty) evidence.
    projectRoot: '/repo',
    cwd: '/repo',
    readFiles: new Set(['/repo/src/app.ts']),
    writtenFiles: new Set(['/repo/src/app.ts']),
    sideEffects: [
      {
        toolUseId: 'tool-1',
        toolName: 'bash',
        ts: '2026-07-19T00:00:00.000Z',
        input: { command: 'bun test app' },
        outcome: 'ok: 12 passed in src/app.test.ts',
        risk: 'shell',
      },
    ],
  }) as never as Context;

/** Evidence citation kept for realism: quote-only citations no longer gate
 * promotion — the entire op.text must be extractive from observed text. */
const verifiedEvidence = { kind: 'tool_result', quote: '12 passed in src/app.test.ts' };
/** An extractive span of the default observed tool outcome. */
const extractiveClaim = 'ok: 12 passed in src/app.test.ts';

const result = (over: Partial<RunResult> = {}): RunResult =>
  ({
    status: 'done',
    // Long enough to pass buildSessionDigestText's 40-char floor so the
    // digest write fires in every test that counts SAGE writes.
    finalText: 'a meaningful session summary text that clears the digest length floor',
    iterations: 5,
    ...over,
  }) as RunResult;

let store: ReturnType<typeof mkStore>;
beforeEach(() => {
  store = mkStore();
});
afterEach(() => vi.restoreAllMocks());

describe('SessionMemoryConsolidator early returns', () => {
  it('skips non-done sessions', async () => {
    const c = new SessionMemoryConsolidator({ memoryStore: store });
    await c.afterRun(ctx(mkProvider('{}')), result({ status: 'failed' }));
    expect(store.list).not.toHaveBeenCalled();
  });

  it('skips sessions with trivial final text', async () => {
    const c = new SessionMemoryConsolidator({ memoryStore: store });
    await c.afterRun(ctx(mkProvider('{}')), result({ finalText: 'short' }));
    expect(store.list).not.toHaveBeenCalled();
  });

  it('skips sessions below the iteration floor', async () => {
    const c = new SessionMemoryConsolidator({ memoryStore: store, minIterations: 5 });
    await c.afterRun(ctx(mkProvider('{}')), result({ iterations: 2 }));
    expect(store.list).not.toHaveBeenCalled();
  });

  it('skips when there is no provider', async () => {
    const c = new SessionMemoryConsolidator({ memoryStore: store });
    await c.afterRun(ctx(undefined), result());
    expect(store.list).not.toHaveBeenCalled();
  });

  it('skips when the provider has no complete method', async () => {
    const c = new SessionMemoryConsolidator({ memoryStore: store });
    await c.afterRun(ctx({} as Provider), result());
    expect(store.list).not.toHaveBeenCalled();
  });
});

describe('SessionMemoryConsolidator operations', () => {
  it('applies add operations and logs a summary', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    store.list.mockResolvedValue([
      { scope: 'project-memory', text: 'old fact', ts: '2026-01-01T00:00:00Z' },
    ] as never);
    const ops = {
      operations: [
        {
          action: 'add',
          text: 'ok: 12 passed in src/app.test.ts',
          type: 'fact',
          priority: 'high',
          tags: ['x'],
          evidence: verifiedEvidence,
        },
        {
          action: 'add',
          text: 'ok: 0 errors in src/app.ts',
          type: 'convention',
          evidence: verifiedEvidence,
        },
      ],
    };
    const richCtx = {
      ...ctx(),
      sideEffects: [
        {
          toolUseId: 'tool-1',
          toolName: 'bash',
          ts: '2026-07-19T00:00:00.000Z',
          input: { command: 'bun test app && bun run lint' },
          outcome: 'ok: 12 passed in src/app.test.ts; ok: 0 errors in src/app.ts',
          risk: 'shell',
        },
      ],
    } as never as Context;
    const c = new SessionMemoryConsolidator({
      memoryStore: store,
      provider: mkProvider(JSON.stringify(ops)),
    });
    c.afterRun(richCtx, result());
    // Consolidation is fire-and-forget — wait for the background IIFE to settle.
    await vi.waitFor(() => {
      expect(store.remember).toHaveBeenCalledTimes(2);
    });
    expect(store.remember).toHaveBeenCalledWith(
      'ok: 12 passed in src/app.test.ts',
      undefined,
      expect.objectContaining({ type: 'fact' }),
    );
    expect(store.remember).toHaveBeenCalledWith(
      'ok: 0 errors in src/app.ts',
      undefined,
      expect.objectContaining({ type: 'convention' }),
    );
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('2 added'));
  });

  it('uses SAGE search for dedup context when the legacy store has no list method', async () => {
    const Sage = mkSage();
    Sage.searchSage.mockResolvedValue([
      { text: 'existing super fact', scope: 'project', createdAt: '2026-01-01T00:00:00Z' },
      { text: 'private user preference', scope: 'user', createdAt: '2026-01-02T00:00:00Z' },
    ]);
    const sqliteShapedStore = {} as MemoryStore;
    const provider = mkProvider(
      JSON.stringify({
        operations: [{ action: 'add', text: extractiveClaim, evidence: verifiedEvidence }],
      }),
    );
    const c = new SessionMemoryConsolidator({
      memoryStore: sqliteShapedStore,
      Sage,
      provider,
    });

    c.afterRun(ctx(), result());

    await vi.waitFor(() => {
      // The verified fact is promoted and the short-lived digest is written
      // (separate write), so the SAGE write surface sees two calls.
      expect(Sage.rememberSage).toHaveBeenCalledTimes(2);
    });
    expect(Sage.rememberSage).toHaveBeenCalledWith(
      expect.objectContaining({ text: extractiveClaim, persistence: 'long_lived' }),
    );
    expect(Sage.searchSage).toHaveBeenCalledWith('', {
      limit: 15,
      scope: 'project',
      includeStatuses: ['active'],
    });
    const complete = provider.complete as ReturnType<typeof vi.fn>;
    const prompt = complete.mock.calls[0]?.[0].system[0].text as string;
    expect(prompt).toContain('existing super fact');
    expect(prompt).not.toContain('private user preference');
  });

  it('filters non-project records returned by SAGE list', async () => {
    const Sage = {
      rememberSage: vi.fn(async () => ({})),
      listSage: vi.fn(async () => [
        { text: 'project convention', scope: 'project', updatedAt: '2026-01-02T00:00:00Z' },
        { text: 'private user preference', scope: 'user', updatedAt: '2026-01-03T00:00:00Z' },
      ]),
      createCandidate: vi.fn(async () => ({})),
    } satisfies ConsolidatorSage;
    const provider = mkProvider(
      JSON.stringify({
        operations: [{ action: 'add', text: extractiveClaim, evidence: verifiedEvidence }],
      }),
    );
    const c = new SessionMemoryConsolidator({
      memoryStore: {} as MemoryStore,
      Sage,
      provider,
    });

    c.afterRun(ctx(), result());

    await vi.waitFor(() => {
      expect(Sage.rememberSage).toHaveBeenCalledTimes(2);
    });
    expect(Sage.rememberSage).toHaveBeenCalledWith(
      expect.objectContaining({ text: extractiveClaim, persistence: 'long_lived' }),
    );
    expect(Sage.listSage).toHaveBeenCalledWith(['active']);
    const complete = provider.complete as ReturnType<typeof vi.fn>;
    const prompt = complete.mock.calls[0]?.[0].system[0].text as string;
    expect(prompt).toContain('project convention');
    expect(prompt).not.toContain('private user preference');
  });

  it('maps legacy kinds and priorities through review filing, then continues after a rejected candidate', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const Sage = mkSage();
    // Ops cite no host-verified evidence, so they are weak suggestions and
    // must be routed to the review queue (createCandidate), not promoted.
    Sage.createCandidate
      .mockRejectedValueOnce(new Error('rejected item'))
      .mockResolvedValueOnce({});
    const ops = {
      operations: [
        { action: 'add', text: 'reference that fails', type: 'reference', priority: 'critical' },
        { action: 'add', text: 'valid decision', type: 'decision', priority: 'high' },
      ],
    };
    const c = new SessionMemoryConsolidator({
      memoryStore: {} as MemoryStore,
      Sage,
      provider: mkProvider(JSON.stringify(ops)),
    });

    c.afterRun(ctx(), result());

    await vi.waitFor(() => {
      expect(Sage.createCandidate).toHaveBeenCalledTimes(2);
    });
    expect(Sage.createCandidate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        kind: 'file_note',
        importance: 0.95,
        reviewReason: 'unverified_evidence',
        tags: ['needs_review'],
      }),
    );
    expect(Sage.createCandidate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        kind: 'decision',
        importance: 0.8,
        sources: [{ type: 'session', sessionId: '2026-07-18/sess_consolidator' }],
      }),
    );
    // Neither weak suggestion reached the promotion surface.
    expect(Sage.rememberSage).toHaveBeenCalledTimes(1); // digest only
    expect(Sage.rememberSage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'session_digest', persistence: 'short_lived' }),
    );
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('0 added'));
    // The rejected candidate's filing throws inside the per-op catch and is
    // not counted; the second candidate is still filed, proving continuation.
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('1 filed for review'));
  });

  it('continues after a malformed operation and preserves session provenance', async () => {
    const Sage = mkSage();
    const provider = mkProvider(
      JSON.stringify({
        operations: [null, { action: 'add', text: 'valid session-derived fact' }],
      }),
    );
    const c = new SessionMemoryConsolidator({
      memoryStore: {} as MemoryStore,
      Sage,
      provider,
    });

    c.afterRun(ctx(), result());

    await vi.waitFor(() => {
      expect(Sage.createCandidate).toHaveBeenCalledTimes(1);
    });
    expect(Sage.createCandidate).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'valid session-derived fact',
        sources: [{ type: 'session', sessionId: '2026-07-18/sess_consolidator' }],
        reviewReason: 'unverified_evidence',
      }),
    );
    expect(Sage.rememberSage).toHaveBeenCalledTimes(1); // digest only
  });

  it('persists extractive long-lived memory with actual matched provenance before afterRun returns', async () => {
    const Sage = mkSage();
    const observedOutcome = 'exit 0: buildProject validated, 12 passed in build check';
    const provider = mkProvider(
      JSON.stringify({
        operations: [
          {
            action: 'add',
            // Must be ENTIRELY extractive from the observed tool outcome —
            // model-invented phrasing (or a completed todo) is not evidence.
            text: observedOutcome,
            type: 'command_note',
            priority: 'high',
            confidence: 0.91,
            tags: ['build', 'test'],
            evidence: { kind: 'tool_result', quote: 'exit 0' },
          },
        ],
      }),
    );
    const evidenceCtx = {
      ...ctx(),
      projectRoot: '/repo',
      cwd: '/repo',
      readFiles: new Set(['/repo/src/build.ts']),
      writtenFiles: new Set(['/repo/src/build.ts']),
      sideEffects: [
        {
          toolUseId: 'tool-1',
          toolName: 'bash',
          ts: '2026-07-19T00:00:00.000Z',
          input: { command: 'pnpm test build' },
          outcome: observedOutcome,
          risk: 'shell',
        },
      ],
      todos: [{ id: 't1', content: 'Verify focused build tests', status: 'completed' }],
      currentKanbanBoardId: 'board-1',
      currentKanbanTaskId: 'task-1',
    } as never as Context;
    const c = new SessionMemoryConsolidator({
      memoryStore: {} as MemoryStore,
      Sage,
      provider,
    });

    await c.afterRun(evidenceCtx, result({ iterations: 1 }));

    expect(Sage.rememberSage).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'command_note',
        persistence: 'long_lived',
        confidence: 0.91,
        // Actual matched provenance: the tool call + session + excerpt hash.
        // Model-invented anchors are NOT persisted as provenance.
        sources: [
          {
            type: 'tool_result',
            sessionId: '2026-07-18/sess_consolidator',
            toolUseId: 'tool-1',
            excerptHash: expect.any(String),
          },
        ],
      }),
    );
    const complete = provider.complete as ReturnType<typeof vi.fn>;
    const prompt = complete.mock.calls[0]?.[0].system[0].text as string;
    expect(prompt).toContain('src/build.ts');
    expect(prompt).toContain('pnpm test build');
    expect(prompt).toContain('task-1');
  });

  it('ignores edit/delete ops entirely — add-only contract (regression: mass deletion)', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    // Even a well-formed delete/edit batch must never reach forget() or any
    // other mutation path — the consolidator no longer has deletion authority.
    const ops = {
      operations: [
        { action: 'delete', query: 'gone' },
        { action: 'edit', query: 'old', text: 'updated fact', type: 'fact' },
      ],
    };
    const c = new SessionMemoryConsolidator({
      memoryStore: store,
      provider: mkProvider(JSON.stringify(ops)),
    });
    c.afterRun(ctx(), result());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(store.forget).not.toHaveBeenCalled();
    expect(store.remember).not.toHaveBeenCalled();
    expect(stderr).not.toHaveBeenCalled();
  });

  it('never routes deletions through the SAGE backend either (regression: mass deletion)', async () => {
    // A future reintroduction of destructive routing could bypass forget()
    // by calling getBackend().deleteSage() — this test locks that path
    // out too, so the add-only contract holds regardless of which deletion
    // surface a regression tries to use.
    const { store: backendStore, deleteSage, listSage } = mkStoreWithBackend();
    const ops = {
      operations: [
        { action: 'delete', query: 'gone' },
        { action: 'edit', query: 'old', text: 'updated fact' },
        { action: 'add', text: extractiveClaim, evidence: verifiedEvidence },
      ],
    };
    const c = new SessionMemoryConsolidator({
      memoryStore: backendStore,
      provider: mkProvider(JSON.stringify(ops)),
    });
    c.afterRun(ctx(), result());
    await vi.waitFor(() => {
      expect(
        (backendStore as { remember: ReturnType<typeof vi.fn> }).remember,
      ).toHaveBeenCalledTimes(1);
    });
    expect(deleteSage).not.toHaveBeenCalled();
    expect(listSage).not.toHaveBeenCalled();
    expect((backendStore as { forget: ReturnType<typeof vi.fn> }).forget).not.toHaveBeenCalled();
  });

  it('applies only the add ops from a mixed batch', async () => {
    const ops = {
      operations: [
        { action: 'add', text: extractiveClaim, type: 'fact', evidence: verifiedEvidence },
        { action: 'delete', query: 'gone' },
        { action: 'edit', query: 'old', text: 'updated fact' },
      ],
    };
    const c = new SessionMemoryConsolidator({
      memoryStore: store,
      provider: mkProvider(JSON.stringify(ops)),
    });
    c.afterRun(ctx(), result());
    await vi.waitFor(() => {
      expect(store.remember).toHaveBeenCalledTimes(1);
    });
    expect(store.remember).toHaveBeenCalledWith(extractiveClaim, undefined, expect.any(Object));
    expect(store.forget).not.toHaveBeenCalled();
  });

  it('wraps JSON in surrounding prose and still extracts it', async () => {
    const text =
      'Here is the result:\n{"operations":[{"action":"add","text":"ok: 12 passed in src/app.test.ts","evidence":{"kind":"tool_result","quote":"12 passed in src/app.test.ts"}}]}\nDone.';
    const c = new SessionMemoryConsolidator({ memoryStore: store, provider: mkProvider(text) });
    c.afterRun(ctx(), result());
    await vi.waitFor(() => {
      expect(store.remember).toHaveBeenCalledWith(
        'ok: 12 passed in src/app.test.ts',
        undefined,
        expect.any(Object),
      );
    });
  });

  it('ignores add operations with missing text without logging', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const ops = {
      operations: [
        { action: 'add' }, // no text
        { action: 'add', text: '   ' }, // blank text
      ],
    };
    const c = new SessionMemoryConsolidator({
      memoryStore: store,
      provider: mkProvider(JSON.stringify(ops)),
    });
    c.afterRun(ctx(), result());
    // Give the fire-and-forget IIFE time to settle, then verify nothing was written.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(store.remember).not.toHaveBeenCalled();
    expect(stderr).not.toHaveBeenCalled();
  });

  it('returns when the model produces no text', async () => {
    const c = new SessionMemoryConsolidator({ memoryStore: store, provider: mkProvider('   ') });
    c.afterRun(ctx(), result());
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(store.remember).not.toHaveBeenCalled();
  });

  it('returns when there is no JSON object in the response', async () => {
    const c = new SessionMemoryConsolidator({
      memoryStore: store,
      provider: mkProvider('no json here'),
    });
    c.afterRun(ctx(), result());
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(store.remember).not.toHaveBeenCalled();
  });

  it('returns when operations is empty or not an array', async () => {
    const c1 = new SessionMemoryConsolidator({
      memoryStore: store,
      provider: mkProvider('{"operations":[]}'),
    });
    c1.afterRun(ctx(), result());
    const c2 = new SessionMemoryConsolidator({
      memoryStore: store,
      provider: mkProvider('{"operations":"nope"}'),
    });
    c2.afterRun(ctx(), result());
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(store.remember).not.toHaveBeenCalled();
  });

  it('swallows a malformed-JSON parse error', async () => {
    const c = new SessionMemoryConsolidator({
      memoryStore: store,
      provider: mkProvider('{ not valid json }'),
    });
    c.afterRun(ctx(), result());
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(store.remember).not.toHaveBeenCalled();
  });

  it('swallows a provider failure', async () => {
    const provider = {
      complete: vi.fn(async () => {
        throw new Error('llm down');
      }),
    } as never as Provider;
    const c = new SessionMemoryConsolidator({ memoryStore: store, provider });
    c.afterRun(ctx(), result());
    await new Promise((resolve) => setTimeout(resolve, 10));
    // No throw = pass. No memory was touched.
    expect(store.remember).not.toHaveBeenCalled();
  });

  // ── End-to-end add-only contract ─────────────────────────────────────
  // Walks the full consolidator flow as one observable scenario: the LLM
  // emits a mixed batch of add/edit/delete ops, and only adds are applied.
  // Verifies that NO destructive surface (forget, deleteSage) is
  // ever touched — regardless of what the LLM returns. This is the
  // consolidator-side mirror of the propose→resolve deletion contract test.
  it('end-to-end: consolidator applies only adds and never touches any deletion surface', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const { store: backendStore, deleteSage, listSage } = mkStoreWithBackend();

    // The LLM "helpfully" returns a full add/edit/delete batch — including
    // an edit that matches existing memory and a delete targeting real text.
    (backendStore as { list: ReturnType<typeof vi.fn> }).list.mockResolvedValue([
      { scope: 'project-memory', text: 'old fact that should survive', ts: '2026-01-01T00:00:00Z' },
      { scope: 'project-memory', text: 'another fact', ts: '2026-01-01T00:00:00Z' },
    ] as never);

    const ops = {
      operations: [
        {
          action: 'add',
          text: 'ok: 12 passed in src/app.test.ts',
          type: 'convention',
          priority: 'high',
          tags: ['test'],
          evidence: verifiedEvidence,
        },
        { action: 'edit', query: 'old fact', text: 'this edit should be ignored', type: 'fact' },
        { action: 'delete', query: 'another fact' },
        {
          action: 'add',
          text: 'ok: 0 errors in src/app.ts',
          type: 'decision',
          evidence: verifiedEvidence,
        },
        { action: 'delete', query: 'old fact that should survive' },
      ],
    };

    const c = new SessionMemoryConsolidator({
      memoryStore: backendStore,
      provider: mkProvider(JSON.stringify(ops)),
    });
    const richCtx = {
      ...ctx(),
      sideEffects: [
        {
          toolUseId: 'tool-1',
          toolName: 'bash',
          ts: '2026-07-19T00:00:00.000Z',
          input: { command: 'bun test app && bun run lint' },
          outcome: 'ok: 12 passed in src/app.test.ts; ok: 0 errors in src/app.ts',
          risk: 'shell',
        },
      ],
    } as never as Context;
    c.afterRun(richCtx, result());

    // Wait for the background IIFE to settle.
    await vi.waitFor(() => {
      expect(
        (backendStore as { remember: ReturnType<typeof vi.fn> }).remember,
      ).toHaveBeenCalledTimes(2);
    });

    // 1. Only the two add ops reached store.remember()
    const remember = (backendStore as { remember: ReturnType<typeof vi.fn> }).remember;
    expect(remember).toHaveBeenCalledWith(
      'ok: 12 passed in src/app.test.ts',
      undefined,
      expect.objectContaining({ type: 'convention' }),
    );
    expect(remember).toHaveBeenCalledWith(
      'ok: 0 errors in src/app.ts',
      undefined,
      expect.objectContaining({ type: 'decision' }),
    );

    // 2. NO deletion surface was ever called — the core invariant
    expect((backendStore as { forget: ReturnType<typeof vi.fn> }).forget).not.toHaveBeenCalled();
    expect(deleteSage).not.toHaveBeenCalled();
    expect(listSage).not.toHaveBeenCalled();

    // 3. The summary log mentions only adds — no edits, no deletions
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('2 added'));
    expect(stderr).not.toHaveBeenCalledWith(expect.stringContaining('deleted'));
    expect(stderr).not.toHaveBeenCalledWith(expect.stringContaining('edited'));
  });

  it('consolidates via oneShotOrchestrator even when no direct provider is supplied', async () => {
    const oneShotOrchestrator = {
      call: vi.fn(async () => ({
        text: JSON.stringify({
          operations: [
            {
              action: 'add',
              text: 'ok: 12 passed in src/app.test.ts',
              type: 'fact',
              evidence: verifiedEvidence,
            },
          ],
        }),
      })),
    };
    const c = new SessionMemoryConsolidator({
      memoryStore: store,
      oneShotOrchestrator: oneShotOrchestrator as never,
    });

    await c.afterRun(ctx(), result());

    expect(oneShotOrchestrator.call).toHaveBeenCalledTimes(1);
    expect(store.remember).toHaveBeenCalledWith(
      'ok: 12 passed in src/app.test.ts',
      undefined,
      expect.objectContaining({ type: 'fact' }),
    );
  });
});
