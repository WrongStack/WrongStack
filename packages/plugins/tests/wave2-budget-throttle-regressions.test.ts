import { describe, expect, it } from 'vitest';
import tokenBudgetPlugin from '../src/token-budget/index.js';
import tokenThrottlePlugin from '../src/token-throttle/index.js';

describe('plugins Wave 2 regressions (F920, F921)', () => {
  it('clamps negative provider token usage to 0 so budget cannot roll back', async () => {
    const listeners = new Map<string, Array<(e: unknown) => void>>();
    let statusTool: { execute: (input: unknown) => Promise<unknown> } | undefined;
    const api = {
      config: {
        extensions: { 'token-budget': { limit: 1000, warnPercent: 80, stopPercent: 100 } },
      },
      onEvent: (name: string, fn: (e: unknown) => void) => {
        const arr = listeners.get(name) ?? [];
        arr.push(fn);
        listeners.set(name, arr);
        return () => {};
      },
      registerHook: () => () => {},
      tools: {
        register: (tool: { name: string; execute: (input: unknown) => Promise<unknown> }) => {
          if (tool.name === 'token_budget_status') statusTool = tool;
          return () => {};
        },
      },
      commands: { register: () => () => {} },
      extensions: { register: () => () => {} },
      emit: () => {},
      emitCustom: () => {},
      log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    };
    tokenBudgetPlugin.setup(api as never);
    const emit = (payload: unknown) => {
      for (const fn of listeners.get('provider.response') ?? []) fn(payload);
    };
    emit({ usage: { input: 900, output: 0 } });
    emit({ usage: { input: -500, output: -100 } });
    emit({ usage: { input: 200, output: 0 } });
    const status = (await statusTool!.execute({})) as { consumed: number; stopFired: boolean };
    tokenBudgetPlugin.teardown?.(api as never);
    expect(status.consumed).toBe(1100);
    expect(status.stopFired).toBe(true);
  });

  it('rejects Infinity in token-throttle config and falls back to finite defaults', async () => {
    let statusTool: { execute: (input: unknown) => Promise<unknown> } | undefined;
    const api = {
      config: {
        extensions: {
          'token-throttle': {
            tokensPerMinute: Number.POSITIVE_INFINITY,
            maxDelayMs: Number.POSITIVE_INFINITY,
            charsPerToken: Number.POSITIVE_INFINITY,
          },
        },
      },
      onEvent: () => () => {},
      registerHook: () => () => {},
      tools: {
        register: (tool: { name: string; execute: (input: unknown) => Promise<unknown> }) => {
          if (tool.name === 'token_throttle_status') statusTool = tool;
          return () => {};
        },
      },
      commands: { register: () => () => {} },
      extensions: { register: () => () => {} },
      emit: () => {},
      emitCustom: () => {},
      log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    };
    tokenThrottlePlugin.setup(api as never);
    const raw = await statusTool!.execute({});
    tokenThrottlePlugin.teardown?.(api as never);
    const parsed = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Record<string, unknown>;
    expect(parsed['tokensPerMinute']).toBe(100_000);
    expect(parsed['maxDelayMs']).toBe(30_000);
  });
});
