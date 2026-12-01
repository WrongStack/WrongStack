import type { CodebaseSearchInput, CodebaseSearchOutput } from './codebase-search-contracts.js';

export type { CodebaseSearchInput, CodebaseSearchOutput } from './codebase-search-contracts.js';

/**
 * `codebase-search` tool — search the symbol index with BM25 ranking.
 *
 * Usage: codebase-search({
 *   query: string,        // search terms
 *   kind?: string,       // class|function|interface|method|const|...
 *   lang?: string,       // ts|tsx|js|jsx|go|py|rs|java|ruby|… (derived from EXT_TO_LANG)
 *   file?: string,       // filter to a specific file path (substring match)
 *   limit?: number,      // max results (default 20, max 100)
 * })
 *
 * Returns: [{ name, kind, lang, file, line, signature, snippet, score }, ...]
 *
 * The query executes in the index worker via FTS5 (`MATCH` + native `bm25()`)
 * — the main thread never opens SQLite, so a contended or wedged index can
 * slow this tool down but can never freeze the terminal.
 */

import type { Tool } from '@wrongstack/contracts/types';
import { ToolValidationError } from '@wrongstack/contracts/types';
import { toErrorMessage } from '@wrongstack/core/utils';
import { codebaseIndexStats, getIndexState, searchCodebaseIndex } from './background-indexer.js';
import { EXT_TO_LANG } from './languages.js';
import { searchNote, withNextStepNote } from './next-step-notes.js';
import type { SymbolLang } from './schema.js';
import { codebaseIndexDirOverride } from './writer.js';
import { displayIndexPath } from './writer-helpers.js';

/**
 * Language ids the index understands — DERIVED from `EXT_TO_LANG`
 * (languages.ts), the same table that decides which files get indexed, so
 * this enum can no longer drift from the indexer's actual coverage (~40
 * languages, including java/ruby/php/swift/md/css/… that the old
 * hand-maintained 9-item list silently rejected). Single source for the
 * `lang` enum here and the `langs` validation in codebase-index-tool.ts.
 */
