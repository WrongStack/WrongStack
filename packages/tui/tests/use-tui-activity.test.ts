import { render } from 'ink-testing-library';
import React, { act, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTuiActivity } from '../src/hooks/use-tui-activity.js';
import { Text } from '../src/ink.js';
import { useElapsedMs } from '../src/second-clock.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const heapWatchdogMocks = vi.hoisted(() => ({
  start: vi.fn((_options: unknown) => async () => {}),
}));
const storageMocks = vi.hoisted(() => ({ loadGoal: vi.fn() }));
const fsMocks = vi.hoisted(() => ({ stat: vi.fn() }));

vi.mock('@wrongstack/core/storage', () => ({ loadGoal: storageMocks.loadGoal }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, stat: fsMocks.stat };
});
vi.mock('../src/heap-watchdog.js', () => ({
  startHeapWatchdog: heapWatchdogMocks.start,
  startSharedHeapWatchdog: heapWatchdogMocks.start,
  takeHeapSample: () => ({
    ts: '2026-07-15T00:00:00.000Z',
    rss: 0,
    heapUsed: 0,
    heapTotal: 0,
    external: 0,
    heapLimit: 0,
    load: 0,
  }),
}));

const stateRef = {
  current: { entries: [], runningTools: new Set() },
} as never;
const agentContext = { state: { messages: [] }, session: { id: 'test-session' } } as never;
const dispatchMock = vi.fn();
const dispatch = dispatchMock as never;
const attachments = {} as never;
const builderRef = { current: null } as never;

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

function ActivityHarness({
  status,
  projectRoot = '',
}: {
  status: 'idle' | 'running' | 'streaming' | 'aborting';
  projectRoot?: string | undefined;
}): React.ReactElement {
  const result = useTuiActivity({
    status,
    fleet: {},
    thinkingWord: 'thinking',
    projectRoot,
    stateRef,
    agentContext,
    dispatch,
    attachments,
    builderRef,
  });
  // The hook hands the elapsed computation to the shared 1s leaf clock;
  // the harness mirrors what the composer top rail does with the pair.
  const workingTimeMs = useElapsedMs(result.workingTimeBase, result.workingStartedAt);
  return React.createElement(Text, null, workingTimeMs);
}

function harness(status: 'idle' | 'running' | 'streaming' | 'aborting'): React.ReactElement {
  return React.createElement(StrictMode, null, React.createElement(ActivityHarness, { status }));
}

/**
 * The goal refresh stats the file before reading it, so a tick only reaches
 * `loadGoal` when mtime/size moved. Default the stat to a fresh mtime per call
 * so tests about the *read* path see one read per tick; tests about the gate
 * itself pin the fingerprint instead.
 */
let goalMtime = 0;
function stubGoalStat(options: { changing: boolean }): void {
  fsMocks.stat.mockImplementation(async () => ({
    mtimeMs: options.changing ? ++goalMtime : 1,
    size: 10,
  }));
}

