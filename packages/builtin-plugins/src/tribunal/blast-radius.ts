import type { TribunalChangedFile } from './changeset.js';
import type { TribunalGit } from './git.js';
import { grepRevisionArgs, type ResolvedTribunalTarget } from './target.js';

/** A symbol whose definition the changeset touches. */
export interface TribunalChangedSymbol {
  name: string;
  file: string;
  exported: boolean;
}

export interface TribunalReference {
  file: string;
  line: number;
  text: string;
}

export interface TribunalSymbolUsage {
  symbol: string;
  /** Head-side references outside the changed files. */
  references: TribunalReference[];
  /** Total references found, when more than were kept. */
  total: number;
}

export interface TribunalBlastRadius {
  symbols: TribunalChangedSymbol[];
  usages: TribunalSymbolUsage[];
  /** Test files whose names pair with a changed source file. */
  relatedTests: string[];
}

const MAX_SYMBOLS = 24;
const MAX_REFS_PER_SYMBOL = 8;
const MAX_REF_TEXT = 160;
const MIN_SYMBOL_LENGTH = 3;

const DECLARATION_PATTERNS: RegExp[] = [
  // TS/JS: exported or plain declarations.
  /^\s*(export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|class|interface|type|enum|const|let|var)\s+([A-Za-z_$][\w$]*)/,
  // Python
  /^\s*(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)/,
  // Rust
  /^\s*(pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:fn|struct|enum|trait|type|const|static)\s+([A-Za-z_]\w*)/,
  // Go
  /^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/,
];

const KEYWORDS = new Set([
  'constructor',
  'default',
  'function',
  'return',
  'async',
  'await',
  'static',
  'private',
  'public',
  'protected',
  'readonly',
  'get',
  'set',
  'new',
  'this',
  'self',
  'main',
  'init',
  'test',
]);

function declarationOf(line: string): { name: string; exported: boolean } | null {
  for (const [index, pattern] of DECLARATION_PATTERNS.entries()) {
    const match = pattern.exec(line);
    if (!match) continue;
    // The name is the last capture; the first capture (when present) marks export/pub.
    const name = match[match.length - 1];
    if (!name) continue;
    const exported = index === 0 || index === 2 ? Boolean(match[1]) : !name.startsWith('_');
    return { name, exported };
  }
  return null;
}

/**
 * Symbols whose declaration lines a patch adds or removes, plus the
 * declaration enclosing each changed line — named in the hunk header or seen
 * on an earlier line of the same hunk — since a body edit changes it too.
 */
export function extractChangedSymbols(
  files: readonly TribunalChangedFile[],
): TribunalChangedSymbol[] {
  const seen = new Map<string, TribunalChangedSymbol>();
  const add = (name: string, file: string, exported: boolean): void => {
    if (name.length < MIN_SYMBOL_LENGTH || KEYWORDS.has(name)) return;
    const prev = seen.get(name);
    if (!prev) seen.set(name, { name, file, exported });
    else if (exported && !prev.exported) prev.exported = true;
  };
  for (const file of files) {
    let enclosing: { name: string; exported: boolean } | null = null;
    for (const line of file.patch.split('\n')) {
      if (line.startsWith('+++') || line.startsWith('---')) continue;
      if (line.startsWith('@@')) {
        const context = line.replace(/^@@[^@]*@@\s?/, '');
        enclosing = context ? declarationOf(context) : null;
        continue;
      }
      const marker = line[0];
      if (marker !== '+' && marker !== '-' && marker !== ' ') continue;
      const decl = declarationOf(line.slice(1));
      if (marker === ' ') {
        if (decl) enclosing = decl;
        continue;
      }
      if (decl) add(decl.name, file.path, decl.exported);
      else if (enclosing) add(enclosing.name, file.path, enclosing.exported);
    }
  }
  return [...seen.values()]
    .sort((a, b) => Number(b.exported) - Number(a.exported))
    .slice(0, MAX_SYMBOLS);
}

