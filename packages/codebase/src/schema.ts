// ─── Symbol kind taxonomy ───────────────────────────────────────────────────────

/**
 * Language a symbol belongs to.
 *
 * First-class parsers exist for TS/JS, Go, Python, Rust, JSON, YAML.
 * All other langs are still indexed via the generic regex extractor so
 * monorepos are never silently skipped just because a native toolchain
 * is missing. `'other'` covers unusual extensions / special filenames.
 */
export type SymbolLang =
  | 'ts'
  | 'js'
  | 'tsx'
  | 'jsx'
  | 'go'
  | 'py'
  | 'rs'
  | 'json'
  | 'yaml'
  | 'c'
  | 'cpp'
  | 'java'
  | 'csharp'
  | 'php'
  | 'ruby'
  | 'swift'
  | 'kotlin'
  | 'scala'
  | 'shell'
  | 'sql'
  | 'md'
  | 'toml'
  | 'html'
  | 'css'
  | 'vue'
  | 'svelte'
  | 'dart'
  | 'lua'
  | 'r'
  | 'proto'
  | 'graphql'
  | 'zig'
  | 'elixir'
  | 'haskell'
  | 'other';

/** What kind of symbol this is. */
export type SymbolKind =
  | 'class'
  | 'interface'
  | 'enum'
  | 'type'
  | 'function'
  | 'method'
  | 'var'
  | 'const'
  | 'let'
  | 'property'
  | 'parameter'
  | 'namespace'
  | 'object' // JSON root object
  | 'literal' // scalar value in JSON/YAML
  | 'schema' // JSON Schema $ref/$schema entry
  // Rust-specific
  | 'struct'
  | 'trait'
  | 'impl'
  | 'static'
  | 'mod';

/**
 * Name of the synthetic `mod` symbol that owns the refs of a file declaring
 * nothing (a test file, a barrel of re-exports, an entry script) — see the
 * indexer's `moduleOwnerSymbol`. Not an identifier, so no ref resolves to it
 * by name; it is the file itself, never a declaration anyone could delete.
 */
export const MODULE_OWNER_NAME = '<module>';

/** A single indexed code symbol. */
export interface Symbol {
  id: number;
  lang: SymbolLang;
  kind: SymbolKind;
  name: string;
  file: string; // absolute path
  line: number; // 1-based
  col: number; // 0-based
  signature: string; // e.g. "function foo(a: string): Promise<void>"
  docComment: string; // JSDoc / docstring first line
  scope: string; // e.g. "MyClass.method" or module-level ""
  text: string; // concatenated searchable text: name + signature + docComment
  /** Optional 1-based inclusive end line of the symbol declaration. */
  endLine?: number | undefined;
  /** Whether the symbol is exported / publicly visible at module scope. */
  isExported?: boolean | undefined;
  /** Deterministic structural signature hash for fine-grained change classification. */
  signatureHash?: string | undefined;
}

/** Extracted symbols and cross-references for one file. */
export interface FileSymbols {
  file: string;
  lang: SymbolLang;
  symbols: Symbol[];
  refs?: Ref[] | undefined; // cross-references extracted from this file (optional for back-compat)
  mtimeMs: number;
}

/** Source file metadata tracked for incremental indexing. */
export interface FileMeta {
  file: string;
  lang: SymbolLang;
  mtimeMs: number;
  symbolCount: number;
  lastIndexed: number; // unix ms
  /**
   * xxHash64 of the file's UTF-8 bytes (Phase 2). `undefined` for callers
   * that don't compute it; the writer stores an empty string in that case.
   * The indexer compares this against the current file's hash to skip
   * re-parsing when content is byte-identical despite an mtime change.
   */
  contentHash?: string | undefined;
  /**
   * Git blob id the row was built from — see the `files.git_blob` column.
   * Omitted by every writer except the full-run blob pass, and an omitted
   * value is stored as '' ("unknown"): rewriting a file's rows invalidates
   * any trust the old content had earned.
   */
  gitBlob?: string | undefined;
}

/** Statistics about the index. */
export interface IndexStats {
  /** Absent on older daemons. Times refer to published runs, not attempts. */
  freshness?: {
    lastFullScanAt: number | null;
    lastSuccessfulFullScanAt: number | null;
    lastIncrementalUpdateAt: number | null;
    lastFullScanErrors: number | null;
    lastFullScanFailedFiles: number | null;
    lastFullScanComplete: boolean | null;
  };
  totalSymbols: number;
  totalFiles: number;
  byLang: Record<SymbolLang, number>;
  byKind: Record<SymbolKind, number>;
  indexPath: string;
  lastIndexed: number | null;
  sizeBytes: number;
  version: number;
}