beforeEach(() => {
  goalMtime = 0;
  stubGoalStat({ changing: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  storageMocks.loadGoal.mockReset();
  fsMocks.stat.mockReset();
});

interface WatchdogOptions {
  collectStats?: (() => Record<string, number>) | undefined;
}

function latestWatchdogOptions(): WatchdogOptions {
  const call = heapWatchdogMocks.start.mock.calls.at(-1);
  if (!call) throw new Error('startSharedHeapWatchdog was not called');
  return call[0] as WatchdogOptions;
}

describe('useTuiActivity foreground working time', () => {
  /** Ink 7.1.1 writes content and trailing whitespace as separate frames;
   *  return the last frame with non-whitespace content. */
  function lastVisibleFrame(view: ReturnType<typeof render>): string {
    const f = view.lastFrame() ?? '';
    if (f.trim().length > 0) return f.trim();
    // Fall back to scanning frames for content
    for (let i = view.frames.length - 1; i >= 0; i--) {
      const candidate = view.frames[i];
      if (candidate && candidate.trim().length > 0) return candidate.trim();
    }
    return f;
  }

  it('collects only shallow watchdog cardinalities', () => {
    const hostileEntry = {
      get text(): never {
        throw new Error('history element was traversed');
      },
    };
    const localStateRef = {
      current: {
        entries: [hostileEntry],
        runningTools: new Map([['tool-1', {}]]),
        fleet: { agent: { status: 'running' } },
        queue: [{ id: 1 }],
        inputHistory: ['one', 'two'],
      },
    } as never;
    const hostileMessage = {
      get content(): never {
        throw new Error('message element was traversed');
      },
    };
    const localAgentContext = {
      state: { messages: [hostileMessage] },
      session: { id: 'test-session' },
    } as never;

    function StatsHarness(): React.ReactElement {
      useTuiActivity({
        status: 'idle',
        fleet: {},
        thinkingWord: 'thinking',
        projectRoot: '',
        stateRef: localStateRef,
        agentContext: localAgentContext,
        dispatch,
        attachments,
        builderRef,
      });
      return React.createElement(Text, null, 'stats');
    }

    let view!: ReturnType<typeof render>;
    act(() => {
      view = render(React.createElement(StatsHarness));
    });
    const stats = latestWatchdogOptions().collectStats?.();
    expect(stats).toEqual({
      surface: 'tui',
      sessionId: 'test-session',
      historyEntries: 1,
      messages: 1,
      runningTools: 1,
      stdoutQueued: expect.any(Number),
      fleetSize: 1,
      queued: 1,
      inputHistory: 2,
      toolStreamChars: 0,
      appRenders: expect.any(Number),
      providerTextDeltaEvents: expect.any(Number),
      providerTextDeltaChars: expect.any(Number),
      providerThinkingDeltaEvents: expect.any(Number),
      providerThinkingDeltaChars: expect.any(Number),
      providerResponses: expect.any(Number),
      toolProgressEvents: expect.any(Number),
      toolProgressChars: expect.any(Number),
      toolExecutedEvents: expect.any(Number),
      toolOutputBytes: expect.any(Number),
      streamFlushes: expect.any(Number),
      historyRetainedEntries: expect.any(Number),
      historyGroupedEntries: expect.any(Number),
      historyMountedGroups: expect.any(Number),
      historyMountedEntries: expect.any(Number),
      historyCachedGroups: expect.any(Number),
      historyMeasuredGroups: expect.any(Number),
      historyViewportRows: expect.any(Number),
      historyTotalRows: expect.any(Number),
      attachments: 0,
      builderRefs: 0,
      directorInFlight: 0,
    });
    act(() => view.unmount());
  });

  it('counts committed working spells without resets or idle gaps', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-15T00:00:00.000Z'));
    let view!: ReturnType<typeof render>;
    act(() => {
      view = render(harness('idle'));
    });

    act(() => {
      vi.setSystemTime(new Date('2026-07-15T00:00:01.000Z'));
      view.rerender(harness('running'));
    });
    act(() => vi.advanceTimersByTime(2_000));
    expect(lastVisibleFrame(view)).toBe('2000');

    act(() => view.rerender(harness('streaming')));
    act(() => vi.advanceTimersByTime(1_000));
    expect(lastVisibleFrame(view)).toBe('3000');

    act(() => view.rerender(harness('idle')));
    act(() => vi.advanceTimersByTime(1_000));
    expect(lastVisibleFrame(view)).toBe('3000');

    act(() => view.rerender(harness('running')));
    act(() => vi.advanceTimersByTime(2_000));
    expect(lastVisibleFrame(view)).toBe('5000');

    act(() => view.unmount());
  });

  it('does not dispatch an unchanged null goal summary', async () => {
    vi.useFakeTimers();
    storageMocks.loadGoal.mockResolvedValue(null);

    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(
        React.createElement(ActivityHarness, { status: 'idle', projectRoot: 'project' }),
      );
      await Promise.resolve();
    });
    expect(storageMocks.loadGoal).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(10_000);
      await Promise.resolve();
    });

    const nullGoalActions = dispatchMock.mock.calls
      .map(([action]) => action as { type?: string; summary?: unknown })
      .filter((action) => action.type === 'goalSummary' && action.summary === null);
    expect(storageMocks.loadGoal).toHaveBeenCalledTimes(2);
    expect(nullGoalActions).toHaveLength(1);
    act(() => view.unmount());
  });

  it('ignores a stale goal load that resolves after a newer refresh', async () => {
    vi.useFakeTimers();
    const stale = deferred<unknown>();
    const fresh = deferred<unknown>();
    storageMocks.loadGoal.mockReturnValueOnce(stale.promise).mockReturnValueOnce(fresh.promise);

    // The stat gate puts a microtask in front of `loadGoal`, so each step has
    // to flush before the call count is observable.
    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(
        React.createElement(ActivityHarness, { status: 'idle', projectRoot: 'project' }),
      );
      await Promise.resolve();
    });
    expect(storageMocks.loadGoal).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(10_000);
      await Promise.resolve();
    });
    expect(storageMocks.loadGoal).toHaveBeenCalledTimes(2);

    await act(async () => {
      fresh.resolve({ goal: 'fresh', iterations: 2, progress: 50, deliverables: [] });
      await fresh.promise;
    });
    await act(async () => {
      stale.resolve({ goal: 'stale', iterations: 1, progress: 10, deliverables: [] });
      await stale.promise;
    });

    const goalActions = dispatchMock.mock.calls
      .map(([action]) => action as { type?: string; summary?: { goal?: string } })
      .filter((action) => action.type === 'goalSummary');
    expect(goalActions).toHaveLength(1);
    expect(goalActions[0]?.summary?.goal).toBe('fresh');
    act(() => view.unmount());
  });

  // Regression: the 10s shell tick used to call `loadGoal` unconditionally,
  // so a project with a goal file paid a read + JSON parse six times a minute
  // forever. The summary fingerprint only ever gated the dispatch.
  it('does not re-read the goal file while mtime and size are unchanged', async () => {
    vi.useFakeTimers();
    stubGoalStat({ changing: false });
    storageMocks.loadGoal.mockResolvedValue({
      goal: 'ship it',
      iterations: 1,
      progress: 10,
      deliverables: [],
    });

    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(
        React.createElement(ActivityHarness, { status: 'idle', projectRoot: 'project' }),
      );
      await Promise.resolve();
    });
    expect(storageMocks.loadGoal).toHaveBeenCalledTimes(1);

    for (let tick = 0; tick < 3; tick++) {
      await act(async () => {
        vi.advanceTimersByTime(10_000);
        await Promise.resolve();
      });
    }

    expect(fsMocks.stat).toHaveBeenCalledTimes(4);
    expect(storageMocks.loadGoal).toHaveBeenCalledTimes(1);
    act(() => view.unmount());
  });

  // A project with no goal file must not pay a read per tick either, and must
  // still clear the chip exactly once rather than on every tick.
  it('clears the goal summary once when the goal file is missing', async () => {
    vi.useFakeTimers();
    fsMocks.stat.mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));

    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(
        React.createElement(ActivityHarness, { status: 'idle', projectRoot: 'project' }),
      );
      await Promise.resolve();
    });

    for (let tick = 0; tick < 3; tick++) {
      await act(async () => {
        vi.advanceTimersByTime(10_000);
        await Promise.resolve();
      });
    }

    const nullGoalActions = dispatchMock.mock.calls
      .map(([action]) => action as { type?: string; summary?: unknown })
      .filter((action) => action.type === 'goalSummary' && action.summary === null);
    expect(nullGoalActions).toHaveLength(1);
    expect(storageMocks.loadGoal).not.toHaveBeenCalled();
    act(() => view.unmount());
  });

  // Regression: the stat fingerprint used to be committed BEFORE `loadGoal`
  // ran, so a read that failed transiently (EBUSY while another wstack holds
  // the file on Windows, or a parse of a partially-written goal) was never
  // retried until mtime/size moved again — the goal chip stayed stale even
  // though the very next tick saw a perfectly readable, unchanged file. The
  // sibling task poll (use-statusbar-view-model) clears its gate on failure
  // for exactly this reason; the fingerprint may only be consumed by a read
  // that actually produced a goal (or a confirmed-missing file).
  it('retries the goal read after a failed load while the stat is unchanged', async () => {
    vi.useFakeTimers();
    stubGoalStat({ changing: false });
    storageMocks.loadGoal
      .mockRejectedValueOnce(Object.assign(new Error('file busy'), { code: 'EBUSY' }))
      .mockResolvedValue({ goal: 'ship it', iterations: 1, progress: 10, deliverables: [] });

    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(
        React.createElement(ActivityHarness, { status: 'idle', projectRoot: 'project' }),
      );
      await Promise.resolve();
    });
    expect(storageMocks.loadGoal).toHaveBeenCalledTimes(1); // first read failed
    expect(fsMocks.stat).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(10_000);
      await Promise.resolve();
    });

    // The file is readable again and its mtime/size never changed — the next
    // tick must retry the read and surface the goal instead of skipping it.
    expect(fsMocks.stat).toHaveBeenCalledTimes(2);
    expect(storageMocks.loadGoal).toHaveBeenCalledTimes(2);

    const goalActions = dispatchMock.mock.calls
      .map(([action]) => action as { type?: string; summary?: { goal?: string } })
      .filter((action) => action.type === 'goalSummary' && action.summary?.goal === 'ship it');
    expect(goalActions).toHaveLength(1);
    act(() => view.unmount());
  });
});

