// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Action, reducer } from '../src/app-reducer.js';
import { useBugHuntLoop } from '../src/hooks/use-bug-hunt-loop.js';
import { createTestState } from './helpers/create-test-state.js';

describe('useBugHuntLoop', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([1, 7])('caps a 25-round hunt at round %s on stop and lets it finish', (round) => {
    vi.useFakeTimers();
    let state = createTestState();
    const dispatch = (action: Action): void => {
      state = reducer(state, action);
    };
    const submit = vi.fn<(command: string) => void>();
    const { result } = renderHook(() => useBugHuntLoop(dispatch, submit));
    act(() => result.current.onBugHuntStarted('/bughunt --rounds 25 packages/tui', 25));
    for (let completed = 1; completed < round; completed++) {
      act(() => result.current.onRunFinished('done'));
      act(() => vi.runOnlyPendingTimers());
      result.current.consumeReplay(submit.mock.lastCall![0]);
    }
    submit.mockClear();

    act(() => result.current.stopAfterCurrentRound());
    expect(state.bugHuntRunning).toEqual({ currentRound: round, totalRounds: round });
    expect(result.current.shouldSuppressNextSteps()).toBe(true);
    // Repeating stop must not spend a round or schedule a continuation.
    act(() => result.current.stopAfterCurrentRound());
    expect(submit).not.toHaveBeenCalled();

    act(() => result.current.onRunFinished('done'));
    act(() => vi.runOnlyPendingTimers());
    expect(state.bugHuntRunning).toBeNull();
    expect(submit).not.toHaveBeenCalled();
    expect(result.current.shouldSuppressNextSteps()).toBe(false);

    // The same original command can start a fresh hunt with its full budget.
    act(() => result.current.onBugHuntStarted('/bughunt --rounds 25 packages/tui', 25));
    expect(state.bugHuntRunning).toEqual({ currentRound: 1, totalRounds: 25 });
  });

  it('cancels a deferred next round when stop arrives between rounds', () => {
    vi.useFakeTimers();
    const dispatch = vi.fn<(action: Action) => void>();
    const submit = vi.fn<(command: string) => void>();
    const { result } = renderHook(() => useBugHuntLoop(dispatch, submit));
    act(() => result.current.onBugHuntStarted('/bughunt --rounds 25', 25));
    act(() => result.current.onRunFinished('done'));
    act(() => result.current.stopAfterCurrentRound());
    act(() => vi.runOnlyPendingTimers());
    expect(submit).not.toHaveBeenCalled();
    expect(result.current.shouldSuppressNextSteps()).toBe(false);
    expect(result.current.consumeReplay("This is round 2/25; we're continuing the bug hunt.")).toBe(
      false,
    );
    expect(dispatch).toHaveBeenCalledWith({ type: 'bugHuntRunningClose' });
  });

  it('reports stop with no active hunt and leaves later runs alone', () => {
    const dispatch = vi.fn<(action: Action) => void>();
    const submit = vi.fn<(command: string) => void>();
    const { result } = renderHook(() => useBugHuntLoop(dispatch, submit));
    act(() => result.current.stopAfterCurrentRound());
    expect(dispatch).toHaveBeenCalledWith({
      type: 'addEntry',
      entry: { kind: 'info', text: 'No active Proof-Driven Bug Hunter run to stop.' },
    });
    expect(result.current.shouldSuppressNextSteps()).toBe(false);
    expect(submit).not.toHaveBeenCalled();
  });

  it.each(['clear', 'unmount', 'replacement', 'abort'] as const)(
    'cancels a scheduled continuation on %s before it can submit',
    (transition) => {
      vi.useFakeTimers();
      const dispatch = vi.fn<(action: Action) => void>();
      const submit = vi.fn<(command: string) => void>();
      const { result, rerender, unmount } = renderHook(
        ({ gen }) => useBugHuntLoop(dispatch, submit, gen),
        { initialProps: { gen: 0 } },
      );
      act(() => result.current.onBugHuntStarted('/bughunt --rounds 3 packages/tui', 3));
      act(() => result.current.onRunFinished('done'));
      expect(submit).not.toHaveBeenCalled();

      act(() => {
        if (transition === 'clear') rerender({ gen: 1 });
        else if (transition === 'unmount') unmount();
        else if (transition === 'replacement')
          result.current.onBugHuntStarted('/bughunt --rounds 2 packages/core', 2);
        else result.current.onRunFinished('aborted');
      });
      act(() => vi.runOnlyPendingTimers());
      expect(submit).not.toHaveBeenCalled();
      expect(
        result.current.consumeReplay(
          "This is round 2/3; we're continuing the bug hunt. Stay within the original scope: packages/tui.",
        ),
      ).toBe(false);
    },
  );

  it('ignores duplicate completion while the next round is still scheduled', () => {
    vi.useFakeTimers();
    const dispatch = vi.fn<(action: Action) => void>();
    const submit = vi.fn<(command: string) => void>();
    const { result } = renderHook(() => useBugHuntLoop(dispatch, submit));
    act(() => result.current.onBugHuntStarted('/bughunt --rounds 3', 3));
    act(() => {
      result.current.onRunFinished('done');
      result.current.onRunFinished('done');
    });
    act(() => vi.runOnlyPendingTimers());
    expect(submit).toHaveBeenCalledExactlyOnceWith(
      "This is round 2/3; we're continuing the bug hunt.",
    );
  });

  it('keeps the original 25-round budget across re-submissions and never opens a 26th prompt', () => {
    vi.useFakeTimers();
    const dispatch = vi.fn<(action: Action) => void>();
    const submit = vi.fn<(command: string) => void>();
    const command = '/bughunt --rounds 25 packages/tui';
    const { result } = renderHook(() => useBugHuntLoop(dispatch, submit));

    act(() => result.current.onBugHuntStarted(command, 25));
    expect(dispatch).toHaveBeenCalledWith({
      type: 'bugHuntRunningOpen',
      info: { currentRound: 1, totalRounds: 25 },
    });

    for (let round = 1; round < 25; round++) {
      act(() => result.current.onRunFinished('done'));
      act(() => vi.runOnlyPendingTimers());
      const continuation = `This is round ${round + 1}/25; we're continuing the bug hunt. Stay within the original scope: packages/tui.`;
      expect(submit).toHaveBeenLastCalledWith(continuation);
      expect(result.current.consumeReplay(continuation)).toBe(true);
      expect(result.current.consumeReplay(continuation)).toBe(false);
      expect(dispatch).toHaveBeenCalledWith({
        type: 'bugHuntRunningOpen',
        info: { currentRound: round + 1, totalRounds: 25 },
      });
    }

    act(() => result.current.onRunFinished('done'));

    expect(submit).toHaveBeenCalledTimes(24);
    expect(submit).toHaveBeenNthCalledWith(
      24,
      "This is round 25/25; we're continuing the bug hunt. Stay within the original scope: packages/tui.",
    );
    expect(dispatch).toHaveBeenCalledWith({
      type: 'addEntry',
      entry: {
        kind: 'info',
        text: 'Proof-Driven Bug Hunter completed 25/25 requested rounds.',
      },
    });
    expect(
      dispatch.mock.calls
        .map(([action]) => action)
        .filter((action) => action.type === 'bugHuntContinueOpen'),
    ).toHaveLength(0);
    expect(
      dispatch.mock.calls
        .map(([action]) => action)
        .filter((action) => action.type === 'bugHuntRunningOpen'),
    ).toHaveLength(25);
    expect(
      dispatch.mock.calls
        .map(([action]) => action)
        .filter((action) => action.type === 'bugHuntRunningClose'),
    ).toHaveLength(25);
  });

  it('continues an unscoped multi-round hunt without repeating the slash command', () => {
    vi.useFakeTimers();
    const dispatch = vi.fn<(action: Action) => void>();
    const submit = vi.fn<(command: string) => void>();
    const { result } = renderHook(() => useBugHuntLoop(dispatch, submit));

    act(() => result.current.onBugHuntStarted('/bughunt --rounds 3', 3));
    act(() => result.current.onRunFinished('done'));
    act(() => vi.runOnlyPendingTimers());

    const continuation = "This is round 2/3; we're continuing the bug hunt.";
    expect(submit).toHaveBeenCalledWith(continuation);
    expect(result.current.consumeReplay(continuation)).toBe(true);
  });

  it('finishes plain /bughunt after one round without opening or submitting a continuation', () => {
    vi.useFakeTimers();
    const dispatch = vi.fn<(action: Action) => void>();
    const submit = vi.fn<(command: string) => void>();
    const { result } = renderHook(() => useBugHuntLoop(dispatch, submit));

    act(() => result.current.onBugHuntStarted('/bughunt'));
    act(() => result.current.onRunFinished('done'));
    act(() => vi.runOnlyPendingTimers());

    expect(submit).not.toHaveBeenCalled();
    expect(result.current.shouldSuppressNextSteps()).toBe(false);
    expect(
      dispatch.mock.calls
        .map(([action]) => action)
        .filter((action) => action.type === 'bugHuntContinueOpen'),
    ).toHaveLength(0);
    expect(dispatch).toHaveBeenCalledWith({
      type: 'addEntry',
      entry: {
        kind: 'info',
        text: 'Proof-Driven Bug Hunter completed its single round.',
      },
    });
  });

  // Regression: /clear must end the hunt. The reducer half (bugHuntRunning /
  // bugHuntContinue) is reset by 'clearHistory', but the hook's refs live
  // outside the reducer — and a mid-round /clear bumps sessionGeneration so
  // run-blocks-controller drops the in-flight run BEFORE onRunFinished fires.
  // Without the historyGen-reactive reset, shouldSuppressNextSteps() stayed
  // true forever (silently disabling next-steps suggestions/predictions) and
  // an armed replay marker could swallow the echo of the user's next
  // identical command. App passes state.historyGen; a bump resets both refs.
  it('resets the active hunt and pending replay when /clear bumps historyGen', () => {
    vi.useFakeTimers();
    let state = createTestState();
    const dispatch = (action: Action): void => {
      state = reducer(state, action);
    };
    const submitted: string[] = [];
    const command = '/bughunt packages/tui';
    const initialGen = state.historyGen;

    const { result, rerender } = renderHook(
      ({ gen }: { gen: number }) =>
        useBugHuntLoop(
          dispatch,
          (cmd) => {
            submitted.push(cmd);
          },
          gen,
        ),
      { initialProps: { gen: initialGen } },
    );

    act(() => result.current.onBugHuntStarted(command, 3));
    expect(result.current.shouldSuppressNextSteps()).toBe(true);

    // Round done → automatic replay is scheduled without filling the composer.
    act(() => result.current.onRunFinished('done'));
    act(() => vi.runOnlyPendingTimers());
    expect(submitted).toEqual([
      "This is round 2/3; we're continuing the bug hunt. Stay within the original scope: packages/tui.",
    ]);

    // /clear (real reducer) + the App re-render carrying the bumped generation.
    act(() => dispatch({ type: 'clearHistory' }));
    expect(state.bugHuntRunning).toBeNull();
    expect(state.bugHuntContinue).toBeNull();
    act(() => rerender({ gen: state.historyGen }));

    expect(result.current.shouldSuppressNextSteps()).toBe(false);
    expect(result.current.consumeReplay(command)).toBe(false);

    // A fresh hunt after /clear starts at round 1 with no stale budget.
    act(() => result.current.onBugHuntStarted(command, 3));
    expect(state.bugHuntRunning?.currentRound).toBe(1);
  });

  it('preserves target scope across continuation rounds for extended hunt commands (/sechunt)', () => {
    vi.useFakeTimers();
    const dispatch = vi.fn<(action: Action) => void>();
    const submit = vi.fn<(command: string) => void>();
    const { result } = renderHook(() => useBugHuntLoop(dispatch, submit));

    act(() => result.current.onBugHuntStarted('/sechunt --rounds 3 packages/tools', 3));
    act(() => result.current.onRunFinished('done'));
    act(() => vi.runOnlyPendingTimers());

    expect(submit).toHaveBeenCalledWith(
      "This is round 2/3; we're continuing the bug hunt. Stay within the original scope: packages/tools.",
    );
  });
});