/** Result of a search query. */
export interface SearchResult {
  id: number;
  name: string;
  kind: SymbolKind;
  lang: SymbolLang;
  file: string;
  line: number;
  col: number;
  signature: string;
  docComment: string;
  score: number;
  snippet: string;
  /** Original LSP SymbolKind number if the result was filtered by an LSP kind. */
  lspKind?: number | undefined;
}

/** Result of a full reindex. */
export interface IndexResult {
  /**
   * Files actually parsed and committed with one or more symbols this run
   * (P5.15: exactly `fileOutcomes.parsed`). Skipped (mtime/hash-unchanged),
   * empty, and failed files are reported separately in `fileOutcomes` —
   * historically they inflated this number, misreading incremental runs as
   * doing full work.
   */
  filesIndexed: number;
  /** Outcome detail for this run. Optional for compatibility with older project daemons. */
  fileOutcomes?:
    | {
        /** Files parsed and committed with one or more symbols. */
        parsed: number;
        /** Files reused from trusted metadata or an unchanged content hash. */
        skipped: number;
        /** Files successfully represented in the index with zero symbols. */
        empty: number;
        /** Files that could not be read, parsed, or committed. */
        failed: number;
      }
    | undefined;
  symbolsIndexed: number;
  langStats: Record<SymbolLang, number>;
  durationMs: number;
  errors: string[];
  /**
   * Present when `runStartupIndex` detected a corrupt/stale index (SQLite
   * constraint failure) and automatically recovered by wiping and rebuilding
   * with `force: true`. The original failure message is preserved here so
   * callers diagnosing intermittent crashes can distinguish a normal rebuild
   * from one triggered by corruption recovery.
   */
  autoRecovered?: { failure: string; rebuiltWithForce: true } | undefined;
  /**
   * Files whose index rows this run rewrote, added or removed. `0` means the
   * run published nothing new — the watcher's echo of an edit the tool already
   * indexed — so consumers can keep their caches and generation. Absent from
   * older daemons: treat absent as "changed".
   */
  changedFiles?: number | undefined;
  /**
   * False when the run left every row, edge and rank as it found them. The
   * project server keeps its generation (and with it every query cache and
   * every client's view) for such a run. Absent from older daemons.
   */
  contentChanged?: boolean | undefined;
}

// ─── Cross-reference types ───────────────────────────────────────────────────

/** What kind of reference this is. */
export type CallType = 'call' | 'type_ref' | 'inherit' | 'implement' | 'import';

/** A cross-reference between two symbols (who references whom). */
export interface Ref {
  id?: number | undefined;
  fromId: number; // symbol that makes the reference
  toName: string; // resolved name of the referenced symbol
  toId?: number | undefined; // resolved target symbol id (filled after index resolution)
  callType: CallType; // kind of reference
  line: number; // source line where the reference occurs
  /**
   * Language of the *referencing* file. Name resolution (`toName` → `toId`) is
   * scoped to the referencing language's family, because a global name match
   * links unrelated declarations across languages: `New`/`Get`/`String` in Go,
   * `main`/`__init__` in Python and TS all collide otherwise.
   */
  lang?: SymbolLang | undefined;
  /**
   * Module specifier for `import` refs, verbatim as written in the source
   * (`./foo.js`, `github.com/org/repo/pkg`, `os.path`, `crate::parser`,
   * `com.example.Thing`). `undefined` for every other ref kind.
   *
   * This is deliberately separate from {@link toName}: TS/JS import refs put
   * the imported *symbol* name in `toName` so the dead-code BFS can traverse
   * module boundaries, which means `toName` cannot also carry the module path.
   */
  module?: string | undefined;
  /**
   * Target file an `import` ref resolves to, filled by the post-index module
   * resolution pass. Absolute path, or `undefined` for external/unresolvable
   * modules (stdlib, third-party dependencies).
   */
  toFile?: string | undefined;
}

/**
 * A call site — the enriched result of an incoming/outgoing calls query.
 *
 * Unlike the raw `Ref` type, this carries the full caller/callee symbol
 * metadata (name, kind, file, line, signature) so the agent gets a
 * self-contained answer without a second lookup.
 */
