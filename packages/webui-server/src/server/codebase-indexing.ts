import * as fs from 'node:fs';
import * as path from 'node:path';
import type { EventBus } from '@wrongstack/contracts/kernel';
import type { IndexingConfig, Logger } from '@wrongstack/contracts/types';
import type { Context } from '@wrongstack/core/agent';
import {
  DEFAULT_WALK_IGNORE_SET,
  type ProjectWatchSubscription,
  watchProjectTree,
} from '@wrongstack/core/utils';
import {
  cancelPendingReindexes,
  enqueueReindex,
  ensureCodebaseIndexServer,
  isIndexableFile,
  onIndexStateChange,
  runStartupIndex,
  setIndexServiceMode,
  shutdownCodebaseIndexHost,
} from '@wrongstack/tools';
import { clearCodemapGraphCache } from './codemap-cache.js';
import { isPathInside } from './path-containment.js';
import { errMessage } from './ws-utils.js';

const WATCHER_DEDUP_TTL_MS = 60_000;
const WATCHER_DEDUP_MAX_PATHS = 4_096;

interface WebUICodebaseIndexingDeps {
  config: { indexing?: IndexingConfig | undefined };
  context: Context;
  projectRoot: string;
  logger: Logger;
  events?: EventBus | undefined;
}

interface WebUICodebaseIndexing {
  onFileWritten(filePath: string): void;
  dispose(): void;
}

