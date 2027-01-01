import { describe, expect, it } from 'vitest';
import { boundPersistedMessages } from '../src/stores/chat-retention.js';
import { shallow, totalsBySession } from '../src/stores/fleet-selectors.js';
import { useMemoryInjectorTraceStore } from '../src/stores/memory-injector-store.js';
import { createThrottledPersistStorage } from '../src/stores/throttled-storage.js';
import { pendingUserInputForSession, useUserInputStore } from '../src/stores/user-input-store.js';

describe('Wave 9 webui store regressions (F1109, F1110, F1112, F1113, F1114)', () => {
  it('F1109: useUserInputStore.resolve preserves __proto__ queue without mutating prototype', () => {
    useUserInputStore.getState().reset();
    useUserInputStore
      .getState()
      .enqueue({ sessionId: '__proto__', request: { id: 'r1', prompt: 'p' } as never });
    useUserInputStore.getState().resolve('unrelated');
    expect(
      pendingUserInputForSession(useUserInputStore.getState().queues, '__proto__'),
    ).not.toBeNull();
    expect(Object.getPrototypeOf(useUserInputStore.getState().queues)).toBe(Object.prototype);
  });

  it('F1110: memory-injector-store guards Object.prototype keys in applyContextSnapshot', () => {
    const s = useMemoryInjectorTraceStore.for('s1');
    s.getState().clear();
    s.getState().applyContextSnapshot({
      at: '2026-01-01T00:00:00Z',
      activeMemoryIds: ['toString'],
      enteredMemoryIds: [],
      exitedMemoryIds: [],
    });
    expect(s.getState().contextMemories).toHaveProperty('toString.id', 'toString');
  });

  it('F1112: boundPersistedMessages falls back on non-positive maxFieldChars', () => {
    const out = boundPersistedMessages(
      [{ id: '1', role: 'tool', content: 'ok', timestamp: 1, toolInput: { a: 1 } } as never],
      100_000,
      0,
    );
    expect(out[0]?.toolInput).toEqual({ a: 1 });
  });

  it('F1113: totalsBySession ignores NaN tokens and shallow checks Object.hasOwn', () => {
    const totals = totalsBySession(
      new Map([
        [
          'a1',
          {
            id: 'a1',
            sessionId: 's1',
            status: 'completed',
            tokensIn: 100,
            tokensOut: 50,
            costUsd: 0.1,
          } as never,
        ],
        [
          'a2',
          {
            id: 'a2',
            sessionId: 's1',
            status: 'completed',
            tokensIn: Number.NaN,
            tokensOut: 20,
            costUsd: Number.NaN,
          } as never,
        ],
      ]),
    ).get('s1');
    expect(totals?.tokensIn).toBe(100);
    expect(shallow({ x: undefined }, { y: 1 } as never)).toBe(false);
  });

  it('F1114: createThrottledPersistStorage falls back on NaN debounceMs instead of flushing immediately', async () => {
    const calls: string[] = [];
    const ctrl = createThrottledPersistStorage({
      debounceMs: Number.NaN,
      getStorage: () =>
        ({
          getItem: () => null,
          setItem: (k: string) => calls.push(k),
          removeItem: () => {},
        }) as never,
    });
    ctrl.storage.setItem('k', { state: { v: 1 }, version: 0 });
    await new Promise((r) => setTimeout(r, 20));
    expect(ctrl.hasPending()).toBe(true);
    expect(calls).toHaveLength(0);
    ctrl.cancel();
  });
});
