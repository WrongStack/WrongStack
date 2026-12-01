import type { MemoryStore } from '@wrongstack/contracts/types/memory';
import type { Provider } from '@wrongstack/contracts/types/provider';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunResult } from '../../src/core/agent-types.js';
import type { Context } from '../../src/core/context.js';
import {
  type ConsolidatorSage,
  SessionMemoryConsolidator,
} from '../../src/storage/memory-consolidator.js';

const mkSage = () =>
  ({
    rememberSage: vi.fn(async (_input: unknown) => ({})),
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
    // Default host-verified evidence: the session read/wrote src/app.ts and
    // ran `bun test app`. Evidence-gate tests override with their own inputs.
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

const verifiedEvidence = { kind: 'tool_result', quote: '12 passed in src/app.test.ts' };

const result = (over: Partial<RunResult> = {}): RunResult =>
  ({
    status: 'done',
    // Long enough to pass buildSessionDigestText's 40-char floor so the
    // digest write fires in every test that counts SAGE writes.
    finalText: 'a meaningful session summary text that clears the digest length floor',
    iterations: 5,
    ...over,
  }) as RunResult;

let store: MemoryStore;
beforeEach(() => {
  store = {
    list: vi.fn(async () => [] as never[]),
    remember: vi.fn(async () => {}),
    forget: vi.fn(async () => 1),
  } as never as MemoryStore;
});
afterEach(() => vi.restoreAllMocks());

describe('SessionMemoryConsolidator evidence gate', () => {
  it('files a fact with invented (unverified) paths for review instead of promoting it', async () => {
    const Sage = mkSage();
    const provider = mkProvider(
      JSON.stringify({
        operations: [
          {
            action: 'add',
            text: 'fact citing a path the session never touched',
            type: 'fact',
            anchors: [{ type: 'file', path: 'src/invented/never-seen.ts' }],
          },
        ],
      }),
    );
    const c = new SessionMemoryConsolidator({
      memoryStore: {} as MemoryStore,
      Sage,
      provider,
    });

    await c.afterRun(ctx(), result());

    await vi.waitFor(() => {
      expect(Sage.createCandidate).toHaveBeenCalledTimes(1);
    });
    expect(Sage.createCandidate).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'fact citing a path the session never touched',
        reviewReason: 'unverified_evidence',

        tags: ['needs_review'],
      }),
    );
    // Promotion surface never saw the unverified fact.
    const promoted = Sage.rememberSage.mock.calls.filter(
      (call) => (call[0] as { kind?: string }).kind !== 'session_digest',
    );
    expect(promoted).toHaveLength(0);
  });

  it('caps review-filing confidence at 0.5 even when the model claims high confidence', async () => {
    const Sage = mkSage();
    const provider = mkProvider(
      JSON.stringify({
        operations: [
          {
            action: 'add',
            text: 'unverified but loudly confident fact',
            confidence: 0.95,
            anchors: [{ type: 'file', path: 'src/invented.ts' }],
          },
        ],
      }),
    );
    const c = new SessionMemoryConsolidator({
      memoryStore: {} as MemoryStore,
      Sage,
      provider,
    });

    await c.afterRun(ctx(), result());

    await vi.waitFor(() => {
      expect(Sage.createCandidate).toHaveBeenCalledTimes(1);
    });
    expect(Sage.createCandidate).toHaveBeenCalledWith(
      expect.objectContaining({ confidence: 0.5, tags: ['needs_review'] }),
    );
  });

  it('verifies facts whose entire text is extractive from an observed outcome and promotes them with actual provenance', async () => {
    const Sage = mkSage();
    const provider = mkProvider(
      JSON.stringify({
        operations: [
          {
            action: 'add',
            // ENTIRE text is an extractive span of the observed tool outcome.
            text: 'ok: 12 passed in src/app.test.ts',
            type: 'command_note',
            evidence: verifiedEvidence,
          },
        ],
      }),
    );
    const c = new SessionMemoryConsolidator({
      memoryStore: {} as MemoryStore,
      Sage,
      provider,
    });

    await c.afterRun(ctx(), result());

    await vi.waitFor(() => {
      expect(Sage.createCandidate).not.toHaveBeenCalled();
    });
    expect(Sage.rememberSage).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'ok: 12 passed in src/app.test.ts',
        persistence: 'long_lived',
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
  });

  it('files an interpretive claim for review even when its evidence quote matches observed text', async () => {
    const Sage = mkSage();
    const provider = mkProvider(
      JSON.stringify({
        operations: [
          {
            action: 'add',
            // The quote is genuine host-observed text, but the CLAIM is the
            // model's own interpretation — quoting evidence does not verify it.
            text: 'another fact',
            type: 'fact',
            evidence: { kind: 'tool_result', quote: '12 passed in src/app.test.ts' },
          },
        ],
      }),
    );
    const c = new SessionMemoryConsolidator({
      memoryStore: {} as MemoryStore,
      Sage,
      provider,
    });

    await c.afterRun(ctx(), result());

    await vi.waitFor(() => {
      expect(Sage.createCandidate).toHaveBeenCalledTimes(1);
    });
    expect(Sage.createCandidate).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'another fact', reviewReason: 'unverified_evidence' }),
    );
    const promoted = Sage.rememberSage.mock.calls.filter(
      (call) => (call[0] as { kind?: string }).kind !== 'session_digest',
    );
    expect(promoted).toHaveLength(0);
  });

  it('rejects a case-altered claim (code conflation is case-insensitive only in the attacker’s favor)', async () => {
    const Sage = mkSage();
    const provider = mkProvider(
      JSON.stringify({
        operations: [
          {
            action: 'add',
            text: 'OK: 12 PASSED IN SRC/APP.TEST.TS',
            type: 'fact',
            evidence: verifiedEvidence,
          },
        ],
      }),
    );
    const c = new SessionMemoryConsolidator({
      memoryStore: {} as MemoryStore,
      Sage,
      provider,
    });

    await c.afterRun(ctx(), result());

    await vi.waitFor(() => {
      expect(Sage.createCandidate).toHaveBeenCalledTimes(1);
    });
    const promoted = Sage.rememberSage.mock.calls.filter(
      (call) => (call[0] as { kind?: string }).kind !== 'session_digest',
    );
    expect(promoted).toHaveLength(0);
  });

  it('rejects a completed todo as proof', async () => {
    const Sage = mkSage();
    const provider = mkProvider(
      JSON.stringify({
        operations: [{ action: 'add', text: 'Verify focused build tests', type: 'fact' }],
      }),
    );
    const todoCtx = {
      ...ctx(),
      todos: [{ id: 't1', content: 'Verify focused build tests', status: 'completed' }],
    } as never as Context;
    const c = new SessionMemoryConsolidator({
      memoryStore: {} as MemoryStore,
      Sage,
      provider,
    });

    await c.afterRun(todoCtx, result());

    await vi.waitFor(() => {
      expect(Sage.createCandidate).toHaveBeenCalledTimes(1);
    });
    const promoted = Sage.rememberSage.mock.calls.filter(
      (call) => (call[0] as { kind?: string }).kind !== 'session_digest',
    );
    expect(promoted).toHaveLength(0);
  });

  it('promotes a fact extractive from actual user-authored text with explicit user provenance', async () => {
    const Sage = mkSage();
    const provider = mkProvider(
      JSON.stringify({
        operations: [{ action: 'add', text: 'we always deploy through wrangler', type: 'fact' }],
      }),
    );
    const userCtx = {
      ...ctx(),
      messages: [
        {
          role: 'user',
          origin: 'user_input',
          content: [{ type: 'text', text: 'remember: we always deploy through wrangler' }],
        },
      ],
    } as never as Context;
    const c = new SessionMemoryConsolidator({
      memoryStore: {} as MemoryStore,
      Sage,
      provider,
    });

    await c.afterRun(userCtx, result());

    await vi.waitFor(() => {
      expect(Sage.rememberSage).toHaveBeenCalledTimes(2); // digest + promotion
    });
    expect(Sage.rememberSage).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'we always deploy through wrangler',
        persistence: 'long_lived',
        sources: [{ type: 'user', sessionId: '2026-07-18/sess_consolidator' }],
      }),
    );
  });

  it('rejects a too-short claim even if it is extractive from observed text', async () => {
    const Sage = mkSage();
    const provider = mkProvider(
      JSON.stringify({
        operations: [
          {
            action: 'add',
            text: '12 passed',
            type: 'fact',
            evidence: verifiedEvidence,
          },
        ],
      }),
    );
    const c = new SessionMemoryConsolidator({
      memoryStore: {} as MemoryStore,
      Sage,
      provider,
    });

    await c.afterRun(ctx(), result());

    await vi.waitFor(() => {
      expect(Sage.createCandidate).toHaveBeenCalledTimes(1);
    });
    const promoted = Sage.rememberSage.mock.calls.filter(
      (call) => (call[0] as { kind?: string }).kind !== 'session_digest',
    );
    expect(promoted).toHaveLength(0);
  });

  it('drops weak suggestions safely at the legacy MemoryStore boundary (no review surface)', async () => {
    const provider = mkProvider(
      JSON.stringify({
        operations: [{ action: 'add', text: 'unverified legacy fact' }],
      }),
    );
    const c = new SessionMemoryConsolidator({ memoryStore: store, provider });

    await c.afterRun(ctx(), result());
    await new Promise((resolve) => setTimeout(resolve, 10));

    // Legacy boundary has no review filing: the weak suggestion is dropped,
    // never promoted unchecked.
    expect(store.remember).not.toHaveBeenCalled();
  });
});

