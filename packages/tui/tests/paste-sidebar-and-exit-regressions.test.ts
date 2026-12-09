import { EventEmitter } from 'node:events';
import { EventBus } from '@wrongstack/contracts/kernel';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/run-tui-session.js', () => ({
  setupTuiSession: () => ({
    register: () => Promise.resolve(),
    unregister: () => undefined,
  }),
}));

import { routePastePipeline } from '../src/key-routes/key-route-paste.js';
import { routeSidebarFocusScroll } from '../src/key-routes/key-route-pointer.js';
import { createExitOrchestrator } from '../src/run-tui-exits.js';
import type { RunTuiOptions } from '../src/run-tui-options.js';

function makeOrchestrator(clearProgramResume = vi.fn()) {
  const stdout = { write: vi.fn(() => true) } as unknown as NodeJS.WriteStream;
  const inkStdin = new EventEmitter() as unknown as NodeJS.ReadStream;
  const lifecycle = { release: vi.fn(), reset: vi.fn() } as never;
  const opts = {
    projectRoot: process.cwd(),
    events: new EventBus(),
    agent: {
      ctx: {
        agentId: 'test-agent',
        meta: {},
        session: { id: 'sess-tui-reg', close: vi.fn(async () => {}), flushSync: vi.fn() },
      },
    },
  } as unknown as RunTuiOptions;

  const orch = createExitOrchestrator({
    opts,
    stdout,
    inkStdin,
    lifecycle,
    stopTitle: vi.fn(),
    restoreTrace: vi.fn(),
    disposeSyncStdout: vi.fn(),
    clearProgramResume,
  });
  orch.setInkInstance({ unmount: vi.fn() } as never);
  let resolveRun!: (code: number) => void;
  const runPromise = new Promise<number>((resolve) => {
    resolveRun = resolve;
  });
  orch.attachResolve(resolveRun);
  return { orch, runPromise, clearProgramResume };
}

describe('tui paste sidebar focus & exit orchestrator regressions', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('F66: routePastePipeline does not dispatch toggleSidebarFocus for non-paste keystrokes', async () => {
    const actions: Array<{ type: string }> = [];
    const ctx = {
      state: { sidebarFocused: true, sidebarScrollOffset: 0 },
      dispatch: (a: { type: string }) => actions.push(a),
      pasteAccumRef: { current: null },
      pasteFlushTimerRef: { current: null },
      tryPickerKey: () => false,
      commitPaste: async () => {},
    } as never;

    const handledByPaste = await routePastePipeline(ctx, 'a', false);
    expect(handledByPaste).toBe(false);
    expect(actions).toEqual([]);

    routeSidebarFocusScroll(ctx, 'a', {} as never);
    expect(actions.filter((a) => a.type === 'toggleSidebarFocus')).toHaveLength(1);
  });

  it('F67: repeated requestExit() clears the previous hardExitTimer so settle() leaves zero timers', async () => {
    vi.useFakeTimers();
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const { orch, runPromise } = makeOrchestrator();

    orch.requestExit(0);
    orch.requestExit(0);
    orch.settle(0);
    await runPromise;

    vi.advanceTimersByTime(5_000);
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it('F68: settle(nonZeroCode) does not invoke clearProgramResume', async () => {
    const {
      orch: failOrch,
      runPromise: failPromise,
      clearProgramResume: failClear,
    } = makeOrchestrator();
    failOrch.settle(1);
    expect(await failPromise).toBe(1);
    expect(failClear).not.toHaveBeenCalled();

    const { orch: okOrch, runPromise: okPromise, clearProgramResume: okClear } = makeOrchestrator();
    okOrch.settle(0);
    expect(await okPromise).toBe(0);
    expect(okClear).toHaveBeenCalledTimes(1);
  });
});
