import { toErrorMessage } from '@wrongstack/core/utils/error';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { useAppTranslation } from '../lib/i18n';
import {
  packageResolver,
  resolveSymbolForActivity,
  touchClientGraphCache,
} from './CodeMapActivityHelpers';
import { EMPTY_GRAPH, MAX_CLIENT_GRAPH_CACHE, MAX_SYMBOL_RESOLVE_INFLIGHT } from './CodeMapConfig';
import type { FileActivity, useCodemapActivityStore } from './codemap-activity-store';
import { useCodemapIndexStore } from './codemap-index-store';
import { type CodeMapGraphResponse, type CodeMapScope, scopeKey, scopeUrl } from './codemap-model';
import { fetchCodeMapGraph } from './fetch-code-map-graph';

type ResolveActivitySymbol = ReturnType<
  typeof useCodemapActivityStore.getState
>['resolveActivitySymbol'];

/**
 * Graph loading for Code Atlas: the LRU client cache, the single load path for
 * scope changes and index invalidation (background refresh keeps the current
 * map on screen), lazy tree-branch fetches, and symbol resolution for live
 * tool activity.
 */
export function useCodeMapGraphLoader({
  scope,
  currentScopeKey,
  t,
  pendingSelection,
  setSelectedId,
  activeOperations,
  resolveActivitySymbol,
}: {
  scope: CodeMapScope;
  currentScopeKey: string;
  t: ReturnType<typeof useAppTranslation>['t'];
  pendingSelection: React.MutableRefObject<string | null>;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  activeOperations: FileActivity[];
  resolveActivitySymbol: ResolveActivitySymbol;
}) {
  const [graph, setGraph] = useState<CodeMapGraphResponse>(EMPTY_GRAPH);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadingBranches, setLoadingBranches] = useState<Set<string>>(new Set());
  const [cacheRevision, setCacheRevision] = useState(0);
  const [reloadGeneration, setReloadGeneration] = useState(0);
  const [catchUp, setCatchUp] = useState(0);
  const lastCatchUp = useRef(0);
  const lastReloadGeneration = useRef(0);
  const cache = useRef(new Map<string, CodeMapGraphResponse>());
  // Scopes cached before the last index update: still shown, refetched on their next request.
  const stale = useRef(new Set<string>());
  const symbolResolveInflight = useRef(new Set<string>());
  /** Operations already looked up since the operation list last changed. */
  const symbolLookups = useRef({ operations: activeOperations, done: new Set<string>() });
  const symbolLookupWaiting = useRef(false);
  const [symbolSlotFreed, setSymbolSlotFreed] = useState(0);

  const lastSeenIndexGeneration = useRef(0);

  const fetchGraph = useCallback(
    async (
      targetScope: CodeMapScope,
      force = false,
      cancelled: () => boolean = () => false,
    ): Promise<CodeMapGraphResponse> => {
      const key = scopeKey(targetScope);
      const existing = cache.current.get(key);
      if (existing && !force && !stale.current.has(key)) {
        // LRU touch on hit so hot scopes survive eviction.
        touchClientGraphCache(cache.current, key, existing, MAX_CLIENT_GRAPH_CACHE);
        return existing;
      }
      // The host carries the request to the project's engine (the WebUI's same-origin
      // cookie, the desktop's engine connection). A 401/403 means no valid session —
      // which is NOT a missing index — so surface a truthful error instead of the
      // misleading index guidance.
      const askedAt = lastSeenIndexGeneration.current;
      const nextGraph = await fetchCodeMapGraph(
        scopeUrl(targetScope),
        t('activity:codeMap.snapshotUnavailable', {
          defaultValue:
            'The code map could not load. Check that the engine is running, then retry.',
        }),
        undefined,
        cancelled,
      );
      if (cancelled()) return nextGraph;
      touchClientGraphCache(cache.current, key, nextGraph, MAX_CLIENT_GRAPH_CACHE);
      // An index update that landed while this was on its way makes the answer old already.
      if (askedAt === lastSeenIndexGeneration.current) stale.current.delete(key);
      else stale.current.add(key);
      setCacheRevision((revision) => revision + 1);
      return nextGraph;
    },
    [t],
  );

  /**
   * Refresh the loaded packages' file lists in place. One that cannot be read right now (the
   * index answers 503 while it is rebuilt) keeps its list and stays marked for the next request.
   */
  const refreshStalePackages = useCallback(
    async (cancelled: () => boolean): Promise<void> => {
      for (const key of [...stale.current]) {
        if (cancelled()) return;
        if (!key.startsWith('files:')) continue;
        await fetchGraph(
          { level: 'files', package: key.slice('files:'.length) },
          true,
          cancelled,
        ).catch(() => undefined);
      }
    },
    [fetchGraph],
  );

  const indexGeneration = useCodemapIndexStore((state) => state.generation);
  /** The load whose answer the map is waiting for; a newer load or unmount supersedes it. */
  const loadToken = useRef(0);
  const firstLoad = useRef<string | null>(null);
  /** The scope whose map is on screen; null while there is none. */
  const shownScope = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const cacheEpochRef = useRef(0);
  const loadingBranchesRef = useRef(new Set<string>());
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadToken.current += 1;
      cacheEpochRef.current += 1;
    };
  }, []);

  // Single load path for scope changes and index invalidation — avoids racing
  // two parallel fetches that both call setGraph when an index run finishes.
  useEffect(() => {
    const reloadRequested = reloadGeneration > lastReloadGeneration.current;
    if (reloadRequested) lastReloadGeneration.current = reloadGeneration;
    const forceRefresh =
      reloadRequested ||
      catchUp !== lastCatchUp.current ||
      indexGeneration > lastSeenIndexGeneration.current;
    lastCatchUp.current = catchUp;
    if (forceRefresh) {
      lastSeenIndexGeneration.current = indexGeneration;
      // An explicit reload starts over; an index update keeps what the tree shows (expanded
      // packages read their file lists from this cache) and refreshes it below.
      if (reloadRequested) {
        cacheEpochRef.current += 1;
        cache.current.clear();
        stale.current.clear();
      } else for (const key of cache.current.keys()) stale.current.add(key);
      setCacheRevision((revision) => revision + 1);
    }
    // An index update refreshes in the background: the map the user is
    // reading stays on screen, expanded packages/directories/files stay
    // expanded, and the selection survives if its node still exists. Every
    // agent edit publishes a generation, so collapsing the tree and flashing
    // the loading state here made the map unusable while an agent worked.
    const background = forceRefresh && shownScope.current === currentScopeKey;
    // This scope is not on screen yet and its first read is still running: let it finish. Restarting it
    // on every index update meant a busy project (an agent editing, a rebuild answering 503 for a
    // while) never showed a map at all.
    if (!reloadRequested && forceRefresh && !background && firstLoad.current === currentScopeKey)
      return;
    const token = ++loadToken.current;
    const cancelled = () => loadToken.current !== token;
    firstLoad.current = background ? null : currentScopeKey;
    if (!background) {
      setLoading(true);
      setError(null);
    }
    void fetchGraph(scope, forceRefresh, cancelled)
      .then((nextGraph) => {
        if (cancelled()) return;
        firstLoad.current = null;
        shownScope.current = currentScopeKey;
        setGraph(nextGraph);
        // Coalesce updates skipped during the first read into one background fetch.
        if (lastSeenIndexGeneration.current > indexGeneration) setCatchUp((n) => n + 1);
        if (forceRefresh && !reloadRequested) void refreshStalePackages(cancelled);
        if (background) {
          setSelectedId((current) =>
            current && nextGraph.nodes.some((node) => node.id === current) ? current : null,
          );
          setError(null);
        } else {
          const requested = pendingSelection.current;
          pendingSelection.current = null;
          setSelectedId(
            requested && nextGraph.nodes.some((node) => node.id === requested) ? requested : null,
          );
        }
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (cancelled()) return;
        firstLoad.current = null;
        setError(toErrorMessage(cause));
        // A failed background refresh keeps the last good map on screen.
        if (!background) {
          shownScope.current = null;
          setGraph(EMPTY_GRAPH);
        }
        setLoading(false);
      });
  }, [
    catchUp,
    currentScopeKey,
    fetchGraph,
    indexGeneration,
    refreshStalePackages,
    reloadGeneration,
    scope,
  ]);

  /** Clear the cache and reload the current scope (error-retry button). */
  const retry = useCallback((): void => {
    setReloadGeneration((generation) => generation + 1);
  }, []);

  const ensureBranch = useCallback(
    async (targetScope: CodeMapScope): Promise<void> => {
      const key = scopeKey(targetScope);
      if (
        (cache.current.has(key) && !stale.current.has(key)) ||
        loadingBranchesRef.current.has(key)
      ) {
        return;
      }
      const epoch = cacheEpochRef.current;
      const cancelled = () => !mountedRef.current || cacheEpochRef.current !== epoch;
      loadingBranchesRef.current.add(key);
      setLoadingBranches((current) => new Set(current).add(key));
      try {
        await fetchGraph(targetScope, false, cancelled);
      } catch (err) {
        if (!cancelled()) throw err;
      } finally {
        loadingBranchesRef.current.delete(key);
        if (mountedRef.current) {
          setLoadingBranches((current) => {
            const next = new Set(current);
            next.delete(key);
            return next;
          });
        }
      }
    },
    [fetchGraph],
  );

  useEffect(() => {
    // A lookup outlives this effect run: another tool starting must not cancel it, because the
    // in-flight set below keeps the file from being asked for again. The answer names its own
    // tool use, so the store files it correctly even when that use has finished by then.
    if (symbolLookups.current.operations !== activeOperations)
      symbolLookups.current = { operations: activeOperations, done: new Set() };
    const { done } = symbolLookups.current;
    symbolLookupWaiting.current = false;
    for (const activity of activeOperations) {
      if (activity.symbol || !activity.toolUseId || activity.filePath.startsWith('(')) continue;
      const filePath = activity.filePath;
      const lookup = `${activity.toolUseId}\u0000${filePath}`;
      if (done.has(lookup)) continue;
      if (
        symbolResolveInflight.current.has(filePath) ||
        symbolResolveInflight.current.size >= MAX_SYMBOL_RESOLVE_INFLIGHT
      ) {
        symbolLookupWaiting.current = true;
        continue;
      }
      symbolResolveInflight.current.add(filePath);
      void fetchGraph({ level: 'symbols', file: filePath }, false, () => !mountedRef.current)
        .then((symbolGraph) => {
          if (!mountedRef.current) return;
          const symbol = resolveSymbolForActivity(activity, symbolGraph.nodes);
          if (!symbol) return;
          resolveActivitySymbol(activity.toolUseId!, filePath, {
            id: symbol.id,
            name: symbol.label,
            ...(symbol.symbolKind ? { kind: symbol.symbolKind } : {}),
            ...(symbol.line ? { line: symbol.line } : {}),
          });
        })
        .catch(() => undefined)
        .finally(() => {
          symbolResolveInflight.current.delete(filePath);
          symbolLookups.current.done.add(lookup);
          if (mountedRef.current && symbolLookupWaiting.current)
            setSymbolSlotFreed((count) => count + 1);
        });
    }
  }, [activeOperations, fetchGraph, resolveActivitySymbol, symbolSlotFreed]);

  const rootGraph =
    cache.current.get('packages') ?? (scope.level === 'packages' ? graph : EMPTY_GRAPH);
  const packageGraph = useCallback(
    (packageName: string): CodeMapGraphResponse | undefined =>
      cache.current.get(scopeKey({ level: 'files', package: packageName })),
    [cacheRevision],
  );
  const packageOf = useMemo(() => packageResolver(cache.current.values()), [cacheRevision]);
  const graphForFile = useCallback(
    (filePath: string): CodeMapGraphResponse | undefined =>
      cache.current.get(scopeKey({ level: 'symbols', file: filePath })),
    [cacheRevision],
  );

  return {
    graph,
    loading,
    error,
    retry,
    loadingBranches,
    cacheRevision,
    cache,
    ensureBranch,
    rootGraph,
    packageGraph,
    packageOf,
    graphForFile,
  };
}