describe('SessionMemoryConsolidator digest separation', () => {
  it('writes the short-lived digest even when the model returns no operations', async () => {
    const Sage = mkSage();
    const c = new SessionMemoryConsolidator({
      memoryStore: {} as MemoryStore,
      Sage,
      provider: mkProvider('{"operations":[]}'),
    });

    await c.afterRun(ctx(), result());

    await vi.waitFor(() => {
      expect(Sage.rememberSage).toHaveBeenCalledTimes(1);
    });
    expect(Sage.rememberSage).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'session_digest',
        scope: 'session',
        persistence: 'short_lived',
        ownerSessionId: '2026-07-18/sess_consolidator',
        expiresAt: expect.any(String),
      }),
    );
    expect(Sage.createCandidate).not.toHaveBeenCalled();
  });

  it('writes the digest even when the provider fails entirely', async () => {
    const Sage = mkSage();
    const provider = {
      complete: vi.fn(async () => {
        throw new Error('llm down');
      }),
    } as never as Provider;
    const c = new SessionMemoryConsolidator({
      memoryStore: {} as MemoryStore,
      Sage,
      provider,
    });

    await c.afterRun(ctx(), result());

    await vi.waitFor(() => {
      expect(Sage.rememberSage).toHaveBeenCalledTimes(1);
    });
    expect(Sage.rememberSage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'session_digest', persistence: 'short_lived' }),
    );
  });
});