/** Parses `git grep -n` output; `revPrefix` is the `<rev>:` git prepends for a revision search. */
export function parseGrepOutput(stdout: string, revPrefix: string): TribunalReference[] {
  const refs: TribunalReference[] = [];
  for (const raw of stdout.split('\n')) {
    if (!raw) continue;
    const rest = revPrefix && raw.startsWith(revPrefix) ? raw.slice(revPrefix.length) : raw;
    const match = /^(.+?):(\d+):(.*)$/.exec(rest);
    if (!match) continue;
    refs.push({
      file: match[1] as string,
      line: Number(match[2]),
      text: (match[3] as string)
        .trim()
        .slice(0, MAX_REF_TEXT)
        .replace(/[\uD800-\uDBFF]$/, ''),
    });
  }
  return refs;
}

const wordMatch = (text: string, symbol: string): boolean =>
  new RegExp(`(^|[^\\w$])${symbol.replace(/\$/g, '\\$')}($|[^\\w$])`).test(text);

/**
 * Where the head side uses the changed symbols, outside the changed files:
 * the call sites a reviewer must check a contract change against. Uses
 * `git grep` on the head revision, so it works for any commit, index or tree
 * without a code index.
 */
export async function findSymbolUsages(
  git: TribunalGit,
  target: ResolvedTribunalTarget,
  symbols: readonly TribunalChangedSymbol[],
  changedPaths: ReadonlySet<string>,
): Promise<TribunalSymbolUsage[]> {
  if (symbols.length === 0) return [];
  const revArgs = grepRevisionArgs(target);
  const result = await git(
    [
      'grep',
      '-n',
      '-I',
      '-w',
      '-F',
      '--full-name',
      '--max-count=3',
      ...symbols.flatMap((s) => ['-e', s.name]),
      ...revArgs,
      '--',
      '.',
      ':(exclude)*.md',
      ':(exclude)*.lock',
      ':(exclude)*.snap',
    ],
    { timeoutMs: 30_000 },
  );
  // Exit 1 means "no match"; anything else is a failure we report as no usages.
  if (result.code !== 0) return [];
  const revPrefix = target.head.kind === 'commit' ? `${target.head.rev}:` : '';
  const refs = parseGrepOutput(result.stdout, revPrefix).filter((r) => !changedPaths.has(r.file));
  return symbols.map((symbol) => {
    const matches = refs.filter((r) => wordMatch(r.text, symbol.name));
    return {
      symbol: symbol.name,
      references: matches.slice(0, MAX_REFS_PER_SYMBOL),
      total: matches.length,
    };
  });
}

const TEST_FILE = /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[^./]+$/;

function stem(p: string): string {
  const base = p.slice(p.lastIndexOf('/') + 1);
  return base.replace(/\.(test|spec)(?=\.)/, '').replace(/\.[^.]+$/, '');
}

/** Test files in the head tree that pair with a changed source file by name. */
export function pairRelatedTests(
  changed: readonly TribunalChangedFile[],
  treePaths: readonly string[],
): string[] {
  const stems = new Set(
    changed
      .filter((f) => !TEST_FILE.test(f.path))
      .map((f) => stem(f.path))
      .filter((s) => s.length >= 3),
  );
  if (stems.size === 0) return [];
  const changedSet = new Set(changed.map((f) => f.path));
  const out: string[] = [];
  for (const p of treePaths) {
    if (!TEST_FILE.test(p) || changedSet.has(p)) continue;
    const s = stem(p);
    if (stems.has(s) || [...stems].some((x) => s.startsWith(`${x}-`) || s.startsWith(`${x}.`))) {
      out.push(p);
      if (out.length >= 20) break;
    }
  }
  return out;
}

/** Head-side tracked paths, for test pairing. */
export async function listHeadPaths(
  git: TribunalGit,
  target: ResolvedTribunalTarget,
): Promise<string[]> {
  const args =
    target.head.kind === 'commit'
      ? ['ls-tree', '-r', '-z', '--name-only', '--full-tree', target.head.rev]
      : ['ls-files', '-z', '--full-name'];
  const result = await git(args);
  return result.code === 0 ? result.stdout.split('\0').filter(Boolean) : [];
}

export async function computeBlastRadius(
  git: TribunalGit,
  target: ResolvedTribunalTarget,
  files: readonly TribunalChangedFile[],
): Promise<TribunalBlastRadius> {
  const symbols = extractChangedSymbols(files);
  const changedPaths = new Set(files.map((f) => f.path));
  const [usages, headPaths] = await Promise.all([
    findSymbolUsages(git, target, symbols, changedPaths),
    listHeadPaths(git, target),
  ]);
  return { symbols, usages, relatedTests: pairRelatedTests(files, headPaths) };
}
