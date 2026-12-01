import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StateStorage } from 'zustand/middleware';
import { chatLane, disposeLane, useChatLanes } from '../../src/stores/chat-lanes';
import {
  boundExecutionPayload,
  boundPersistedMessages,
  MAX_EXECUTION_OUTPUT_CHARS,
  MAX_PERSISTED_FIELD_CHARS,
  MAX_PERSISTED_LANE_BYTES,
} from '../../src/stores/chat-retention';
import {
  createThrottledPersistStorage,
  flushAllThrottledStorage,
} from '../../src/stores/throttled-storage';
import type { ChatMessage } from '../../src/stores/types';
import { useUIStore } from '../../src/stores/ui-store';

function createMemoryStorage() {
  const map = new Map<string, string>();
  const getItem = vi.fn((name: string) => map.get(name) ?? null);
  const setItem = vi.fn((name: string, value: string) => {
    map.set(name, value);
  });
  const removeItem = vi.fn((name: string) => {
    map.delete(name);
  });
  const storage: StateStorage = { getItem, setItem, removeItem };
  return { map, storage, getItem, setItem, removeItem };
}

describe('createThrottledPersistStorage', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('coalesces rapid 60 Hz bursts into a single storage write after debounceMs', () => {
    const mem = createMemoryStorage();
    const ctrl = createThrottledPersistStorage<{ count: number }>({
      debounceMs: 1_500,
      maxWaitMs: 4_000,
      getStorage: () => mem.storage,
    });

    for (let i = 1; i <= 60; i += 1) {
      ctrl.storage.setItem('k', { state: { count: i }, version: 1 });
      vi.advanceTimersByTime(16);
    }

    // ~960 ms elapsed, still within debounce & maxWait -> zero writes yet.
    expect(mem.setItem).toHaveBeenCalledTimes(0);
    expect(ctrl.hasPending()).toBe(true);

    vi.advanceTimersByTime(1_500);
    expect(mem.setItem).toHaveBeenCalledTimes(1);
    expect(ctrl.hasPending()).toBe(false);
    expect(JSON.parse(mem.map.get('k')!)).toEqual({ state: { count: 60 }, version: 1 });
  });

  it('checkpoints at maxWaitMs during sustained continuous streaming', () => {
    const mem = createMemoryStorage();
    const ctrl = createThrottledPersistStorage<{ count: number }>({
      debounceMs: 1_500,
      maxWaitMs: 4_000,
      getStorage: () => mem.storage,
    });

    // Emit a chunk every 500 ms for 4.5 seconds — debounce keeps resetting,
    // so maxWaitMs must force a checkpoint at 4_000 ms.
    for (let i = 1; i <= 9; i += 1) {
      ctrl.storage.setItem('k', { state: { count: i }, version: 1 });
      vi.advanceTimersByTime(500);
    }

    expect(mem.setItem).toHaveBeenCalledTimes(1);
    expect(JSON.parse(mem.map.get('k')!)).toEqual({ state: { count: 8 }, version: 1 });

    // Remaining chunk flushes once stream goes quiet.
    vi.advanceTimersByTime(1_500);
    expect(mem.setItem).toHaveBeenCalledTimes(2);
    expect(JSON.parse(mem.map.get('k')!)).toEqual({ state: { count: 9 }, version: 1 });
  });

  it('skips setItem when the serialized persisted payload is unchanged', () => {
    const mem = createMemoryStorage();
    const ctrl = createThrottledPersistStorage<{ text: string }>({
      debounceMs: 100,
      maxWaitMs: 500,
      getStorage: () => mem.storage,
    });

    ctrl.storage.setItem('k', { state: { text: 'same' }, version: 1 });
    ctrl.flush();
    expect(mem.setItem).toHaveBeenCalledTimes(1);

    // Identical payload (e.g. a non-persisted field mutated in the store).
    ctrl.storage.setItem('k', { state: { text: 'same' }, version: 1 });
    ctrl.flush();
    expect(mem.setItem).toHaveBeenCalledTimes(1);

    // If storage was cleared externally, the next write must still land.
    mem.map.delete('k');
    ctrl.storage.setItem('k', { state: { text: 'same' }, version: 1 });
    ctrl.flush();
    expect(mem.setItem).toHaveBeenCalledTimes(2);
  });

  it('flushes synchronously via flush() and flushAllThrottledStorage()', () => {
    const mem = createMemoryStorage();
    const ctrl = createThrottledPersistStorage<{ ok: boolean }>({
      debounceMs: 10_000,
      maxWaitMs: 20_000,
      getStorage: () => mem.storage,
    });

    ctrl.storage.setItem('k', { state: { ok: true }, version: 1 });
    expect(mem.setItem).toHaveBeenCalledTimes(0);

    flushAllThrottledStorage();
    expect(mem.setItem).toHaveBeenCalledTimes(1);
    expect(ctrl.hasPending()).toBe(false);
  });

  it('swallows QuotaExceededError without throwing', () => {
    const throwingStorage: StateStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => undefined,
    };
    const ctrl = createThrottledPersistStorage<{ big: string }>({
      debounceMs: 100,
      getStorage: () => throwingStorage,
    });

    ctrl.storage.setItem('k', { state: { big: 'x' }, version: 1 });
    expect(() => ctrl.flush()).not.toThrow();
  });
});

