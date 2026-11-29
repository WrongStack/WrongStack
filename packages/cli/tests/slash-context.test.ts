import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Context } from '@wrongstack/core/agent';
import { DefaultConfigStore } from '@wrongstack/core/storage';
import { priceCliffRouteForContext, writePriceCliffMeta } from '@wrongstack/core/utils';
import { describe, expect, it, vi } from 'vitest';
import { buildContextCommand, cacheTrendVerdict } from '../src/slash-commands/context.js';

function fakeRenderer() {
  const writes: string[] = [];
  return {
    writes,
    write: (s: string) => {
      writes.push(s);
    },
  };
}

function fakeCtx(overrides: Record<string, unknown> = {}): Context {
  const messages: unknown[] = [];
  const todos: unknown[] = [];
  return {
    messages,
    tools: [],
    todos,
    readFiles: new Set<string>(),
    fileMtimes: new Map<string, number>(),
    systemPrompt: [{ type: 'text', text: 'sys' }],
    model: 'opus',
    cwd: '/wd',
    projectRoot: '/wd',
    meta: {} as Record<string, unknown>,
    state: {
      replaceMessages: vi.fn((m: unknown[]) => {
        messages.splice(0, messages.length, ...m);
      }),
    },
    ...overrides,
  } as never as Context;
}

