import type { InputHistoryConfig } from '@wrongstack/contracts/types';
import { DefaultSecretScrubber } from '@wrongstack/core/security';
import { INPUT_HISTORY_DEFAULT_MAX, InputHistoryStore } from '@wrongstack/core/storage';
import { resolveWstackPaths } from '@wrongstack/core/utils';
import { useEffect, useMemo, useRef } from 'react';
import type { Action, State } from '../app-reducer.js';

interface UseInputHistoryPersistenceOptions {
  projectRoot: string;
  inputHistory: State['inputHistory'];
  dispatch: React.Dispatch<Action>;
  /** `autonomy.inputHistory`. Off means prompts are neither read from nor written to disk. */
  settings?: InputHistoryConfig | undefined;
}

/**
 * Per-project prompt history persistence.
 *
 * Loads prompt history from `projectInputHistory` on mount and saves it back
 * with a 200ms debounce whenever the in-memory list changes.
 */
export function useInputHistoryPersistence({
  projectRoot,
  inputHistory,
  dispatch,
  settings,
}: UseInputHistoryPersistenceOptions): void {
  const enabled = settings?.enabled !== false;
  const max = settings?.maxEntries;
  const configuredMax = max !== undefined && Number.isInteger(max) && max >= 0 ? max : undefined;
  const maxEntries = configuredMax ?? INPUT_HISTORY_DEFAULT_MAX;
  const inputHistoryStore = useMemo(() => {
    if (!projectRoot || !enabled) return null;
    const file = resolveWstackPaths({ projectRoot }).projectInputHistory;
    return new InputHistoryStore(file, new DefaultSecretScrubber(), maxEntries);
  }, [projectRoot, enabled, maxEntries]);

  const inputHistoryLoadedRef = useRef(false);
  const inputHistorySaveTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inputHistoryLastSavedRef = useRef<string>('');
  const inputHistoryStoreRef = useRef(inputHistoryStore);
  const inputHistorySaveChainRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    inputHistoryStoreRef.current = inputHistoryStore;
    // Store identity is the project boundary. A pending snapshot from project A
    // must not become eligible for project B merely because this long-lived
    // hook already completed A's load.
    inputHistoryLoadedRef.current = false;
    inputHistoryLastSavedRef.current = '';
    if (inputHistorySaveTimerRef.current) {
      clearTimeout(inputHistorySaveTimerRef.current);
      inputHistorySaveTimerRef.current = undefined;
    }
    if (!inputHistoryStore) return;
    let cancelled = false;
    inputHistoryStore
      .load()
      .then((entries) => {
        if (cancelled) return;
        inputHistoryLoadedRef.current = true;
        inputHistoryLastSavedRef.current = JSON.stringify(entries);
        if (entries.length === 0 && configuredMax === undefined) return;
        dispatch({
          type: 'setInputHistory',
          entries,
          ...(configuredMax !== undefined ? { max: configuredMax } : {}),
        });
      })
      .catch(() => {
        if (!cancelled) inputHistoryLoadedRef.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, [inputHistoryStore, dispatch, configuredMax]);

  useEffect(() => {
    if (!inputHistoryStore || !inputHistoryLoadedRef.current) return;
    const snapshot = JSON.stringify(inputHistory);
    if (snapshot === inputHistoryLastSavedRef.current) return;
    if (inputHistorySaveTimerRef.current) clearTimeout(inputHistorySaveTimerRef.current);
    inputHistorySaveTimerRef.current = setTimeout(() => {
      inputHistorySaveTimerRef.current = undefined;
      const store = inputHistoryStore;
      const entries = inputHistory;
      inputHistorySaveChainRef.current = inputHistorySaveChainRef.current
        .catch(() => undefined)
        .then(() => store.save(entries))
        .then(() => {
          if (inputHistoryStoreRef.current === store) {
            inputHistoryLastSavedRef.current = snapshot;
          }
        })
        .catch(() => {
          // Best-effort persistence; a failed write does not disrupt the UI.
          // Keeping the previous snapshot lets a later render retry.
        });
    }, 200);
    return () => {
      if (inputHistorySaveTimerRef.current) clearTimeout(inputHistorySaveTimerRef.current);
    };
  }, [inputHistory, inputHistoryStore]);
}