describe('useTuiActivity elapsed clock handoff', () => {
  // Regression: useTuiActivity used to own an App-scope 1s useAnimation tick
  // (and before that, TWO independent intervals), re-rendering the whole App
  // shell every second during any work. The shell now only accumulates the
  // base/start pairs on spell transitions; the per-second repaint belongs to
  // the leaves via the shared clock in second-clock.ts (pinned separately in
  // second-clock.test.ts and the LiveRefiningPanel tests).
  function ClockHarness({
    status,
  }: {
    status: 'idle' | 'running' | 'streaming' | 'aborting';
  }): React.ReactElement {
    const result = useTuiActivity({
      status,
      fleet: {},
      thinkingWord: 'thinking',
      projectRoot: '',
      stateRef,
      agentContext,
      dispatch,
      attachments,
      builderRef,
    });
    return React.createElement(
      Text,
      null,
      `base=${result.workingTimeBase} live=${result.workingStartedAt !== null}`,
    );
  }

  it('exposes a live start while running and freezes the base on idle', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-15T00:00:00.000Z'));
    let view!: ReturnType<typeof render>;
    act(() => {
      view = render(React.createElement(ClockHarness, { status: 'idle' }));
    });
    expect(view.lastFrame()?.trim()).toBe('base=0 live=false');

    act(() => {
      vi.setSystemTime(new Date('2026-07-15T00:00:01.000Z'));
      view.rerender(React.createElement(ClockHarness, { status: 'running' }));
    });
    expect(view.lastFrame()?.trim()).toBe('base=0 live=true');

    // While the spell is merely ongoing, the hook's own output must not
    // change per tick — only spell transitions move it.
    act(() => vi.advanceTimersByTime(3_000));
    expect(view.lastFrame()?.trim()).toBe('base=0 live=true');

    act(() => {
      vi.setSystemTime(new Date('2026-07-15T00:00:04.000Z'));
      view.rerender(React.createElement(ClockHarness, { status: 'idle' }));
    });
    expect(view.lastFrame()?.trim()).toBe('base=3000 live=false');
    act(() => view.unmount());
  });
});

