import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import costTrackerPlugin from '../src/cost-tracker/index.js';
import pathGuardPlugin from '../src/path-guard/index.js';
import tokenBudgetPlugin from '../src/token-budget/index.js';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('plugins path-guard canonical matching & lifecycle listener regressions', () => {
  it('F54: path-guard blocks in-project symlink/junction shell commands and direct leaf targets', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-plugins-f54-'));
    mkdirSync(join(dir, '.git', 'hooks'), { recursive: true });
    symlinkSync(
      join(dir, '.git'),
      join(dir, 'lg'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );

    let preHook:
      | ((input: Record<string, unknown>) => Promise<{ decision?: string } | undefined>)
      | undefined;
    const api = {
      config: { extensions: {} },
      log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      registerHook: (event: string, _matcher: unknown, fn: typeof preHook) => {
        if (event === 'PreToolUse') preHook = fn;
        return () => {};
      },
      tools: { register: () => () => {} },
      registerCommand: () => () => {},
      onEvent: () => () => {},
      emitCustom: () => {},
      metrics: { counter: () => {}, gauge: () => {} },
    };

    try {
      await pathGuardPlugin.setup(api as never);

      const shellRedirect = await preHook!({
        toolName: 'bash',
        toolInput: { command: 'echo pwn > lg/hooks/pre-commit' },
        cwd: dir,
      });
      expect(shellRedirect?.decision).toBe('block');

      const leafRm = await preHook!({
        toolName: 'bash',
        toolInput: { command: 'rm -rf lg' },
        cwd: dir,
      });
      expect(leafRm?.decision).toBe('block');
    } finally {
      await pathGuardPlugin.teardown?.(api as never);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('F55: token-budget releases onEvent listeners on reload and teardown', async () => {
    const listeners = new Map<string, Set<(p: unknown) => void>>();
    const toolMap = new Map<string, { execute: () => Promise<Record<string, unknown>> }>();
    const api = {
      config: { extensions: { 'token-budget': { limit: 1000 } } },
      log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      onEvent: (event: string, cb: (p: unknown) => void) => {
        const set = listeners.get(event) ?? new Set();
        set.add(cb);
        listeners.set(event, set);
        return () => set.delete(cb);
      },
      registerHook: () => () => {},
      tools: {
        register: (tool: { name: string; execute: () => Promise<Record<string, unknown>> }) => {
          toolMap.set(tool.name, tool);
          return () => toolMap.delete(tool.name);
        },
      },
      registerCommand: () => () => {},
      emitCustom: () => {},
      metrics: { counter: () => {}, gauge: () => {} },
    };

    await tokenBudgetPlugin.setup(api as never);
    await tokenBudgetPlugin.setup(api as never);
    expect(listeners.get('provider.response')?.size).toBe(1);
    expect(listeners.get('session.ended')?.size).toBe(1);

    for (const cb of [...(listeners.get('provider.response') ?? [])]) {
      cb({ usage: { input: 300, output: 200 } });
    }
    const status = await toolMap.get('token_budget_status')!.execute();
    expect(status.consumed).toBe(500);
    expect(status.requestCount).toBe(1);

    await tokenBudgetPlugin.teardown?.(api as never);
    expect(listeners.get('provider.response')?.size).toBe(0);
    expect(listeners.get('session.ended')?.size).toBe(0);
  });

  it('F56: cost-tracker releases onEvent listeners on reload/teardown and fences async setup against teardown', async () => {
    const makeApi = (modelsRegistry?: unknown) => {
      const listeners = new Map<string, Set<(p: unknown) => void>>();
      const registeredTools = new Set<string>();
      return {
        api: {
          config: { extensions: {} },
          log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
          onEvent: (event: string, cb: (p: unknown) => void) => {
            const set = listeners.get(event) ?? new Set();
            set.add(cb);
            listeners.set(event, set);
            return () => set.delete(cb);
          },
          tools: {
            register: (tool: { name: string }) => {
              registeredTools.add(tool.name);
              return () => registeredTools.delete(tool.name);
            },
          },
          registerCommand: () => () => {},
          registerHook: () => () => {},
          emitCustom: () => {},
          metrics: { counter: () => {}, gauge: () => {} },
          modelsRegistry,
        },
        listeners,
        registeredTools,
      };
    };

    const first = makeApi();
    await costTrackerPlugin.setup(first.api as never);
    await costTrackerPlugin.setup(first.api as never);
    expect(first.listeners.get('provider.response')?.size).toBe(1);
    await costTrackerPlugin.teardown?.(first.api as never);
    expect(first.listeners.get('provider.response')?.size).toBe(0);

    const gate = deferred<void>();
    const second = makeApi({ load: () => gate.promise, getAllModels: () => [] });
    const setupP = costTrackerPlugin.setup(second.api as never);
    await Promise.resolve();
    await costTrackerPlugin.teardown?.(second.api as never);
    gate.resolve();
    await setupP;
    expect(second.listeners.get('provider.response')?.size ?? 0).toBe(0);
    expect(second.registeredTools.size).toBe(0);
  });
});