export function setupWebUICodebaseIndexing(deps: WebUICodebaseIndexingDeps): WebUICodebaseIndexing {
  const idx: IndexingConfig | undefined = deps.config.indexing;
  let disposed = false;

  const indexDir =
    typeof deps.context.meta['codebaseIndexDir'] === 'string'
      ? deps.context.meta['codebaseIndexDir']
      : undefined;
  const debounceMs = idx?.debounceMs ?? 400;
  const onError = (err: unknown) => {
    deps.logger.debug(`webui codebase auto-index failed: ${errMessage(err)}`);
  };

  if (idx) {
    setIndexServiceMode(idx.service);
    void ensureCodebaseIndexServer({
      projectRoot: deps.projectRoot,
      indexDir,
      watchExternal: idx.watchExternal ?? false,
      debounceMs,
    }).catch(onError);
  }

  if (idx?.onSessionStart) {
    void runStartupIndex({
      projectRoot: deps.projectRoot,
      indexDir,
      signal: deps.context.signal,
      timeoutMs: idx.indexTimeoutMs,
      waitForServer: true,
    })
      .then((result) => {
        deps.logger.info(
          `webui codebase index ready: ${result.symbolsIndexed} symbols · ${result.filesIndexed} files · ${result.durationMs}ms`,
        );
      })
      .catch((err) => {
        deps.logger.warn(`webui codebase index (startup) failed: ${errMessage(err)}`);
      });
  }

  let watcher: ProjectWatchSubscription | undefined;
  const pendingRenameProbes = new Map<string, symbol>();
  const lastWatcherEvent = new Map<string, { at: number; operation: 'delete' | 'edit' }>();
  if (deps.events) {
    try {
      // Shares the process-wide recursive watcher with any other subscriber
      // on the same root instead of opening a second OS-level tree watch.
      // Emitted async: a rename needs an access() probe to tell delete from edit.
      const emitActivity = async (
        abs: string,
        eventType: 'rename' | 'change',
        now: number,
      ): Promise<void> => {
        if (disposed) return;
        let operation: 'delete' | 'edit' = 'edit';
        let probeFailure: { error: unknown } | undefined;
        if (eventType === 'rename') {
          const probe = Symbol();
          pendingRenameProbes.set(abs, probe);
          try {
            await fs.promises.access(abs);
          } catch (error) {
            const code = (error as NodeJS.ErrnoException | null | undefined)?.code;
            if (code === 'ENOENT' || code === 'ENOTDIR') operation = 'delete';
            else probeFailure = { error };
          }
          if (pendingRenameProbes.get(abs) !== probe) return;
        }
        // A newer event for this path supersedes any unfinished rename probe.
        pendingRenameProbes.delete(abs);
        if (disposed) return;
        if (probeFailure) throw probeFailure.error;
        const previous = lastWatcherEvent.get(abs);
        if (previous?.operation === operation && now - previous.at <= 75) return;

        // Refresh recency and cap history for a long-running WebUI process.
        lastWatcherEvent.delete(abs);
        lastWatcherEvent.set(abs, { at: now, operation });
        if (lastWatcherEvent.size > WATCHER_DEDUP_MAX_PATHS) {
          for (const [cachedPath, seen] of lastWatcherEvent) {
            if (now - seen.at > WATCHER_DEDUP_TTL_MS) lastWatcherEvent.delete(cachedPath);
          }
          while (lastWatcherEvent.size > WATCHER_DEDUP_MAX_PATHS) {
            const oldest = lastWatcherEvent.keys().next().value;
            if (oldest === undefined) break;
            lastWatcherEvent.delete(oldest);
          }
        }
        deps.events?.emit('file.activity', {
          filePath: path.normalize(abs),
          operation,
          phase: 'changed',
          source: 'watcher',
          at: now,
        });
      };
      watcher = watchProjectTree(
        deps.projectRoot,
        ({ eventType, filename }) => {
          if (disposed) return;
          if (!filename) return;
          const rel = filename;
          if (isIgnored(rel)) return;
          const abs = path.resolve(deps.projectRoot, rel);
          if (!isPathInside(deps.projectRoot, abs) || !isIndexableFile(abs)) return;
          void emitActivity(abs, eventType, Date.now()).catch((err) =>
            deps.logger.debug(`webui codebase index watcher error: ${err}`),
          );
          // External reindexing is owned by the detached project server. This
          // local shared watcher exists only to publish file.activity telemetry.
        },
        { onError: (err) => deps.logger.debug(`webui codebase index watcher error: ${err}`) },
      );
    } catch (err) {
      deps.logger.debug(`webui codebase index watcher unavailable: ${errMessage(err)}`);
    }
  }

  function enqueueFile(filePath: string): void {
    if (disposed) return;
    if (!idx || (!idx.onEdit && !idx.watchExternal)) return;
    const abs = path.isAbsolute(filePath)
      ? path.normalize(filePath)
      : path.resolve(deps.projectRoot, filePath);
    if (!isPathInside(deps.projectRoot, abs) || !isIndexableFile(abs)) return;
    enqueueReindex({
      projectRoot: deps.projectRoot,
      files: [abs],
      indexDir,
      debounceMs,
      timeoutMs: idx.indexTimeoutMs,
      onError,
    });
  }

  // Drop CodeMap graph cache + notify clients when an index run finishes so
  // package/file/symbol maps pick up new symbols without a process restart.
  // mtime-versioned cache is the safety net; this is the proactive path.
  //
  // Only a run that published a new generation invalidates. The project
  // server keeps its generation for a run that changed nothing — the
  // watcher's echo of an edit the tool already indexed — and every cached map
  // is still exact then; invalidating on each falling edge made the Code Map
  // refetch and re-render twice per agent edit. Without a server (inline
  // mode) there is no generation, and every completed run invalidates.
  let wasIndexing = false;
  let publishedGeneration: number | undefined;
  let externalPublication: string | undefined;
  const unsubscribeIndexState = onIndexStateChange((state) => {
    if (disposed) return;
    if (state.server?.projectRoot) {
      const key = (value: string) =>
        process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
      if (key(state.server.projectRoot) !== key(deps.projectRoot)) return;
    }
    const generation = state.server?.activity?.generation;
    const external = state.server?.publication;
    const identity = external
      ? JSON.stringify([external.daemonInstanceId, generation, external.graphStamp])
      : undefined;
    const externallyPublished = identity !== undefined && identity !== externalPublication;
    if (identity !== undefined) externalPublication = identity;
    const published = generation === undefined || generation !== publishedGeneration;
    if (!state.indexing && generation !== undefined) publishedGeneration = generation;
    if ((wasIndexing && !state.indexing && published) || externallyPublished) {
      clearCodemapGraphCache();
      deps.events?.emit('codemap.index_updated', {
        at: Date.now(),
        ready: state.ready,
        reason: 'index_complete',
      });
      deps.logger.debug(`webui codemap cache invalidated after index run (ready=${state.ready})`);
    }
    wasIndexing = state.indexing;
  });

  const sameRoot = (a: string, b: string) =>
    process.platform === 'win32'
      ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
      : path.resolve(a) === path.resolve(b);

  const unsubscribeMaterialized = deps.events?.on(
    'workspace.files_materialized',
    ({ targetRoot, writtenFiles, deletedFiles, sessionId, at }) => {
      if (disposed || !sameRoot(targetRoot, deps.projectRoot)) return;
      if (writtenFiles.length > 0 || deletedFiles.length > 0) {
        clearCodemapGraphCache();
      }
      for (const rel of writtenFiles) {
        const abs = path.resolve(deps.projectRoot, rel);
        deps.events?.emit('file.activity', {
          filePath: abs,
          operation: 'write',
          phase: 'completed',
          source: 'editor',
          at,
          sessionId,
          agentId: 'session-tree',
          agentName: 'Session Tree',
        });
        enqueueFile(abs);
      }
      for (const rel of deletedFiles) {
        const abs = path.resolve(deps.projectRoot, rel);
        deps.events?.emit('file.activity', {
          filePath: abs,
          operation: 'delete',
          phase: 'changed',
          source: 'watcher',
          at,
          sessionId,
        });
        enqueueFile(abs);
      }
    },
  );

  return {
    onFileWritten(filePath) {
      if (disposed) return;
      const abs = path.isAbsolute(filePath)
        ? path.normalize(filePath)
        : path.resolve(deps.projectRoot, filePath);
      deps.events?.emit('file.activity', {
        filePath: abs,
        operation: 'write',
        phase: 'completed',
        source: 'editor',
        at: Date.now(),
        sessionId: deps.context.session?.id,
        agentId: 'webui-editor',
        agentName: 'WebUI Editor',
      });
      if (idx?.onEdit) enqueueFile(abs);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribeMaterialized?.();
      unsubscribeIndexState();
      pendingRenameProbes.clear();
      lastWatcherEvent.clear();
      try {
        watcher?.close();
      } catch {
        /* ignore */
      }
      if (idx) {
        cancelPendingReindexes();
        void shutdownCodebaseIndexHost();
      }
    },
  };
}

function isIgnored(rel: string): boolean {
  return rel.split(/[/\\]/).some((seg) => DEFAULT_WALK_IGNORE_SET.has(seg));
}