export interface CallSite {
  /** The symbol that makes or receives the call. */
  symbol: {
    id: number;
    name: string;
    kind: SymbolKind;
    lang: SymbolLang;
    file: string;
    line: number;
    signature: string;
  };
  /** Kind of reference: call, type_ref, inherit, implement, import. */
  callType: CallType;
  /** Source line where the reference occurs. */
  line: number;
}

// ─── CodeMap graph types ──────────────────────────────────────────────────────

/** A node in the code-map dependency graph. */
export interface GraphNode {
  id: string;
  label: string;
  kind: 'package' | 'file' | 'symbol';
  /** Package name (packages/) or undefined. */
  package?: string | undefined;
  /** File path (relative to project root) or undefined for package-level. */
  file?: string | undefined;
  /** Symbol id when kind === 'symbol'. */
  symbolId?: number | undefined;
  /** Symbol kind when kind === 'symbol'. */
  symbolKind?: SymbolKind | undefined;
  /** Number of symbols contained (for package/file nodes). */
  symbolCount?: number | undefined;
  /** Number of files contained (for package nodes). */
  fileCount?: number | undefined;
  /** Source language when the node represents a file or symbol. */
  lang?: SymbolLang | undefined;
  /** Declaration line when the node represents a symbol. */
  line?: number | undefined;
  /** Indexed declaration signature when the node represents a symbol. */
  signature?: string | undefined;
  /** Indexed declaration scope when the node represents a symbol. */
  scope?: string | undefined;
  /** True when this is a direct relation outside the current drill-down scope. */
  external?: boolean | undefined;
  // ── Atlas enrichment ────────────────────────────────────────────────────────
  // Every field below is optional and absent unless the corresponding pass has
  // run, so a graph read against an index that predates them is unchanged.
  /**
   * Global PageRank centrality, max-normalised to 1.0 across the whole index —
   * so it is comparable between nodes of the same kind, not across kinds.
   * Package nodes carry the sum of their files' ranks.
   */
  rank?: number | undefined;
  /** Plain-language description of the node, from the concept layer. */
  concept?: string | undefined;
  /**
   * The load-bearing source span the summary was drawn from, 1-based and
   * inclusive. A summary can drift from the code; this cannot.
   */
  crux?: { start: number; end: number } | undefined;
  /** Name of the subsystem this node's file belongs to, when one was derived. */
  subsystem?: string | undefined;
  /** `files.mtime_ms` — last modification, for recency shading. */
  lastModifiedMs?: number | undefined;
  /** Number of active SAGE memories anchored to this node's file or symbol. */
  memoryCount?: number | undefined;
  /** Active SAGE institutional memories anchored to this node. */
  memories?: Array<{ id: string; kind: string; text: string }> | undefined;
  /** True when WrongTrace marks this file as fragile / high-churn. */
  isFragile?: boolean | undefined;
  /** Number of recent edit/revert thrashing cycles reported by WrongTrace. */
  thrashingCount?: number | undefined;
  /** WrongTrace file health score (0..100). */
  healthScore?: number | undefined;
  /** Active WrongTrace file lock owner when locked by an agent. */
  lockOwner?: string | undefined;
}

/** A directed edge: source references / depends-on target. */
export interface GraphEdge {
  source: string;
  target: string;
  /** Number of refs contributing to this edge (weight). */
  weight: number;
  /** Dominant ref type: 'call', 'import', 'type_ref', etc. */
  refType: CallType;
}

/** Complete graph response. */
export interface CodeMapGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /**
   * True when the project server served a previous generation's cached
   * answer while a refresh was publishing (stale-read serving). Never set
   * by the worker/inline path, which refuses reads during a refresh.
   */
  stale?: boolean | undefined;
}

// ─── Schema version ───────────────────────────────────────────────────────────

// v2: added the symbols_fts FTS5 table (ranked search moved into SQLite).
// v3: parser/search format update (navigable TS declarations, valid ref owners,
//     acronym/digit token splitting). Derived data must be rebuilt.
// v4: multi-language relations — refs gained `lang` (scopes name resolution to
//     one language family), `module` (import specifier, kept apart from the
//     symbol name TS stores in to_name) and `to_file` (module resolution result,
//     computed once at index time so graph readers stay language-agnostic).
// A version mismatch on open drops & rebuilds the index (it is derived data).
// Non-structural CodeMap relation migrations use `relation_graph_version`
// metadata so older running processes sharing the DB cannot downgrade it.
export const SCHEMA_VERSION = 5;