export const INDEXABLE_LANG_IDS: readonly SymbolLang[] = [
  ...new Set(Object.values(EXT_TO_LANG)),
].sort();
const codebaseSearchToolBase: Tool<CodebaseSearchInput, CodebaseSearchOutput> = {
  name: 'codebase-search',
  category: 'Project',
  icon: 'index',
  description:
    'Search code symbols using a fast SQLite+BM25 index. ' +
    'Prefer this before broad `tree`, `glob`, or `grep` exploration when finding code by name or concept. ' +
    'Use `grep` instead for exact text, regexes, unsupported content, or concrete usage sites. ' +
    'When LSP tools are active, use `codebase-lsp-search` for live workspace-symbol results.',
  usageHint:
    'FIRST CHOICE FOR INDEXABLE CODE UNDERSTANDING:\n\n' +
    '- Call before broad `tree`, `glob`, or `grep` exploration when locating symbols, concepts, definitions, or candidate modules.\n' +
    '- `kind` filter is very useful (e.g. only functions or only interfaces).\n' +
    '- Combine with `file` filter to scope to a specific directory or module.\n' +
    '- If `indexStatus` reports no persisted data, run `codebase-index` and retry.',
  selection: {
    doNotUseWhen:
      'matching exact string literals, regexes, non-indexed files, or needing task-scoped multi-file graph context.',
    useInstead: ['grep', 'codebase-context'],
  },
  permission: 'auto',
  mutating: false,
  capabilities: ['fs.read'],
  // The index host has its own 30s read watchdog. Leave enough headroom for
  // worker teardown and structured timeout reporting.
  timeoutMs: 35_000,
  inputSchema: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Search query — searches symbol names, signatures, and doc comments',
      },
      kind: {
        type: 'string',
        enum: [
          'class',
          'interface',
          'enum',
          'type',
          'function',
          'method',
          'var',
          'const',
          'let',
          'property',
          'parameter',
          'namespace',
          'object',
          'literal',
          'schema',
          'struct',
          'trait',
          'impl',
          'static',
          'mod',
        ],
        description: 'Filter by indexed symbol kind',
      },
      lang: {
        type: 'string',
        enum: [...INDEXABLE_LANG_IDS],
        description: 'Filter by indexed language',
      },
      lspKind: {
        type: 'integer',
        description:
          'Filter by LSP SymbolKind number (e.g. 5=Class, 12=Function, 11=Interface, 10=Enum)',
      },
      file: {
        type: 'string',
        description: 'Filter to files matching this path substring',
      },
      limit: {
        type: 'integer',
        description: 'Maximum results to return (default 20, max 100)',
        minimum: 1,
        maximum: 100,
      },
      preferLsp: {
        type: 'boolean',
        description:
          'Deprecated compatibility hint. This built-in remains index-only; use codebase-lsp-search for live LSP results.',
      },
    },
    required: ['query'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      results: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            symbol: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                kind: { type: 'string' },
                file: { type: 'string' },
                line: { type: 'integer' },
                signature: { type: 'string' },
              },
              required: ['name', 'kind', 'file', 'line'],
            },
            score: { type: 'number' },
          },
          required: ['symbol', 'score'],
        },
      },
      total: { type: 'integer', minimum: 0 },
      query: { type: 'string' },
      stale: { type: 'boolean' },
      indexStatus: { type: 'string' },
      note: { type: 'string' },
    },
    required: ['results', 'total', 'query'],
  },
  async execute(input, ctx, execOpts) {
    if (!input?.query || typeof input.query !== 'string' || !input.query.trim()) {
      throw new ToolValidationError({
        message: 'codebase-search: query is required and cannot be empty',
        field: 'query',
      });
    }

    if (
      input.lspKind !== undefined &&
      (!Number.isInteger(input.lspKind) || input.lspKind < 1 || input.lspKind > 26)
    ) {
      throw new ToolValidationError({
        message: 'codebase-search: lspKind must be an integer between 1 and 26',
        field: 'lspKind',
      });
    }

    const signal = execOpts?.signal ?? ctx?.signal;
    signal?.throwIfAborted();

    const state = getIndexState();
    if (state.lastError) {
      const circuit = state.circuit;
      const retryHint =
        circuit.state === 'open'
          ? `Indexing is paused (circuit open, retry in ${Math.ceil(circuit.cooldownRemainingMs / 1000)}s); the user can run /codebase-reindex to retry now.`
          : 'Try /codebase-reindex.';
      throw new Error(`Index build failed: ${state.lastError}. ${retryHint}`);
    }

    const rawLimit =
      typeof input.limit === 'number' && Number.isFinite(input.limit) ? input.limit : 20;
    const limit = Math.max(1, Math.min(Math.trunc(rawLimit), 100));
    // Infrastructure failures (daemon down, invalid endpoint, index read
    // timeout, never-built index) THROW so the executor marks the call failed;
    // an empty `results` payload read as "nothing matched". A refresh in
    // progress with a cached answer is served `stale`; without one the server
    // refuses and that refusal is a failure too.
    let searched: Awaited<ReturnType<typeof searchCodebaseIndex>>;
    try {
      searched = await searchCodebaseIndex(
        {
          projectRoot: ctx.projectRoot,
          indexDir: codebaseIndexDirOverride(ctx),
          query: input.query,
          kind: input.kind?.toLowerCase(),
          lang: input.lang?.toLowerCase(),
          file: input.file ? input.file.replace(/\\/g, '/').replace(/^\.\//, '') : undefined,
          lspKind: input.lspKind,
          limit,
        },
        { signal },
      );
    } catch (err) {
      if (signal?.aborted) {
        signal.throwIfAborted();
      }
      if ((err as { name?: string }).name === 'IndexRefreshInProgressError') {
        throw new Error(
          `Index refresh in progress (${state.currentFile}/${state.totalFiles} files); this query has no cached answer yet — retry after the completed generation is published.`,
          { cause: err },
        );
      }
      throw new Error(
        `Index query failed: ${toErrorMessage(err)}. Fall back to grep/glob for this lookup.`,
        { cause: err },
      );
    }
    const { results, total, stale, indexSummary } = searched;
    // Process-local readiness resets on launch while the SQLite index persists.
    // A zero-hit query on a cold process therefore cannot by itself prove the
    // index is missing. P2.5: the server piggybacks the minimal summary
    // (totalFiles/lastIndexed) on zero-hit search responses, so this check no
    // longer needs a separate stats round trip over IPC.
    let hasPersistedIndex = state.ready || total > 0;
    if (!hasPersistedIndex && indexSummary) {
      hasPersistedIndex = indexSummary.totalFiles > 0 || indexSummary.lastIndexed !== null;
    }
    // Older servers (pre-P2.5) send no summary on zero hits — keep the stats
    // probe as the compatibility fallback for mixed client/server versions.
    if (!hasPersistedIndex && !indexSummary) {
      try {
        const stats = await codebaseIndexStats(
          { projectRoot: ctx.projectRoot, indexDir: codebaseIndexDirOverride(ctx) },
          { signal },
        );
        hasPersistedIndex = stats.totalFiles > 0 || stats.lastIndexed !== null;
      } catch (err) {
        if (signal?.aborted) signal.throwIfAborted();
        // Zero hits with an unverifiable index is not "nothing matched".
        throw new Error(
          `codebase-search found no results and could not verify the persisted index: ${toErrorMessage(err)}. Try /codebase-reindex or fall back to grep/glob.`,
          { cause: err },
        );
      }
    }
    if (!hasPersistedIndex) {
      throw new Error(
        'No persisted index data found. Run codebase-index to build it, then retry codebase-search.',
      );
    }
    return {
      // Project-relative like every other codebase-* tool (the index stores absolute paths).
      results: results.map((r) => ({ ...r, file: displayIndexPath(ctx.projectRoot, r.file) })),
      total,
      query: input.query,
      ...(stale
        ? {
            stale: true,
            indexStatus: `Index refresh in progress (${state.currentFile}/${state.totalFiles} files); results served from the previous generation — symbols from files being indexed may lag.`,
          }
        : {}),
    };
  },
};

export const codebaseSearchTool = withNextStepNote(codebaseSearchToolBase, searchNote);