describe('buildContextCommand', () => {
  it('default invocation prints the context summary', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const ctx = fakeCtx();
    const res = await cmd.run('', ctx);
    expect(res?.message).toContain('Context Window');
    expect(res?.message).toContain('messages:');
    expect(res?.message).toContain('mode:');
    expect(renderer.writes.length).toBeGreaterThan(0);
  });

  it('shows an unavailable composition for an agent that manages its own context', async () => {
    const cmd = buildContextCommand({ renderer: fakeRenderer() } as never);
    const ctx = fakeCtx({ provider: { capabilities: { keepsOwnContext: true } } });
    expect((await cmd.run('detail', ctx))?.message).toContain(
      'Waiting for agent-reported context usage.',
    );
    expect((await cmd.run('residency', ctx))?.message).toContain(
      'Request residency is unavailable.',
    );
  });

  it('prints a cache-hit line when the token counter reports cached tokens', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const ctx = fakeCtx({
      tokenCounter: {
        cacheStats: () => ({
          readTokens: 12_000,
          writeTokens: 3_000,
          hitRatio: 0.4,
          savedUsd: 0.34,
        }),
      },
    });
    const res = await cmd.run('', ctx);
    expect(res?.message).toContain('cache-hit: 40.0%');
    expect(res?.message).toContain('read 12,000');
    expect(res?.message).toContain('write 3,000');
    expect(res?.message).toContain('saved ~$0.34');
  });

  it('leads with the last request and keeps the cumulative as the session line', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const cacheStats = () => ({
      readTokens: 19_700,
      writeTokens: 10_000,
      hitRatio: 0.4925,
      savedUsd: 0,
      last: { input: 200, cacheRead: 9_800, cacheWrite: 0, hitRatio: 0.98 },
    });
    const ctx = fakeCtx({ tokenCounter: { cacheStats } });
    const summary = (await cmd.run('', ctx))?.message ?? '';
    expect(summary).toContain('cache-hit: 98.0% last request');
    expect(summary).toContain('10,000 prompt tokens');
    expect(summary).toContain('session:   49.3%');
    const report = (await cmd.run('cache', ctx))?.message ?? '';
    expect(report).toContain('last req:  98.0% hit');
    expect(report).toContain('session:   49.3% hit');
  });

  it('omits the cache-hit line when nothing has been cached', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const ctx = fakeCtx({
      tokenCounter: { cacheStats: () => ({ readTokens: 0, writeTokens: 0, hitRatio: 0 }) },
    });
    const res = await cmd.run('', ctx);
    expect(res?.message).not.toContain('cache-hit');
  });

  it('"detail" adds model/cwd/projectRoot/mtimes/file list when files present', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const ctx = fakeCtx();
    ctx.readFiles.add('/a/b.ts');
    ctx.fileMtimes.set('/a/b.ts', 1);
    const res = await cmd.run('detail', ctx);
    expect(res?.message).toContain('model:');
    expect(res?.message).toContain('cwd:');
    expect(res?.message).toContain('projectRoot:');
    expect(res?.message).toContain('file mtimes:');
    expect(res?.message).toContain('file list:');
    expect(res?.message).toContain('/a/b.ts');
  });

  it('"cache" reports hit ratio, savings, mechanism, and per-provider split', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const ctx = fakeCtx({
      provider: { id: 'openai', capabilities: { cacheControl: 'auto' } },
      tokenCounter: {
        cacheStats: () => ({
          readTokens: 20_000,
          writeTokens: 1_000,
          hitRatio: 0.5,
          savedUsd: 0.42,
        }),
      },
      meta: {
        providerCacheLedger: {
          perProvider: () => [
            { provider: 'openai', cacheRead: 15_000, cacheWrite: 800, hitRatio: 0.6 },
            { provider: 'anthropic', cacheRead: 5_000, cacheWrite: 200, hitRatio: 0.3 },
          ],
        },
      },
    });
    const res = await cmd.run('cache', ctx);
    expect(res?.message).toContain('Prompt Cache Report');
    expect(res?.message).toContain('session:   50.0% hit');
    expect(res?.message).toContain('saved:     ~$0.42');
    expect(res?.message).toContain('prompt_cache_key routing');
    expect(res?.message).toContain('openai');
    expect(res?.message).toContain('anthropic');
  });

  it('"cache" shows the per-request trend and a verdict, not just the cumulative', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const ctx = fakeCtx({
      provider: { id: 'openai-codex', capabilities: { cacheControl: 'auto' } },
      tokenCounter: {
        cacheStats: () => ({ readTokens: 20_000, writeTokens: 0, hitRatio: 0.47, savedUsd: 0 }),
      },
      meta: {
        providerCacheLedger: {
          perProvider: () => [
            {
              provider: 'openai-codex',
              cacheRead: 20_000,
              cacheWrite: 0,
              hitRatio: 0.47,
              lastHitRatio: 0.93,
              lastPromptTokens: 60_000,
              recentHitRatios: [0, 0.62, 0.81, 0.9, 0.93],
            },
          ],
        },
      },
    });
    const res = await cmd.run('cache', ctx);
    // The cumulative 47% is the number that reads as "broken"; the trend beside
    // it is the one that says the cache is working.
    expect(res?.message).toContain('session:   47.0% hit');
    expect(res?.message).toContain('0% → 62% → 81% → 90% → 93%');
    expect(res?.message).toContain('healthy');
  });

  it('"cache" omits the trend before any request was accounted', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const ctx = fakeCtx({
      provider: { id: 'openai-codex', capabilities: { cacheControl: 'auto' } },
      tokenCounter: {
        cacheStats: () => ({ readTokens: 10, writeTokens: 0, hitRatio: 0.1, savedUsd: 0 }),
      },
      meta: { providerCacheLedger: { perProvider: () => [] } },
    });
    const res = await cmd.run('cache', ctx);
    expect(res?.message).not.toContain('recent:');
  });

  it('cacheTrendVerdict judges the shape, excluding the un-hittable first request', () => {
    // Climbing from a cold start is the healthy shape, not a low average.
    expect(cacheTrendVerdict([0, 0.6, 0.8, 0.92])).toContain('healthy');
    expect(cacheTrendVerdict([0, 0.2, 0.35, 0.5])).toContain('climbing');
    // Flat at zero is the shape that means the prefix never survives.
    expect(cacheTrendVerdict([0, 0, 0, 0])).toContain('WRONGSTACK_CACHE_PROBE');
    expect(cacheTrendVerdict([0, 0.9, 0.7, 0.45])).toContain('falling');
    expect(cacheTrendVerdict([])).toContain('not enough');
  });

  it('"cache" reports the Gemini mechanism from the provider id', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const ctx = fakeCtx({
      provider: { id: 'google', capabilities: { cacheControl: 'none' } },
      tokenCounter: {
        cacheStats: () => ({ readTokens: 0, writeTokens: 0, hitRatio: 0, savedUsd: 0 }),
      },
    });
    const res = await cmd.run('cache', ctx);
    expect(res?.message).toContain('cachedContents');
    expect(res?.message).toContain('No cached tokens yet');
  });

  it('"mode" lists all context modes', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const ctx = fakeCtx();
    const res = await cmd.run('mode', ctx);
    expect(res?.message).toContain('Context Window Modes');
  });

  it('"modes" alias also lists modes', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const res = await cmd.run('modes', fakeCtx());
    expect(res?.message).toContain('Context Window Modes');
  });

  it('"mode <unknown>" reports unknown mode', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const res = await cmd.run('mode bogus-mode', fakeCtx());
    expect(res?.message).toContain('Unknown context mode');
  });

  it('"mode <valid>" switches the context window mode and stores policy on meta', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const ctx = fakeCtx();
    const res = await cmd.run('mode balanced', ctx);
    expect(res?.message).toContain('Context mode set');
    expect(ctx.meta['contextWindowMode']).toBe('balanced');
    expect(ctx.meta['contextWindowPolicy']).toBeDefined();
  });

  it('readPolicy round-trips: after `mode <id>`, default summary shows that mode name', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const ctx = fakeCtx();
    await cmd.run('mode frugal', ctx);
    const res = await cmd.run('', ctx);
    expect(res?.message).toContain('frugal');
  });

  it('sets the effective context limit for the current session', async () => {
    const renderer = fakeRenderer();
    let liveLimit = 0;
    const cmd = buildContextCommand({
      renderer,
      onContextLimit: vi.fn((tokens?: number) => {
        if (tokens !== undefined) liveLimit = tokens;
        return liveLimit;
      }),
    } as never);
    const ctx = fakeCtx();
    const res = await cmd.run('limit 220k', ctx);
    expect(res?.message).toMatch(/220[,.]000/);
    expect(ctx.meta['effectiveMaxContext']).toBe(220_000);
    expect(liveLimit).toBe(220_000);
  });

  it('persists the effective context limit when --persist is used', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-context-'));
    const configPath = path.join(dir, 'config.json');
    await fs.writeFile(configPath, JSON.stringify({ version: 1, context: { mode: 'balanced' } }));
    const configStore = new DefaultConfigStore({
      version: 1,
      provider: 'openai',
      model: 'gpt-test',
      context: {
        mode: 'balanced',
        warnThreshold: 0.6,
        softThreshold: 0.75,
        hardThreshold: 0.9,
        autoCompact: true,
        preserveK: 10,
        eliseThreshold: 2000,
      },
      tools: {
        defaultExecutionStrategy: 'smart',
        maxIterations: 100,
        iterationTimeoutMs: 300_000,
        sessionTimeoutMs: 1_800_000,
        perIterationOutputCapBytes: 100_000,
      },
      log: { level: 'info' },
      features: { mcp: true, plugins: true, memory: true, modelsRegistry: true, skills: true },
    } as never);
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({
      renderer,
      paths: { globalConfig: configPath, profileConfig: () => configPath },
      configStore,
      onContextLimit: vi.fn((tokens?: number) => tokens ?? 0),
    } as never);

    const res = await cmd.run('limit 220k --persist', fakeCtx());
    expect(res?.message).toContain('persisted');
    const persisted = JSON.parse(await fs.readFile(configPath, 'utf8'));
    expect(persisted.context.effectiveMaxContext).toBe(220_000);
    expect(configStore.get().context.effectiveMaxContext).toBe(220_000);
  });

  it('sets custom context compaction thresholds for the current session', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const ctx = fakeCtx();
    const res = await cmd.run('thresholds 50% 70% 85%', ctx);
    expect(res?.message).toContain('Context thresholds set');
    expect(ctx.meta['contextWindowPolicy']).toMatchObject({
      thresholds: { warn: 0.5, soft: 0.7, hard: 0.85 },
    });
  });

  it('rejects invalid threshold ordering', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const res = await cmd.run('thresholds 80% 70% 90%', fakeCtx());
    expect(res?.message).toContain('warn < soft < hard');
  });

  it('"repair" reports no orphans when messages are well-formed', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const ctx = fakeCtx({
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'hi' }] },
        { role: 'assistant', content: [{ type: 'text', text: 'hello' }] },
      ],
    });
    const res = await cmd.run('repair', ctx);
    expect(res?.message).toContain('no orphan');
  });

  it('"repair" reports counts when an orphan tool_use is removed', async () => {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const ctx = fakeCtx({
      messages: [
        {
          role: 'assistant',
          content: [
            { type: 'text', text: 'going' },
            { type: 'tool_use', id: 't1', name: 'read', input: {} },
          ],
        },
      ],
    });
    const res = await cmd.run('repair', ctx);
    expect(res?.message).toContain('Context repaired');
    expect(res?.message).toContain('tool_use');
    expect(ctx.state.replaceMessages).toHaveBeenCalled();
  });
});