describe('SessionMemoryConsolidator prompt visibility', () => {
  it('filters contextPolicy, audience-scoped, and foreign-session records out of the prompt', async () => {
    const Sage = {
      rememberSage: vi.fn(async () => ({})),
      listSage: vi.fn(async () => [
        { text: 'never-context secret note', scope: 'project', contextPolicy: 'never' },
        { text: 'audience-scoped note', scope: 'project', audience: { roles: ['reviewer'] } },
        {
          text: 'another session private note',
          scope: 'project',
          ownerSessionId: '2026-07-18/sess_other',
        },
        {
          text: 'own session note',
          scope: 'project',
          ownerSessionId: '2026-07-18/sess_consolidator',
        },
        { text: 'plain project fact', scope: 'project' },
      ]),
      createCandidate: vi.fn(async () => ({})),
    } satisfies ConsolidatorSage;
    const provider = mkProvider(
      JSON.stringify({
        operations: [
          { action: 'add', text: 'ok: 12 passed in src/app.test.ts', evidence: verifiedEvidence },
        ],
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
    const complete = provider.complete as ReturnType<typeof vi.fn>;
    const prompt = complete.mock.calls[0]?.[0].system[0].text as string;
    expect(prompt).toContain('plain project fact');
    expect(prompt).toContain('own session note');
    expect(prompt).not.toContain('never-context secret note');
    expect(prompt).not.toContain('audience-scoped note');
    expect(prompt).not.toContain('another session private note');
  });
});
