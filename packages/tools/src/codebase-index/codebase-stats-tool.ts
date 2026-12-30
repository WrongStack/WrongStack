import type { CodebaseStatsOutput } from './codebase-stats-contracts.js';

export type { CodebaseStatsOutput } from './codebase-stats-contracts.js';

/**
 * `codebase-stats` tool — report index health and statistics.
 *
 * Usage: codebase-stats({})
 *
 * Returns: { totalSymbols, totalFiles, byLang, byKind, lastIndexed, sizeBytes, version }
 */

import type { Tool } from '@wrongstack/contracts/types';
import { toErrorMessage } from '@wrongstack/core/utils';
import { codebaseIndexStats, getIndexState } from './background-indexer.js';
import { IndexTimeoutError } from './circuit-breaker.js';
import { statsNote, withNextStepNote } from './next-step-notes.js';
import { SCHEMA_VERSION } from './schema.js';
import { codebaseIndexDirOverride, resolveIndexDir } from './writer.js';

/**
 * `codebase-stats` takes no arguments (its JSON schema is
 * `properties: {}, additionalProperties: false`). Expressed as a type alias
 * rather than an empty interface, which is structurally `{}` — a type that
 * accepts any non-nullish value and is flagged by `noEmptyInterface`.
 */
export type CodebaseStatsInput = Record<string, never>;

const codebaseStatsToolBase: Tool<CodebaseStatsInput, CodebaseStatsOutput> = {
  name: 'codebase-stats',
  category: 'Project',
  icon: 'index',
  description:
    'Check whether a persisted codebase index exists and report its health and statistics (symbols, files, language/kind breakdown, size, last update).',
  usageHint:
    'CHECK ONCE BEFORE BROAD CODE EXPLORATION:\n\n' +
    '- Call before broad `tree`, `glob`, or `grep` exploration to see whether index-backed search is available.\n' +
    '- If it reports no persisted data, run `codebase-index`, then use `codebase-search`.\n' +
    '- No arguments required.\n' +
    'Lightweight and safe to call frequently.',
  permission: 'auto',
  mutating: false,
  capabilities: ['fs.read'],
  // The index host has its own 30s read watchdog. Keep the outer tool budget
  // longer so the host can return a structured timeout instead of being
  // pre-empted by the generic tool executor.
  timeoutMs: 35_000,
  inputSchema: {
    type: 'object',
    properties: {},
    additionalProperties: false,
  },
  outputSchema: {
    type: 'object',
    properties: {
      totalSymbols: { type: 'integer', minimum: 0 },
      totalFiles: { type: 'integer', minimum: 0 },
      byLang: { type: 'object' },
      byKind: { type: 'object' },
      sizeBytes: { type: 'integer', minimum: 0 },
      indexPath: { type: 'string' },
      version: { type: 'integer' },
      statsAvailable: { type: 'boolean' },
      freshness: {
        type: 'object',
        description: 'Published scan times, discovery completeness and full-scan error counts.',
      },
      indexStatus: { type: 'string' },
    },
    required: ['totalSymbols', 'totalFiles', 'byLang', 'byKind', 'sizeBytes', 'indexPath'],
  },
  async execute(_input, ctx, execOpts) {
    const signal = execOpts?.signal ?? ctx?.signal;
    signal?.throwIfAborted();

    const idxState = getIndexState();
    const indexPath = resolveIndexDir(ctx.projectRoot, codebaseIndexDirOverride(ctx));

    // The index worker can be busy parsing or writing during a startup build.
    // Do not queue a stats read merely to report progress: on large projects
    // that made this lightweight tool hit its outer timeout. Return the
    // process-local lifecycle state immediately and let callers retry later.
    if (idxState.indexing) {
      return {
        totalSymbols: 0,
        totalFiles: 0,
        byLang: {},
        byKind: {},
        lastIndexed: null,
        sizeBytes: 0,
        indexPath,
        version: SCHEMA_VERSION,
        statsAvailable: false,
        indexing: {
          currentFile: idxState.currentFile,
          totalFiles: idxState.totalFiles,
        },
        indexStatus: idxState.ready
          ? `Index refresh in progress (${idxState.currentFile}/${idxState.totalFiles} files). The persisted snapshot remains available to codebase-search; retry stats after refresh.`
          : `Startup indexing in progress (${idxState.currentFile}/${idxState.totalFiles} files). Do not start another index; retry stats or codebase-search after completion.`,
      };
    }

    // Always inspect persisted state. Readiness is process-local and resets on
    // every CLI launch, while the SQLite index intentionally survives launches.
    // Fetched via the index host (worker thread when available) — the main
    // thread never opens SQLite here.
    let stats;
    try {
      stats = await codebaseIndexStats(
        { projectRoot: ctx.projectRoot, indexDir: codebaseIndexDirOverride(ctx) },
        { signal },
      );
    } catch (err) {
      if (signal?.aborted) {
        signal.throwIfAborted();
      }
      // A failed stats read is a failed call, not a zero-count report.
      throw new Error(
        err instanceof IndexTimeoutError || (err as Error)?.name === 'IndexTimeoutError'
          ? 'Index statistics timed out. Do not repeatedly retry stats; try codebase-search directly or use the appropriate grep/glob/tree fallback.'
          : `Index statistics query failed: ${toErrorMessage(err)}. The index may be corrupted or inaccessible; try /codebase-reindex.`,
        { cause: err },
      );
    }

    const circuit = idxState.circuit;
    const hasPersistedIndex = stats.totalFiles > 0 || stats.lastIndexed !== null;
    let indexStatus: string | undefined;
    if (circuit.state === 'open') {
      const cooldownSec = Math.max(1, Math.ceil(circuit.cooldownRemainingMs / 1000));
      indexStatus =
        `${hasPersistedIndex ? 'Indexing' : 'No persisted index data found, and indexing'} is paused after repeated failures ` +
        `(last: ${circuit.lastFailure ?? 'unknown'}); auto-retry in ` +
        `${cooldownSec}s, or run /codebase-reindex. ` +
        (hasPersistedIndex
          ? 'Stats reflect the last successful build.'
          : 'Build the index after recovery.');
    } else if (!hasPersistedIndex) {
      indexStatus =
        'No persisted index data found. Run codebase-index to build it before broad code exploration.';
    }
    return {
      totalSymbols: stats.totalSymbols,
      totalFiles: stats.totalFiles,
      byLang: stats.byLang,
      byKind: stats.byKind,
      lastIndexed: stats.lastIndexed,
      ...(stats.freshness ? { freshness: stats.freshness } : {}),
      sizeBytes: stats.sizeBytes,
      indexPath: stats.indexPath,
      version: stats.version,
      statsAvailable: true,
      ...(indexStatus ? { indexStatus } : {}),
    };
  },
};

export const codebaseStatsTool = withNextStepNote(codebaseStatsToolBase, statsNote);
