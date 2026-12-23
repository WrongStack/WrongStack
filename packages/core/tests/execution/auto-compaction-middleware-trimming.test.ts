import { EventBus } from '@wrongstack/contracts/kernel/events';
import type { Compactor } from '@wrongstack/contracts/types/compactor';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Context } from '../../src/core/context.js';
import { AutoCompactionMiddleware } from '../../src/execution/auto-compaction-middleware.js';
import {
  markStaleCompactionReport,
  stampCompactionReport,
} from '../../src/execution/compaction-result-state.js';
import type { SessionEventBridge } from '../../src/storage/session-event-bridge.js';
import {
  mockCompactor,
  mockContext,
  simpleEstimator,
} from './auto-compaction-middleware-fixture.js';

describe('AutoCompactionMiddleware', () => {
  let compactor: ReturnType<typeof mockCompactor>;

  beforeEach(() => {
    compactor = mockCompactor();
  });

  it('emergency-trims (instead of throwing) when compaction leaves trimmable content above hard', async () => {
    // A no-op compactor that never shrinks ctx.messages — the classic "preserveK
    // protects a single oversized message" case that used to throw
    // AGENT_CONTEXT_OVERFLOW. With the last-resort emergency trim, the middleware
    // must instead truncate the content until it fits, and continue the chain.
    const bigMsg = { role: 'user', content: [{ type: 'text', text: 'x'.repeat(400_000) }] };
    const messages: any[] = [bigMsg];
    const noopCompactor: Compactor = {
      async compact() {
        // Report the real full-request size so `stillHard` is genuinely true.
        return {
          before: 114_000,
          after: 114_000,
          fullRequestTokensBefore: 114_000,
          fullRequestTokensAfter: 114_000,
          reductions: [],
        };
      },
    };
    const events = new EventBus();
    const trims: Array<{ trimmedBlocks: number; withinBudget: boolean; load: number }> = [];
    const failures: unknown[] = [];
    events.on('compaction.emergency_trim', (p) =>
      trims.push({ trimmedBlocks: p.trimmedBlocks, withinBudget: p.withinBudget, load: p.load }),
    );
    events.on('compaction.failed', (p) => failures.push(p));

    const ctx = {
      messages,
      todos: [],
      readFiles: new Set(),
      fileMtimes: new Map(),
      systemPrompt: [],
      provider: { id: 'test', capabilities: { maxContext: 20_000 } } as any,
      session: { id: 's1' } as any,
      signal: new AbortController().signal,
      tokenCounter: {} as any,
      cwd: '/tmp',
      projectRoot: '/tmp',
      model: 'test',
      tools: [],
      meta: {},
      clearFileTracking: () => {},
      state: {
        replaceMessages(next: any[]) {
          messages.length = 0;
          messages.push(...next);
        },
      },
    } as never as Context;

    // Default estimator (undefined) → the middleware measures ctx.messages itself.
    const mw = new AutoCompactionMiddleware(
      noopCompactor,
      20_000,
      undefined,
      {
        warn: 0.5,
        soft: 0.75,
        hard: 0.9,
      },
      { events },
    );

    let ran = false;
    await mw.handler()(ctx, async (c) => {
      ran = true;
      return c;
    });

    expect(ran).toBe(true); // chain advanced — NO throw
    expect(failures).toHaveLength(0);
    expect(trims).toHaveLength(1);
    expect(trims[0]?.withinBudget).toBe(true);
    expect(trims[0]?.load).toBeLessThan(0.9); // now under the hard line
  });

  it('target-trims toward policy targetLoad even below hard threshold', async () => {
    const bigMsg = { role: 'user', content: [{ type: 'text', text: 'x'.repeat(120_000) }] };
    const messages: any[] = [bigMsg];
    const noopCompactor: Compactor = {
      async compact() {
        return {
          before: 34_000,
          after: 34_000,
          fullRequestTokensBefore: 34_000,
          fullRequestTokensAfter: 34_000,
          reductions: [],
        };
      },
    };
    const events = new EventBus();
    const targetTrims: Array<{ targetLoad: number; load: number; withinBudget: boolean }> = [];
    const emergencyTrims: unknown[] = [];
    events.on('compaction.target_trim', (p) =>
      targetTrims.push({ targetLoad: p.targetLoad, load: p.load, withinBudget: p.withinBudget }),
    );
    events.on('compaction.emergency_trim', (p) => emergencyTrims.push(p));

    const ctx = {
      messages,
      todos: [],
      readFiles: new Set(),
      fileMtimes: new Map(),
      systemPrompt: [],
      provider: { id: 'test', capabilities: { maxContext: 100_000 } } as any,
      session: { id: 's1' } as any,
      signal: new AbortController().signal,
      tokenCounter: {} as any,
      cwd: '/tmp',
      projectRoot: '/tmp',
      model: 'test',
      tools: [],
      meta: {},
      clearFileTracking: () => {},
      state: {
        replaceMessages(next: any[]) {
          messages.length = 0;
          messages.push(...next);
        },
      },
    } as never as Context;

    const mw = new AutoCompactionMiddleware(
      noopCompactor,
      100_000,
      undefined,
      { warn: 0.3, soft: 0.6, hard: 0.9 },
      {
        events,
        policyProvider: () => ({
          thresholds: { warn: 0.3, soft: 0.6, hard: 0.9 },
          aggressiveOn: 'soft',
          targetLoad: 0.35,
        }),
      },
    );

    await mw.handler()(ctx, async (c) => c);

    expect(targetTrims).toHaveLength(1);
    expect(targetTrims[0]?.targetLoad).toBe(0.35);
    expect(targetTrims[0]?.withinBudget).toBe(true);
    expect(targetTrims[0]?.load).toBeLessThan(0.9);
    expect(emergencyTrims).toHaveLength(0);
  });

  it('can continue when hard compaction remains above the hard threshold if configured', async () => {
    const stuckCompactor: Compactor = {
      async compact() {
        return {
          before: 9500,
          after: 9500,
          fullRequestTokensBefore: 9500,
          fullRequestTokensAfter: 9500,
          reductions: [],
        };
      },
    };
    const events = new EventBus();
    const failures: Array<{ fatal: boolean }> = [];
    events.on('compaction.failed', (p) => failures.push({ fatal: p.fatal }));

    const mw = new AutoCompactionMiddleware(
      stuckCompactor,
      10000,
      simpleEstimator(9500),
      {
        warn: 0.5,
        soft: 0.75,
        hard: 0.9,
      },
      { events, failureMode: 'continue' },
    );

    let ran = false;
    await mw.handler()(mockContext(0), async (c) => {
      ran = true;
      return c;
    });

    expect(ran).toBe(true);
    expect(failures).toEqual([{ fatal: false }]);
  });

  it('uses custom estimator', async () => {
    const estimator = vi.fn(() => 9500);
    const mw = new AutoCompactionMiddleware(compactor, 10000, estimator, {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });

    const ctx = mockContext(0);
    await mw.handler()(ctx, async (c) => c);

    expect(estimator).toHaveBeenCalledWith(ctx);
    expect(compactor.compactCalls).toHaveLength(1);
  });

  it('uses a runtime policy provider for thresholds and aggressiveness', async () => {
    const mw = new AutoCompactionMiddleware(
      compactor,
      10000,
      simpleEstimator(5000),
      {
        warn: 0.7,
        soft: 0.85,
        hard: 0.95,
      },
      {
        policyProvider: () => ({
          thresholds: { warn: 0.45, soft: 0.6, hard: 0.75 },
          aggressiveOn: 'warn',
          targetLoad: 0.5,
        }),
      },
    );

    await mw.handler()(mockContext(0), async (c) => c);

    expect(compactor.compactCalls).toHaveLength(1);
    expect(compactor.compactCalls[0]!.aggressive).toBe(true);
  });

  it('emits compaction.failed when the compactor throws and an EventBus is wired', async () => {
    const badCompactor: Compactor = {
      async compact() {
        throw new Error('summarizer model unavailable');
      },
    };
    const events = new EventBus();
    const failures: Array<{
      err: Error;
      aggressive: boolean;
      level: 'warn' | 'soft' | 'hard';
      fatal: boolean;
    }> = [];
    events.on('compaction.failed', (p) => failures.push(p));

    const mw = new AutoCompactionMiddleware(
      badCompactor,
      10000,
      simpleEstimator(9500), // hard load → aggressive
      { warn: 0.5, soft: 0.75, hard: 0.9 },
      { aggressiveOn: 'soft', events },
    );

    let ran = false;
    await expect(
      mw.handler()(mockContext(0), async (c) => {
        ran = true;
        return c;
      }),
    ).rejects.toThrow(/Auto-compaction failed/);
    expect(ran).toBe(false);
    expect(failures).toHaveLength(1);
    expect(failures[0]!.err.message).toBe('summarizer model unavailable');
    expect(failures[0]!.aggressive).toBe(true);
    expect(failures[0]!.level).toBe('hard');
    expect(failures[0]!.fatal).toBe(true);
  });

  it('does not re-run compaction after a no-op attempt at the same pressure level', async () => {
    const ctx = mockContext(0);
    // Compactor that reports zero savings — simulates preserveK protecting
    // everything and no oversized tool_results outside the window.
    const noopCompactor: Compactor & { calls: number } = {
      calls: 0,
      async compact() {
        this.calls++;
        return {
          before: 1000,
          after: 1000,
          fullRequestTokensBefore: 1000,
          fullRequestTokensAfter: 1000,
          reductions: [],
        };
      },
    };
    const events = new EventBus();
    const fired: unknown[] = [];
    events.on('compaction.fired', (e) => fired.push(e));

    const mw = new AutoCompactionMiddleware(
      noopCompactor,
      10000,
      simpleEstimator(8000), // 80% load → soft band (above warn=50%)
      { warn: 0.5, soft: 0.75, hard: 0.9 },
      { aggressiveOn: 'soft', events, failureMode: 'continue' },
    );

    // Three back-to-back iterations at the same pressure with no change
    for (let i = 0; i < 3; i++) {
      await mw.handler()(ctx, async (c) => c);
    }

    // First attempt fires; subsequent no-op-at-same-level attempts are skipped.
    expect(noopCompactor.calls).toBe(1);
    expect(fired).toHaveLength(1);
  });

  it('treats a negligible positive reduction as a no-op and backs off', async () => {
    const ctx = mockContext(0);
    const tinyCompactor: Compactor & { calls: number } = {
      calls: 0,
      async compact() {
        this.calls++;
        return {
          before: 459_607,
          after: 459_253,
          fullRequestTokensBefore: 459_607,
          fullRequestTokensAfter: 459_253,
          reductions: [],
        };
      },
    };
    const mw = new AutoCompactionMiddleware(
      tinyCompactor,
      1_000_000,
      simpleEstimator(600_000),
      { warn: 0.5, soft: 0.75, hard: 0.9 },
      { failureMode: 'continue' },
    );

    await mw.handler()(ctx, async (c) => c);
    await mw.handler()(ctx, async (c) => c);

    expect(tinyCompactor.calls).toBe(1);
  });

  it('retries compaction after a no-op when the transcript shrinks materially', async () => {
    const ctx = mockContext(0);
    ctx.meta['tokens'] = 8_000;
    const calls = { n: 0 };
    const mw = new AutoCompactionMiddleware(
      {
        async compact() {
          calls.n++;
          return {
            before: 8_000,
            after: 8_000,
            fullRequestTokensBefore: 8_000,
            fullRequestTokensAfter: 8_000,
            reductions: [],
          };
        },
      },
      10_000,
      (active) => active.meta['tokens'] as number,
      { warn: 0.5, soft: 0.75, hard: 0.95 },
      { failureMode: 'continue' },
    );
    await mw.handler()(ctx, async (c) => c);
    ctx.state.replaceMessages([{ role: 'user', content: 'rewound history' }]);
    ctx.meta['tokens'] = 6_000;
    await mw.handler()(ctx, async (c) => c);
    expect(calls.n).toBe(2);
  });

  it('retries compaction after a no-op when context grows materially', async () => {
    const ctx = mockContext(0);
    const noopCompactor: Compactor & { calls: number } = {
      calls: 0,
      async compact() {
        this.calls++;
        return {
          before: 1000,
          after: 1000,
          fullRequestTokensBefore: 1000,
          fullRequestTokensAfter: 1000,
          reductions: [],
        };
      },
    };
    let currentRaw = 8000;
    const estimator: (ctx: Context) => number = () => currentRaw;

    const mw = new AutoCompactionMiddleware(
      noopCompactor,
      10000,
      estimator,
      { warn: 0.5, soft: 0.75, hard: 0.9 },
      { failureMode: 'continue' },
    );

    await mw.handler()(ctx, async (c) => c); // initial no-op records stuck state
    expect(noopCompactor.calls).toBe(1);

    // Tiny growth — still skipped
    currentRaw = 8050;
    await mw.handler()(ctx, async (c) => c);
    expect(noopCompactor.calls).toBe(1);

    // Large growth — escalates from soft (8000=80%) to hard (10000=100%) → retries
    currentRaw = 10000;
    await mw.handler()(ctx, async (c) => c);
    expect(noopCompactor.calls).toBe(2);
  });

  it('retries compaction after a no-op when pressure escalates to a higher level', async () => {
    const ctx = mockContext(0);
    const noopCompactor: Compactor & { calls: number } = {
      calls: 0,
      async compact() {
        this.calls++;
        return {
          before: 1000,
          after: 1000,
          fullRequestTokensBefore: 1000,
          fullRequestTokensAfter: 1000,
          reductions: [],
        };
      },
    };
    let currentRaw = 7800; // 78% load → soft band (above soft=75%, below hard=90%)
    const estimator: (ctx: Context) => number = () => currentRaw;

    const mw = new AutoCompactionMiddleware(
      noopCompactor,
      10000,
      estimator,
      { warn: 0.5, soft: 0.75, hard: 0.9 },
      { failureMode: 'continue' },
    );

    await mw.handler()(ctx, async (c) => c); // no-op at soft
    await mw.handler()(ctx, async (c) => c); // skipped
    expect(noopCompactor.calls).toBe(1);

    currentRaw = 9200; // 92% load → escalates to hard
    await mw.handler()(ctx, async (c) => c);
    expect(noopCompactor.calls).toBe(2);
  });

  it('clears the no-op record when load drops back below all thresholds', async () => {
    const ctx = mockContext(0);
    const noopCompactor: Compactor & { calls: number } = {
      calls: 0,
      async compact() {
        this.calls++;
        return {
          before: 1000,
          after: 1000,
          fullRequestTokensBefore: 1000,
          fullRequestTokensAfter: 1000,
          reductions: [],
        };
      },
    };
    let currentRaw = 8000;
    const estimator: (ctx: Context) => number = () => currentRaw;

    const mw = new AutoCompactionMiddleware(
      noopCompactor,
      10000,
      estimator,
      { warn: 0.5, soft: 0.75, hard: 0.9 },
      { failureMode: 'continue' },
    );

    await mw.handler()(ctx, async (c) => c); // no-op
    currentRaw = 3000; // 30% load → below warn
    await mw.handler()(ctx, async (c) => c);
    currentRaw = 8000; // back up — stuck state cleared, should retry
    await mw.handler()(ctx, async (c) => c);
    expect(noopCompactor.calls).toBe(2);
  });

  it('can be configured to continue after compaction errors', async () => {
    const badCompactor: Compactor = {
      async compact() {
        throw new Error('boom');
      },
    };
    const mw = new AutoCompactionMiddleware(
      badCompactor,
      10000,
      simpleEstimator(9500),
      {
        warn: 0.5,
        soft: 0.75,
        hard: 0.9,
      },
      { failureMode: 'continue' },
    );
    let ran = false;
    await mw.handler()(mockContext(0), async (c) => {
      ran = true;
      return c;
    });
    expect(ran).toBe(true);
  });

  it('writes compaction event to the provided SessionEventBridge on successful compaction', async () => {
    const append = vi.fn();
    const mockBridge: SessionEventBridge = {
      append,
      appendBatch: async () => {},
      level: 'standard',
      setAuditLevel: () => {},
      allows: () => true,
    };

    const mw = new AutoCompactionMiddleware(
      compactor,
      10000,
      simpleEstimator(9500), // hard load → will trigger compaction
      { warn: 0.5, soft: 0.75, hard: 0.9 },
      {
        aggressiveOn: 'soft',
        sessionBridge: mockBridge,
      },
    );

    const ctx = mockContext(0);
    await mw.handler()(ctx, async (c) => c);

    expect(compactor.compactCalls).toHaveLength(1);
    expect(append).toHaveBeenCalledTimes(1);

    const event = append.mock.calls[0]![0];
    expect(event.type).toBe('compaction');
    expect(event.before).toBe(1000);
    expect(event.after).toBe(800);
    expect(event.fullRequestTokensBefore).toBe(1000);
    expect(event.fullRequestTokensAfter).toBe(800);
    expect(event.level).toBe('hard');
    expect(typeof event.ts).toBe('string');
  });

  it('does not turn a session-log failure into a hard context overflow', async () => {
    const events = new EventBus();
    const failures: Array<{ fatal: boolean }> = [];
    events.on('compaction.failed', (payload) => failures.push(payload));
    const ctx = mockContext(0);
    ctx.messages = [{ role: 'user', content: 'hello' }];
    const mw = new AutoCompactionMiddleware(
      {
        async compact(active) {
          active.state.replaceMessages([{ role: 'user', content: 'short note' }]);
          return {
            before: 20_000,
            after: 100,
            fullRequestTokensBefore: 20_000,
            fullRequestTokensAfter: 100,
            reductions: [],
          };
        },
      },
      10_000,
      () => 9_500,
      { warn: 0.5, soft: 0.75, hard: 0.9 },
      {
        events,
        sessionBridge: {
          level: 'standard',
          setAuditLevel: () => {},
          allows: () => true,
          append: async () => {
            throw new Error('session log disk full');
          },
          appendBatch: async () => {
            throw new Error('session log disk full');
          },
        },
      },
    );
    let ran = false;
    await mw.handler()(ctx, async (c) => {
      ran = true;
      return c;
    });
    expect(ran).toBe(true);
    expect(ctx.messages).toEqual([{ role: 'user', content: 'short note' }]);
    expect(failures).toHaveLength(1);
    expect(failures[0]?.fatal).toBe(false);
  });

  it('still trims an over-hard transcript when the session log write fails', async () => {
    const ctx = mockContext(0);
    ctx.messages = [{ role: 'user', content: 'x'.repeat(80_000) }];
    const mw = new AutoCompactionMiddleware(
      {
        async compact() {
          return {
            before: 20_000,
            after: 20_000,
            fullRequestTokensBefore: 20_000,
            fullRequestTokensAfter: 20_000,
            reductions: [],
          };
        },
      },
      10_000,
      () => 9_500,
      { warn: 0.5, soft: 0.75, hard: 0.9 },
      {
        sessionBridge: {
          level: 'standard',
          setAuditLevel: () => {},
          allows: () => true,
          append: async () => {
            throw new Error('session log disk full');
          },
          appendBatch: async () => {
            throw new Error('session log disk full');
          },
        },
      },
    );
    let ran = false;
    await mw.handler()(ctx, async (c) => {
      ran = true;
      return c;
    });
    expect(ran).toBe(true);
    expect(JSON.stringify(ctx.messages).length).toBeLessThan(5_000);
  });

  it('trims a stale report when the current transcript is still over hard', async () => {
    const ctx = mockContext(0);
    ctx.messages = [{ role: 'user', content: 'x'.repeat(80_000) }];
    const mw = new AutoCompactionMiddleware(
      {
        async compact(active) {
          return markStaleCompactionReport(
            stampCompactionReport(
              {
                before: 20_000,
                after: 20_000,
                fullRequestTokensBefore: 20_000,
                fullRequestTokensAfter: 20_000,
                reductions: [],
              },
              active,
            ),
          );
        },
      },
      10_000,
      undefined,
      { warn: 0.5, soft: 0.75, hard: 0.9 },
    );
    let ran = false;
    await mw.handler()(ctx, async (c) => {
      ran = true;
      return c;
    });
    expect(ran).toBe(true);
    expect(JSON.stringify(ctx.messages).length).toBeLessThan(5_000);
  });

  it('leaves a short replacement alone when the compaction report is stale', async () => {
    const ctx = mockContext(0);
    ctx.messages = [{ role: 'user', content: 'x'.repeat(80_000) }];
    const mw = new AutoCompactionMiddleware(
      {
        async compact(active) {
          active.state.replaceMessages([{ role: 'user', content: 'short note' }]);
          return markStaleCompactionReport(
            stampCompactionReport(
              {
                before: 20_000,
                after: 10,
                fullRequestTokensBefore: 20_000,
                fullRequestTokensAfter: 10,
                reductions: [],
              },
              active,
            ),
          );
        },
      },
      10_000,
      undefined,
      { warn: 0.5, soft: 0.75, hard: 0.9 },
    );
    await mw.handler()(ctx, async (c) => c);
    expect(ctx.messages).toEqual([{ role: 'user', content: 'short note' }]);
  });

  it('calls the custom estimator on every invocation (no caching for custom estimators)', async () => {
    // Custom estimators own their own semantics — the middleware must NOT
    // cache their result. Each handler() call invokes the estimator fresh.
    let estimatorCalls = 0;
    const countingEstimator = () => {
      estimatorCalls++;
      return 3000; // 30% load — below all thresholds
    };

    const mw = new AutoCompactionMiddleware(compactor, 10000, countingEstimator, {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });

    const ctx = mockContext(0);

    // Three back-to-back calls with identical context — estimator called every time.
    await mw.handler()(ctx, async (c) => c);
    expect(estimatorCalls).toBe(1);

    await mw.handler()(ctx, async (c) => c);
    expect(estimatorCalls).toBe(2);

    await mw.handler()(ctx, async (c) => c);
    expect(estimatorCalls).toBe(3);
  });

  it('calls the custom estimator fresh when context changes', async () => {
    let estimatorCalls = 0;
    const countingEstimator = () => {
      estimatorCalls++;
      return 3000;
    };

    const mw = new AutoCompactionMiddleware(compactor, 10000, countingEstimator, {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });

    // First call
    const ctx1 = mockContext(0);
    await mw.handler()(ctx1, async (c) => c);
    expect(estimatorCalls).toBe(1);

    // Same context — custom estimators are never cached, called again
    await mw.handler()(ctx1, async (c) => c);
    expect(estimatorCalls).toBe(2);

    // DIFFERENT context — called again
    const ctx2 = mockContext(0);
    ctx2.messages = [{ role: 'user', content: 'new message' } as any];
    await mw.handler()(ctx2, async (c) => c);
    expect(estimatorCalls).toBe(3);

    // Same context again — still called fresh
    await mw.handler()(ctx2, async (c) => c);
    expect(estimatorCalls).toBe(4);
  });
});