describe('/context cliff', () => {
  const ONE_M = 1_000_000;

  function cliffCtx(opts: {
    maxContext?: number;
    cliff?: { cliffTokens: number; multiplier?: number };
    thresholds?: { warn: number; soft: number; hard: number };
    inputTokens?: number;
  }): Context {
    const ctx = fakeCtx({
      model: 'claude-x',
      provider: {
        id: 'anthropic',
        capabilities: { maxContext: opts.maxContext ?? ONE_M },
      },
      lastRealInputTokens: opts.inputTokens ?? 150_000,
    });
    ctx.meta['contextWindowPolicy'] = {
      thresholds: opts.thresholds ?? { warn: 0.55, soft: 0.7, hard: 0.85 },
      targetLoad: 0.65,
    };
    if (opts.cliff) {
      writePriceCliffMeta(
        ctx.meta,
        {
          cliffTokens: opts.cliff.cliffTokens,
          ...(opts.cliff.multiplier === undefined ? {} : { multiplier: opts.cliff.multiplier }),
          field: 'input',
        },
        priceCliffRouteForContext(ctx),
      );
    }
    return ctx;
  }

  async function cliff(overrides: Parameters<typeof cliffCtx>[0]): Promise<string> {
    const renderer = fakeRenderer();
    const cmd = buildContextCommand({ renderer } as never);
    const res = await cmd.run('cliff', cliffCtx(overrides));
    return res?.message ?? '';
  }

  it('says so plainly when the catalog publishes no tier for this route', async () => {
    const msg = await cliff({});
    expect(msg).toContain('none published');
    expect(msg).toContain('anthropic/claude-x');
    expect(msg).toContain('context.priceCliff');
  });

  it('reports the capped trigger, not the window-relative one, when it binds', async () => {
    const msg = await cliff({ cliff: { cliffTokens: 200_000, multiplier: 2 } });
    expect(msg).toContain('IN FORCE');
    // min(threshold x window, cliff x 0.95) — the cap wins on a 1M window.
    expect(msg).toContain('190,000');
    // ...and the number the user would have paid for is still shown, so the
    // saving is legible rather than implied.
    expect(msg).toContain('691,398');
    expect(msg).toContain('40,000');
  });

  it('does not claim a cap the window-relative ladder already beats', async () => {
    const msg = await cliff({ cliff: { cliffTokens: 900_000 } });
    expect(msg).toContain('Not in force');
    expect(msg).toContain('1,000,000');
    expect(msg).not.toContain('IN FORCE');
  });

  it('tells an unknown window apart from a beaten cliff', async () => {
    // No window at all: the cliff cannot be turned into a budget, so the advice
    // is to set one — not to lower a rung that never ran.
    const msg = await cliff({ maxContext: 0, cliff: { cliffTokens: 200_000 } });
    expect(msg).toContain('Cannot be applied');
    expect(msg).toContain('/context limit');
    expect(msg).not.toContain('Not in force');
  });
});