it.each([true, false])(
  'pauses CPU history while hidden (clock visible: %s)',
  async (clockVisible) => {
    vi.useFakeTimers();
    const samples = vi.fn();
    function Probe({ visible }: { visible: boolean }) {
      const activity = useTuiActivity({
        status: 'idle',
        fleet: {},
        thinkingWord: 'thinking',
        projectRoot: '/test',
        stateRef,
        agentContext,
        dispatch,
        attachments,
        builderRef,
        metricsVisible: visible,
        clockVisible,
      });
      samples(activity.cpuPercent, activity.cpuHistory.length);
      return null;
    }
    const probe = (visible: boolean) => React.createElement(Probe, { visible });
    const tick = () =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(10000);
      });
    let view: ReturnType<typeof render>;
    await act(async () => {
      view = render(probe(true));
    });
    try {
      await tick();
      expect(samples).toHaveBeenLastCalledWith(expect.any(Number), 1);
      act(() => view.rerender(probe(false)));
      await tick();
      expect(samples).toHaveBeenLastCalledWith(undefined, 1);
      act(() => view.rerender(probe(true)));
      expect(samples).toHaveBeenLastCalledWith(undefined, 1);
      await tick();
      expect(samples).toHaveBeenLastCalledWith(expect.any(Number), 2);
    } finally {
      act(() => view.unmount());
    }
  },
);

it('skips hidden sidebar samples and shell renders while still polling the goal', async () => {
  vi.useFakeTimers();
  const renders = vi.fn();
  function Probe({ visible }: { visible: boolean }) {
    const options = {
      status: 'idle' as const,
      fleet: {},
      thinkingWord: 'thinking',
      projectRoot: '/test',
      stateRef,
      agentContext,
      dispatch,
      attachments,
      builderRef,
      metricsVisible: visible,
      clockVisible: visible,
    };
    const activity = useTuiActivity(options);
    renders(activity.processMemory);
    return null;
  }
  let view: ReturnType<typeof render>;
  await act(async () => {
    view = render(React.createElement(Probe, { visible: false }));
  });
  try {
    expect(renders).toHaveBeenLastCalledWith(undefined);
    const initial = renders.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20000);
    });
    expect(renders).toHaveBeenCalledTimes(initial);
    expect(fsMocks.stat.mock.calls.length).toBeGreaterThanOrEqual(3);
    act(() => view.rerender(React.createElement(Probe, { visible: true })));
    expect(renders).toHaveBeenLastCalledWith({
      rss: expect.any(Number),
      heapUsed: expect.any(Number),
      load: expect.any(Number),
    });
  } finally {
    act(() => view.unmount());
  }
});