describe('boundPersistedMessages', () => {
  it('preserves object identity for small messages within the byte budget', () => {
    const msg: ChatMessage = {
      id: 'm1',
      role: 'user',
      content: 'hello',
      timestamp: 1,
    };
    const out = boundPersistedMessages([msg]);
    expect(out).toHaveLength(1);
    expect(out[0]).toBe(msg);
  });

  it('caps oversized fields and keeps the newest messages within MAX_PERSISTED_LANE_BYTES', () => {
    const huge = 'a'.repeat(MAX_PERSISTED_FIELD_CHARS * 4);
    const messages: ChatMessage[] = Array.from({ length: 40 }, (_, i) => ({
      id: `m-${i}`,
      role: 'tool' as const,
      content: '',
      toolResult: huge,
      timestamp: i,
    }));

    const out = boundPersistedMessages(messages);
    expect(out.length).toBeGreaterThan(0);
    expect(out.length).toBeLessThan(messages.length);
    // Newest message is preserved, oldest oversized ones are dropped.
    expect(out[out.length - 1]!.id).toBe('m-39');
    expect(out[out.length - 1]!.toolResult!.length).toBeLessThanOrEqual(MAX_PERSISTED_FIELD_CHARS);
    // Total serialized JSON stays comfortably within the lane budget.
    expect(JSON.stringify(out).length * 2).toBeLessThanOrEqual(
      MAX_PERSISTED_LANE_BYTES + 128 * 1024,
    );
  });
});

describe('useChatLanes throttled persistence', () => {
  const sid = 'sess-throttle-test';

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    disposeLane(sid);
  });

  afterEach(() => {
    disposeLane(sid);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does not hammer localStorage.setItem on every streaming chunk or non-persisted update', () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const lane = chatLane(sid);
    const msgId = lane.addMessage({ role: 'assistant', content: '', streaming: true });

    // Simulate 60 streaming chunks + non-persisted state toggles.
    for (let i = 0; i < 60; i += 1) {
      lane.appendToMessage(msgId, `chunk-${i} `);
      lane.setLoading(true);
    }

    // Still inside the debounce window -> zero localStorage writes during the burst.
    expect(setItemSpy).not.toHaveBeenCalled();

    // Flush explicitly (as pagehide/beforeunload does) -> exactly 1 write.
    (useChatLanes.persist as unknown as { flush?: () => void }).flush?.();
    expect(setItemSpy).toHaveBeenCalledTimes(1);

    // Non-persisted mutations after flush produce zero additional localStorage writes.
    lane.setLoading(false);
    lane.setCurrentToolId('tool-1');
    lane.setCurrentToolId(null);
    vi.advanceTimersByTime(5_000);
    expect(setItemSpy).toHaveBeenCalledTimes(1);
  });

  it('bounds oversized tool execution outputs mirrored in lane.executions', () => {
    const lane = chatLane(sid);
    const huge = 'x'.repeat(MAX_EXECUTION_OUTPUT_CHARS * 4);
    lane.addExecution({ id: 'exec-1', name: 'bash', startedAt: 1, ok: true });
    lane.updateExecution('exec-1', { output: huge, completedAt: 2 });

    const stored = lane.executions.get('exec-1');
    expect(stored?.output?.length).toBeLessThanOrEqual(MAX_EXECUTION_OUTPUT_CHARS);

    const small = {
      id: 'exec-2',
      name: 'read',
      input: { path: 'a.ts' },
      output: 'ok',
      startedAt: 1,
      ok: true,
    };
    expect(boundExecutionPayload(small)).toBe(small);
  });
});

describe('useUIStore dirty-checked persistence', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('skips localStorage.setItem when only non-persisted fields like draftInput change', () => {
    // Establish baseline persisted value first.
    useUIStore.setState({ compactMode: false });
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    // Typing 50 characters into draftInput must produce zero localStorage writes.
    for (let i = 0; i < 50; i += 1) {
      useUIStore.setState({ draftInput: `hello ${i}`, searchQuery: `q${i}` });
    }
    expect(setItemSpy).not.toHaveBeenCalled();

    // Flipping a real persisted preference writes synchronously once.
    useUIStore.setState({ compactMode: true });
    expect(setItemSpy).toHaveBeenCalledTimes(1);
    useUIStore.setState({ compactMode: false });
  });
});
