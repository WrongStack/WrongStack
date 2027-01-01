import type { PersistStorage, StateStorage, StorageValue } from 'zustand/middleware';

export interface ThrottledPersistStorageOptions {
  /** Quiet window before a pending state change is serialized and written. */
  debounceMs?: number | undefined;
  /** Upper bound on how long continuous streaming can defer a checkpoint. */
  maxWaitMs?: number | undefined;
  /** Backing synchronous storage (defaults to `window.localStorage`). */
  getStorage?: (() => StateStorage | null | undefined) | undefined;
}

export interface ThrottledPersistStorageController<S> {
  storage: PersistStorage<S>;
  /** Synchronously serialize and commit any queued write right now. */
  flush: () => void;
  /** Cancel any queued write without committing it. */
  cancel: () => void;
  /** True while a write is queued in memory awaiting debounce/maxWait/flush. */
  hasPending: () => boolean;
}

const activeFlushers = new Set<() => void>();

/**
 * Synchronously flush every throttled persisted store registered in this page.
 * Called on `pagehide`, `beforeunload`, and `visibilitychange` (hidden) so a
 * browser refresh or tab close never loses buffered state.
 */
export function flushAllThrottledStorage(): void {
  for (const flush of activeFlushers) {
    try {
      flush();
    } catch {
      // Teardown is best-effort; never let one failing key block the others.
    }
  }
}

function defaultStorage(): StateStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Debounced, max-wait-bounded, dirty-checked `PersistStorage` for Zustand.
 *
 * Unlike `createJSONStorage(() => localStorage)` — which runs `JSON.stringify`
 * and synchronous `localStorage.setItem` on *every* `setState` (up to 60×/s
 * during rAF-coalesced streaming, even when only non-persisted fields changed)
 * — this adapter:
 *
 *   1. Holds only the latest `StorageValue<S>` reference in memory during
 *      bursts (zero `JSON.stringify` until the window elapses or `flush()`).
 *   2. Coalesces writes to at most once per `debounceMs` (with a `maxWaitMs`
 *      checkpoint ceiling during sustained streaming).
 *   3. Skips `localStorage.setItem` completely when the serialized string is
 *      byte-identical to the last committed value (and the key is still
 *      present in storage), eliminating redundant Chromium Storage Service /
 *      LevelDB WAL writes triggered by non-persisted state mutations.
 */
export function createThrottledPersistStorage<S>(
  options: ThrottledPersistStorageOptions = {},
): ThrottledPersistStorageController<S> {
  const MAX_TIMER_MS = 2_147_483_647;
  const rawDebounce = options.debounceMs;
  const debounceMs =
    typeof rawDebounce === 'number' && Number.isFinite(rawDebounce) && rawDebounce >= 0
      ? Math.min(Math.floor(rawDebounce), MAX_TIMER_MS)
      : 1_500;
  const rawMaxWait = options.maxWaitMs;
  const maxWaitMs =
    typeof rawMaxWait === 'number' && Number.isFinite(rawMaxWait) && rawMaxWait >= 0
      ? Math.min(Math.max(debounceMs, Math.floor(rawMaxWait)), MAX_TIMER_MS)
      : Math.max(debounceMs, 4_000);
  const resolveStorage = options.getStorage ?? defaultStorage;

  const pending = new Map<string, StorageValue<S>>();
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  const lastWritten = new Map<string, string>();

  const clearTimers = (): void => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (maxWaitTimer !== null) {
      clearTimeout(maxWaitTimer);
      maxWaitTimer = null;
    }
  };

  const writeEntry = (rawStorage: StateStorage, name: string, value: StorageValue<S>): void => {
    let serialized: string;
    try {
      serialized = JSON.stringify(value);
    } catch {
      return;
    }

    const previous = lastWritten.get(name);
    if (previous === serialized) {
      try {
        if (rawStorage.getItem(name) !== null) {
          return;
        }
      } catch {
        // Fall through and attempt the write.
      }
    }

    try {
      rawStorage.setItem(name, serialized);
      lastWritten.set(name, serialized);
    } catch {
      // QuotaExceededError or disabled storage — never crash live state updates.
    }
  };

  const flush = (): void => {
    clearTimers();
    if (pending.size === 0) return;
    const entries = [...pending.entries()];
    pending.clear();

    const rawStorage = resolveStorage();
    if (!rawStorage) return;

    for (const [name, value] of entries) {
      writeEntry(rawStorage, name, value);
    }
  };

  const cancel = (): void => {
    clearTimers();
    pending.clear();
  };

  const storage: PersistStorage<S> = {
    getItem(name) {
      if (pending.has(name)) {
        const value = pending.get(name)!;
        pending.delete(name);
        if (pending.size === 0) clearTimers();
        const rawStorage = resolveStorage();
        if (rawStorage) writeEntry(rawStorage, name, value);
      }
      const rawStorage = resolveStorage();
      if (!rawStorage) return null;
      let raw: string | null | PromiseLike<string | null>;
      try {
        raw = rawStorage.getItem(name);
      } catch {
        return null;
      }
      if (typeof raw !== 'string') {
        lastWritten.delete(name);
        return null;
      }
      lastWritten.set(name, raw);
      try {
        return JSON.parse(raw) as StorageValue<S>;
      } catch {
        return null;
      }
    },

    setItem(name, value) {
      pending.set(name, value);
      if (debounceMs === 0) {
        flush();
        return;
      }
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
      }
      debounceTimer = setTimeout(flush, debounceMs);
      if (maxWaitTimer === null) {
        maxWaitTimer = setTimeout(flush, maxWaitMs);
      }
    },

    removeItem(name) {
      if (pending.delete(name) && pending.size === 0) {
        clearTimers();
      }
      lastWritten.delete(name);
      const rawStorage = resolveStorage();
      if (!rawStorage) return;
      try {
        rawStorage.removeItem(name);
      } catch {
        // ignore
      }
    },
  };

  activeFlushers.add(flush);

  return {
    storage,
    flush,
    cancel,
    hasPending: () => pending.size > 0,
  };
}
