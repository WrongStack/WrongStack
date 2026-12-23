import type { Compactor } from '@wrongstack/contracts/types/compactor';
import type { Context } from '../../src/core/context.js';

export function mockContext(_tokenEstimate: number): Context {
  const ctx = {
    messages: [],
    todos: [],
    readFiles: new Set(),
    fileMtimes: new Map(),
    systemPrompt: [],
    provider: {},
    // Compaction emits agent events, and every one names the owning session.
    session: { id: '2026-08-26/sess_01TESTAUTOCOMPACTION00000' },
    signal: new AbortController().signal,
    tokenCounter: {},
    cwd: '/tmp',
    projectRoot: '/tmp',
    model: 'test',
    tools: [],
    meta: {},
    clearFileTracking: () => {},
  } as never as Context;
  let revision = 0;
  Object.defineProperty(ctx, 'state', {
    value: {
      get revision() {
        return revision;
      },
      replaceMessages(messages: Context['messages']) {
        ctx.messages = messages;
        revision++;
      },
    },
  });
  return ctx;
}

export function mockCompactor(): Compactor & {
  compactCalls: { ctx: Context; aggressive: boolean }[];
} {
  return {
    compactCalls: [],
    async compact(ctx, opts = {}) {
      this.compactCalls.push({ ctx, aggressive: opts.aggressive ?? false });
      return {
        before: 1000,
        after: 800,
        fullRequestTokensBefore: 1000,
        fullRequestTokensAfter: 800,
        reductions: [],
      };
    },
  };
}

export function simpleEstimator(tokens: number): (ctx: Context) => number {
  return () => tokens;
}
