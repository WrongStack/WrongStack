import { EventBus } from '@wrongstack/contracts/kernel/events';
import type { Compactor } from '@wrongstack/contracts/types/compactor';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Context } from '../../src/core/context.js';
import { AutoCompactionMiddleware } from '../../src/execution/auto-compaction-middleware.js';
import { createContextEvidenceState } from '../../src/utils/context-evidence.js';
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

  it('passes the send through when the context window is unknown', async () => {
    // A model with no known window (0) has no budget to compact against;
    // measured against 0, every send read as over the hard line and was
    // refused ("did not reduce context below hard threshold").
    const mw = new AutoCompactionMiddleware(compactor, 0, simpleEstimator(40_000), {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });
    const ctx = mockContext(40_000);
    const next = vi.fn(async (c: Context) => c);
    await expect(mw.handler()(ctx, next)).resolves.toBe(ctx);
    expect(next).toHaveBeenCalledOnce();
    expect(compactor.compactCalls).toHaveLength(0);
  });

  it('does not compact when load is below warn threshold', async () => {
    const mw = new AutoCompactionMiddleware(compactor, 10000, simpleEstimator(3000), {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });

    const ctx = mockContext(3000); // 30% load
    let ran = false;
    await mw.handler()(ctx, async (c) => {
      ran = true;
      return c;
    });

    expect(ran).toBe(true);
    expect(compactor.compactCalls).toHaveLength(0);
  });

  it('prunes consumed raw tool I/O below warn while preserving the pending batch', async () => {
    const mw = new AutoCompactionMiddleware(compactor, 10000, simpleEstimator(3000), {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });
    const ctx = mockContext(0);
    ctx.meta['contextWindowPolicy'] = { eliseThreshold: 50 };
    ctx.lastRequestTokens = 9_000;
    ctx.lastRealInputTokens = 8_500;
    ctx.meta['lastRequestTokensAt'] = { msgCount: 5, toolCount: 0 };
    ctx.meta['realAnchorMsgCount'] = 5;
    ctx.messages = [
      {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 'consumed',
            name: 'exec',
            input: { path: 'src/consumed.ts', content: 'a'.repeat(2_000) },
          },
        ],
      },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'consumed',
            name: 'exec',
            content: 'old result '.repeat(1_000),
          },
        ],
      },
      { role: 'assistant', content: [{ type: 'text', text: 'consumed' }] },
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'pending', name: 'read', input: { path: 'src/pending.ts' } },
        ],
      },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'pending',
            name: 'read',
            content: 'pending result '.repeat(1_000),
          },
        ],
      },
    ];

    await mw.handler()(ctx, async (c) => c);

    expect(compactor.compactCalls).toHaveLength(0);
    expect(JSON.stringify(ctx.messages[1])).toContain('[elided:');
    expect(JSON.stringify(ctx.messages[4])).toContain('pending result pending result');
    expect(ctx.lastRequestTokens).toBeUndefined();
    expect(ctx.lastRealInputTokens).toBeUndefined();
    expect(ctx.meta['lastRequestTokensAt']).toBeUndefined();
    expect(ctx.meta['realAnchorMsgCount']).toBeUndefined();
  });

  function pushAcknowledgedExchanges(ctx: Context, count: number): void {
    for (let i = 0; i < count; i++) {
      ctx.messages.push({
        role: 'assistant',
        content: [{ type: 'tool_use', id: `use-${i}`, name: 'exec', input: { path: `${i}.ts` } }],
      });
      ctx.messages.push({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: `use-${i}`,
            name: 'exec',
            content: `result ${i}`,
          },
        ],
      });
    }
    ctx.messages.push({ role: 'assistant', content: [{ type: 'text', text: 'done' }] });
  }

  it('leaves acknowledged protocol byte-identical below warn so the prompt prefix stays cacheable', async () => {
    // Collapsing receipts rewrites messages the provider has already seen,
    // which costs a full prompt re-cache. Below warn there is no pressure
    // justifying that, so history must stay append-only.
    const mw = new AutoCompactionMiddleware(compactor, 10000, simpleEstimator(3000), {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });
    const ctx = mockContext(0);
    ctx.meta['contextWindowPolicy'] = { preserveK: 1, eliseThreshold: 50 };
    pushAcknowledgedExchanges(ctx, 20);
    const before = JSON.stringify(ctx.messages);

    await mw.handler()(ctx, async (c) => c);

    expect(compactor.compactCalls).toHaveLength(0);
    expect(JSON.stringify(ctx.messages)).toBe(before);
  });

  it('bounds acknowledged protocol receipts once pressure reaches warn', async () => {
    const mw = new AutoCompactionMiddleware(compactor, 10000, simpleEstimator(5000), {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });
    const ctx = mockContext(0);
    ctx.meta['contextWindowPolicy'] = { preserveK: 1, eliseThreshold: 50 };
    pushAcknowledgedExchanges(ctx, 20);

    await mw.handler()(ctx, async (c) => c);

    expect(JSON.stringify(ctx.messages[0])).toContain('[tool_history_digest: 4');
    expect(
      ctx.messages.flatMap((message) =>
        typeof message.content === 'string'
          ? []
          : message.content.filter((block) => block.type === 'tool_result'),
      ),
    ).toHaveLength(16);
  });

  it('does not re-collapse on the next turn until the context grows by the hygiene interval', async () => {
    const mw = new AutoCompactionMiddleware(compactor, 10000, simpleEstimator(5000), {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });
    const ctx = mockContext(0);
    ctx.meta['contextWindowPolicy'] = { preserveK: 1, eliseThreshold: 50 };
    pushAcknowledgedExchanges(ctx, 20);

    await mw.handler()(ctx, async (c) => c);
    const afterFirst = JSON.stringify(ctx.messages);

    // A further acknowledged exchange arrives; the digest counter would move
    // again under per-turn hygiene, invalidating the whole cached prefix.
    ctx.messages.push({
      role: 'assistant',
      content: [{ type: 'tool_use', id: 'use-next', name: 'exec', input: { path: 'next.ts' } }],
    });
    ctx.messages.push({
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 'use-next', name: 'exec', content: 'result next' },
      ],
    });
    ctx.messages.push({ role: 'assistant', content: [{ type: 'text', text: 'done again' }] });
    const beforeSecond = JSON.stringify(ctx.messages);

    await mw.handler()(ctx, async (c) => c);

    expect(JSON.stringify(ctx.messages)).toBe(beforeSecond);
    expect(afterFirst).not.toBe(beforeSecond);
  });

  it('re-collapses a small window on fractional growth instead of waiting for 20000 tokens', async () => {
    const mw = new AutoCompactionMiddleware(
      compactor,
      16_000,
      (ctx) => {
        const count = ctx.meta['tokenCount'];
        return typeof count === 'number' ? count : 0;
      },
      { warn: 0.55, soft: 0.7, hard: 0.85 },
    );
    const ctx = mockContext(0);
    ctx.meta['contextWindowPolicy'] = { preserveK: 1, eliseThreshold: 50 };
    ctx.meta['tokenCount'] = 9_000;
    pushAcknowledgedExchanges(ctx, 20);
    await mw.handler()(ctx, async (c) => c);

    ctx.messages.pop();
    for (let i = 20; i < 40; i++) {
      ctx.messages.push({
        role: 'assistant',
        content: [{ type: 'tool_use', id: `use-${i}`, name: 'exec', input: { path: `${i}.ts` } }],
      });
      ctx.messages.push({
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: `use-${i}`, name: 'exec', content: `result ${i}` },
        ],
      });
    }
    ctx.messages.push({ role: 'assistant', content: [{ type: 'text', text: 'done again' }] });

    ctx.meta['tokenCount'] = 10_000;
    const belowInterval = JSON.stringify(ctx.messages);
    await mw.handler()(ctx, async (c) => c);
    expect(JSON.stringify(ctx.messages)).toBe(belowInterval);

    ctx.meta['tokenCount'] = 11_500;
    await mw.handler()(ctx, async (c) => c);
    expect(JSON.stringify(ctx.messages)).not.toBe(belowInterval);
    expect(JSON.stringify(ctx.messages)).toContain('tool_history_digest');
  });

  it('keeps a useful raw investigation window and semantically receipts only the overflow', async () => {
    const mw = new AutoCompactionMiddleware(compactor, 200_000, simpleEstimator(115_000), {
      warn: 0.55,
      soft: 0.7,
      hard: 0.85,
    });
    const ctx = mockContext(0);
    ctx.meta['contextWindowPolicy'] = { preserveK: 8, eliseThreshold: 1_200 };
    for (let i = 0; i < 4; i++) {
      ctx.messages.push({
        role: 'assistant',
        content: [
          { type: 'tool_use', id: `read-${i}`, name: 'grep', input: { path: `src/${i}.ts` } },
        ],
      });
      ctx.messages.push({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: `read-${i}`,
            name: 'grep',
            content: `IMPORTANT_HEAD_${i}\n${'x'.repeat(10_000)}\nIMPORTANT_TAIL_${i}`,
          },
        ],
      });
    }
    ctx.messages.push({ role: 'assistant', content: [{ type: 'text', text: 'reads consumed' }] });

    await mw.handler()(ctx, async (c) => c);

    const wire = JSON.stringify(ctx.messages);
    expect(wire).toContain('IMPORTANT_HEAD_0');
    expect(wire).toContain('IMPORTANT_TAIL_0');
    expect(JSON.stringify(ctx.messages[1])).toContain('[elided:');
    expect(JSON.stringify(ctx.messages[1])).not.toContain('x'.repeat(1_000));
    for (let i = 1; i < 4; i++) {
      const rawResult = JSON.stringify(ctx.messages[i * 2 + 1]);
      expect(rawResult).toContain(`IMPORTANT_HEAD_${i}\\n${'x'.repeat(1_000)}`);
      expect(rawResult).toContain(`IMPORTANT_TAIL_${i}`);
    }
  });

  it('rejects a stale aggregate stash after a same-length state rewrite', async () => {
    const mw = new AutoCompactionMiddleware(
      compactor,
      10_000,
      undefined,
      { warn: 0.5, soft: 0.75, hard: 0.9 },
      { failureMode: 'continue' },
    );
    const ctx = mockContext(0);
    ctx.messages = [{ role: 'user', content: 'small' }];
    ctx.lastRequestTokens = 100;
    ctx.meta['lastRequestTokensAt'] = { msgCount: 1, toolCount: 0, revision: 0 };

    // Count is unchanged, but revision and content are not. A count-only
    // cache key would incorrectly reuse 100 and skip compaction.
    ctx.state.replaceMessages([{ role: 'user', content: 'x'.repeat(40_000) }]);
    await mw.handler()(ctx, async (c) => c);

    expect(compactor.compactCalls).toHaveLength(1);
  });

  it('invalidates every token cache after a same-length pressure rewrite', async () => {
    const rewritingCompactor: Compactor = {
      async compact(ctx) {
        ctx.state.replaceMessages([{ role: 'user', content: 'compacted' }]);
        return {
          before: 9_500,
          after: 100,
          fullRequestTokensBefore: 9_500,
          fullRequestTokensAfter: 100,
          reductions: [{ phase: 'summary', saved: 9_400 }],
        };
      },
    };
    const mw = new AutoCompactionMiddleware(rewritingCompactor, 10_000, simpleEstimator(9_500), {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });
    const ctx = mockContext(0);
    ctx.messages = [{ role: 'user', content: 'old' }];
    ctx.lastRequestTokens = 9_500;
    ctx.lastRealInputTokens = 9_000;
    ctx.meta['lastRequestTokensAt'] = { msgCount: 1, toolCount: 0, revision: 0 };
    ctx.meta['realAnchorMsgCount'] = 1;

    await mw.handler()(ctx, async (c) => c);

    expect(ctx.lastRequestTokens).toBeUndefined();
    expect(ctx.lastRealInputTokens).toBeUndefined();
    expect(ctx.meta['lastRequestTokensAt']).toBeUndefined();
    expect(ctx.meta['realAnchorMsgCount']).toBeUndefined();
  });

  it('drives the compaction decision from the REAL usage anchor over the estimator', () => {
    // The estimator says the context is tiny (100 tokens), but the provider's
    // real last-usage anchor says it is nearly full. The real number must win
    // so compaction fires — proving decisions run on real tokens, not the guess.
    const ctx = mockContext(0) as unknown as Context & {
      messages: unknown[];
      lastRealInputTokens?: number;
      meta: Record<string, unknown>;
    };
    ctx.messages = [{ role: 'user', content: 'q' }];
    ctx.lastRealInputTokens = 9_500; // real, from provider usage
    ctx.meta['realAnchorMsgCount'] = 1; // nothing appended since → delta 0

    const mw = new AutoCompactionMiddleware(compactor, 10_000, simpleEstimator(100), {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });

    return mw
      .handler()(ctx as never as Context, async (c) => c)
      .then(() => {
        expect(compactor.compactCalls).toHaveLength(1);
        expect(compactor.compactCalls[0]?.aggressive).toBe(true); // hard → aggressive
      });
  });

  it('does not let a density estimate override an exact provider count under warn', async () => {
    const ctx = mockContext(0);
    ctx.provider = { id: 'anthropic' } as Context['provider'];
    ctx.model = 'claude-sonnet';
    ctx.messages = [{ role: 'user', content: '漢'.repeat(120_000) }];
    ctx.lastRealInputTokens = 36_000;
    ctx.meta['realAnchorMsgCount'] = 1;
    const mw = new AutoCompactionMiddleware(compactor, 100_000, undefined, {
      warn: 0.55,
      soft: 0.7,
      hard: 0.85,
    });
    await mw.handler()(ctx, async (c) => c);
    expect(compactor.compactCalls).toHaveLength(0);
  });

  it('is a pass-through when disabled via setEnabled(false), even above hard threshold', async () => {
    const mw = new AutoCompactionMiddleware(compactor, 10000, simpleEstimator(9500), {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });
    expect(mw.enabled).toBe(true);
    mw.setEnabled(false);
    expect(mw.enabled).toBe(false);

    const ctx = mockContext(0); // 95% load — would normally compact aggressively
    let ran = false;
    await mw.handler()(ctx, async (c) => {
      ran = true;
      return c;
    });

    expect(ran).toBe(true); // chain still advances
    expect(compactor.compactCalls).toHaveLength(0); // but no compaction fired

    // Re-enabling restores compaction on the next pass.
    mw.setEnabled(true);
    await mw.handler()(ctx, async (c) => c);
    expect(compactor.compactCalls).toHaveLength(1);
  });

  it('compacts non-aggressively at warn threshold', async () => {
    const mw = new AutoCompactionMiddleware(compactor, 10000, simpleEstimator(5500), {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });

    const ctx = mockContext(0); // 55% load — between warn and soft
    let ran = false;
    await mw.handler()(ctx, async (c) => {
      ran = true;
      return c;
    });

    expect(ran).toBe(true);
    expect(compactor.compactCalls).toHaveLength(1);
    expect(compactor.compactCalls[0]!.aggressive).toBe(false);
  });

  it('compacts aggressively at soft threshold by default', async () => {
    const mw = new AutoCompactionMiddleware(compactor, 10000, simpleEstimator(8000), {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });

    const ctx = mockContext(0); // 80% load — between soft and hard
    let ran = false;
    await mw.handler()(ctx, async (c) => {
      ran = true;
      return c;
    });

    expect(ran).toBe(true);
    expect(compactor.compactCalls).toHaveLength(1);
    expect(compactor.compactCalls[0]!.aggressive).toBe(true); // aggressiveOn='soft' default
  });

  it('compacts aggressively at hard threshold', async () => {
    const mw = new AutoCompactionMiddleware(compactor, 10000, simpleEstimator(9500), {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });

    const ctx = mockContext(0); // 95% load — above hard
    let ran = false;
    await mw.handler()(ctx, async (c) => {
      ran = true;
      return c;
    });

    expect(ran).toBe(true);
    expect(compactor.compactCalls).toHaveLength(1);
    expect(compactor.compactCalls[0]!.aggressive).toBe(true);
  });

  it('uses a provider-overflow learned effective limit on the next pass', async () => {
    const mw = new AutoCompactionMiddleware(compactor, 1_000_000, simpleEstimator(647_000), {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });
    const ctx = mockContext(0);
    ctx.meta['effectiveMaxContext'] = 655_000;

    await mw.handler()(ctx, async (c) => c);

    expect(compactor.compactCalls).toHaveLength(1);
    expect(compactor.compactCalls[0]!.aggressive).toBe(true);
  });

  it('emits the budget snapshot used for compaction decisions', async () => {
    const events = new EventBus();
    const fired: unknown[] = [];
    events.on('compaction.fired', (e) => fired.push(e));
    const mw = new AutoCompactionMiddleware(
      compactor,
      10000,
      simpleEstimator(9500),
      { warn: 0.5, soft: 0.75, hard: 0.9 },
      { events },
    );

    await mw.handler()(mockContext(0), async (c) => c);

    expect(fired).toHaveLength(1);
    expect(fired[0]).toMatchObject({
      budget: {
        maxContext: 10000,
        inputTokens: 9500,
        reservedOutputTokens: 800,
        reservedSafetyTokens: 200,
        availableInputTokens: 9000,
        remainingInputTokens: -500,
        overflowTokens: 500,
      },
    });
  });

  it('uses repeated read pressure as an adaptive warn signal', async () => {
    const mw = new AutoCompactionMiddleware(compactor, 10000, simpleEstimator(4300), {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });
    const ctx = mockContext(0);
    ctx.contextEvidence = createContextEvidenceState();
    ctx.contextEvidence.repeatedReads.push({ file: 'src/a.ts', count: 3, lastToolUseId: 'u3' });

    await mw.handler()(ctx, async (c) => c);

    expect(compactor.compactCalls).toHaveLength(1);
    expect(compactor.compactCalls[0]!.aggressive).toBe(false);
  });

  it('respects aggressiveOn=hard setting', async () => {
    const mw = new AutoCompactionMiddleware(
      compactor,
      10000,
      simpleEstimator(8000), // 80% load → soft band (between soft=75% and hard=90%)
      {
        warn: 0.5,
        soft: 0.75,
        hard: 0.9,
      },
      'hard',
    );

    const ctx = mockContext(0); // 80% load: soft band, aggressiveOn=hard
    await mw.handler()(ctx, async (c) => c);

    expect(compactor.compactCalls).toHaveLength(1);
    expect(compactor.compactCalls[0]!.aggressive).toBe(false); // not aggressive until hard
  });

  it('throws compaction errors at hard threshold by default', async () => {
    const badCompactor: Compactor = {
      async compact() {
        throw new Error('compaction failed');
      },
    };
    const mw = new AutoCompactionMiddleware(badCompactor, 10000, simpleEstimator(9500), {
      warn: 0.5,
      soft: 0.75,
      hard: 0.9,
    });

    const ctx = mockContext(0);
    let ran = false;
    await expect(
      mw.handler()(ctx, async (c) => {
        ran = true;
        return c;
      }),
    ).rejects.toThrow(/Auto-compaction failed/);

    expect(ran).toBe(false);
  });

  it('throws when a soft pass finishes above the hard threshold', async () => {
    const mw = new AutoCompactionMiddleware(
      {
        async compact() {
          return {
            before: 7_500,
            after: 9_500,
            fullRequestTokensBefore: 7_500,
            fullRequestTokensAfter: 9_500,
            reductions: [],
          };
        },
      },
      10_000,
      () => 7_500,
      { warn: 0.5, soft: 0.75, hard: 0.9 },
    );
    const ctx = mockContext(0);
    ctx.messages = [{ role: 'user', content: 'hi' }];
    let ran = false;
    await expect(
      mw.handler()(ctx, async (c) => {
        ran = true;
        return c;
      }),
    ).rejects.toMatchObject({ code: 'AGENT_CONTEXT_OVERFLOW' });
    expect(ran).toBe(false);
  });

  it('throws when hard compaction succeeds but remains above the hard threshold', async () => {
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
    const failures: Array<{ fatal: boolean; tokens: number; load: number }> = [];
    events.on('compaction.failed', (p) =>
      failures.push({ fatal: p.fatal, tokens: p.tokens, load: p.load }),
    );

    const mw = new AutoCompactionMiddleware(
      stuckCompactor,
      10000,
      simpleEstimator(9500),
      {
        warn: 0.5,
        soft: 0.75,
        hard: 0.9,
      },
      { events },
    );

    let ran = false;
    await expect(
      mw.handler()(mockContext(0), async (c) => {
        ran = true;
        return c;
      }),
    ).rejects.toThrow(/did not reduce context below hard threshold/);

    expect(ran).toBe(false);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ fatal: true, tokens: 9500, load: 9500 / 9000 });
  });
});
