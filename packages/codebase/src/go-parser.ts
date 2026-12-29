/**
 * Go source symbol extraction using `go/parser`.
 *
 * Runs the extraction program from `toolchain-scripts.ts` under `go run`, with
 * the source on stdin, and decodes its JSON. When the toolchain is missing or
 * the run yields nothing, a line-based extractor keeps the file indexed.
 *
 * Extracts: func, method, type, const, var
 */

import { resolveWin32Command } from '@wrongstack/primitives';
import { parseParserOutput, toIndexSymbols } from './parser-output.js';
import type { FileSymbols, Symbol as IndexSymbol, SymbolLang } from './schema.js';
import { withSpawnGate } from './spawn-gate.js';
import {
  GO_PARSE_SCRIPT,
  goSpawnOptions,
  privateScriptPath,
  runToolchainChild,
} from './toolchain-scripts.js';

// ─── Public API ─────────────────────────────────────────────────────────────

export async function parseSymbols(opts: {
  file: string;
  content: string;
  lang: SymbolLang;
}): Promise<FileSymbols> {
  const { file, content, lang } = opts;

  try {
    // Serialize go child processes process-wide (same gate as Python).
    const parsed = await withSpawnGate(() => syncGoParse(file, content, lang));
    if (parsed.symbols.length > 0) {
      return parsed;
    }
    // No symbols means the toolchain is missing or the file failed to parse.
    // Keep any refs the run did produce rather than discarding them with it.
    const fallback = parseGoWithoutToolchain(file, content, lang);
    return parsed.refs?.length ? { ...fallback, refs: parsed.refs } : fallback;
  } catch {
    /* v8 ignore next -- syncGoParse has its own catch; this outer guard is defensive. */
    return parseGoWithoutToolchain(file, content, lang);
  }
}

export { detectLang } from './languages.js';

// ─── Lightweight fallback parser ────────────────────────────────────────────

/** `func Name(`, `func Name[T any](`, `func (r *Recv[T]) Name(` — receiver type in group 1. */
const GO_FUNC_RE =
  /^func(?=\s|\()\s*(?:\(\s*(?:[_\p{L}][_\p{L}\p{Nd}]*\s+)?\*?\s*([_\p{L}][_\p{L}\p{Nd}]*)(?:\[[^\]]*\])?\s*\)\s*)?([_\p{L}][_\p{L}\p{Nd}]*)\s*[[(]/u;
const GO_SPEC_NAME = /\s*([_\p{L}][_\p{L}\p{Nd}]*)\s*(,?)/uy;

/**
 * Blank comment and string/rune literal contents, keeping offsets and newlines.
 * Quote characters survive so the line structure stays readable.
 */
export function maskGoNonCode(src: string): string {
  const blank = (text: string): string => text.replace(/[^\n]/g, ' ');
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i] as string;
    const next = src[i + 1];
    if (c === '/' && next === '/') {
      const newline = src.indexOf('\n', i);
      const stop = newline === -1 ? n : newline;
      out += blank(src.slice(i, stop));
      i = stop;
      continue;
    }
    if (c === '/' && next === '*') {
      // Go block comments do not nest.
      const end = src.indexOf('*/', i + 2);
      const stop = end === -1 ? n : end + 2;
      out += blank(src.slice(i, stop));
      i = stop;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const raw = c === '`';
      let j = i + 1;
      while (j < n && src[j] !== c && (raw || src[j] !== '\n')) {
        j += !raw && src[j] === '\\' ? 2 : 1;
      }
      if (j < n && src[j] === c) {
        out += c + blank(src.slice(i + 1, j)) + c;
        i = j + 1;
      } else {
        const stop = Math.min(j, n);
        out += c + blank(src.slice(i + 1, stop));
        i = stop;
      }
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/**
 * Line-based extraction for when `go run` is unavailable or failed.
 *
 * Runs over {@link maskGoNonCode} output and only reads declarations at the top
 * level. Previously it scanned every trimmed line of the raw source, so:
 *  - a `(` or `}` inside a string or comment tripped the delimiter check and
 *    the whole file indexed empty (`strings.Split(s, "(")` is enough);
 *  - every `var x` / `type t` local inside a function body became a
 *    package-level symbol;
 *  - generic functions (`func Map[T any](`) were missing, grouped
 *    `const ( … )` / `var ( … )` members were missing, and methods were
 *    scoped `pkg.Name` instead of the native parser's `pkg.Recv.Name`.
 */
export function parseGoWithoutToolchain(
  filePath: string,
  content: string,
  lang: SymbolLang = 'go',
): FileSymbols {
  const code = maskGoNonCode(content);
  const packageName = code.match(/^\s*package\s+([_\p{L}][_\p{L}\p{Nd}]*)/mu)?.[1];
  if (!packageName || hasUnbalancedDelimiters(code)) {
    return { file: filePath, lang, symbols: [], mtimeMs: Date.now() };
  }

  const symbols: IndexSymbol[] = [];
  const qualify = (...parts: string[]): string => [packageName, ...parts].filter(Boolean).join('.');
  const codeLines = code.split('\n');
  const srcLines = content.split('\n');
  let braces = 0;
  let parens = 0;
  let brackets = 0;
  let continued = false;
  let group: 'const' | 'var' | 'type' | null = null;
  let offset = 0;

  for (const [idx, line] of codeLines.entries()) {
    const trimmed = line.trimStart();
    const start = offset + line.length - trimmed.length;
    offset += line.length + 1;
    const add = (
      kind: IndexSymbol['kind'],
      name: string,
      scope: string,
      col = line.length - trimmed.length,
    ): void => {
      if (name === '_') return;
      addFallbackSymbol(symbols, {
        filePath,
        lang,
        kind,
        name,
        line: idx + 1,
        col,
        signature:
          kind === 'function' || kind === 'method'
            ? funcSignature(code, start)
            : (srcLines[idx] ?? '').trim(),
        doc: docAbove(srcLines, codeLines, idx),
        scope,
      });
    };

    const addSpec = (kind: 'type' | 'var' | 'const', skip: number) => {
      GO_SPEC_NAME.lastIndex = line.length - trimmed.length + skip;
      let previous = 0;
      let column = 0;
      for (let next = GO_SPEC_NAME.exec(line); next; next = GO_SPEC_NAME.exec(line)) {
        const name = next[1]!;
        const pos = next.index + next[0].indexOf(name);
        column += Buffer.byteLength(srcLines[idx]?.slice(previous, pos) ?? '');
        previous = pos;
        add(kind, name, packageName, column);
        if (kind === 'type' || !next[2]) break;
      }
    };
    if (braces === 0 && parens === 0 && brackets === 0) {
      group = null;
      continued = false;
      const fn = GO_FUNC_RE.exec(trimmed);
      const opener = /^(const|var|type)\s*\(/.exec(trimmed);
      if (fn?.[2]) {
        add(fn[1] ? 'method' : 'function', fn[2], fn[1] ? qualify(fn[1], fn[2]) : qualify(fn[2]));
      } else if (opener?.[1]) {
        group = opener[1] as 'const' | 'var' | 'type';
        addSpec(group, opener[0].length);
      } else {
        const decl = /^(const|var|type)\s+/.exec(trimmed);
        if (decl) addSpec(decl[1] as 'const' | 'var' | 'type', decl[0].length);
      }
    } else if (group && braces === 0 && parens === 1 && brackets === 0 && !continued) {
      addSpec(group, 0);
    }

    for (const ch of line) {
      if (ch === '{') braces++;
      else if (ch === '}') braces--;
      else if (ch === '(') parens++;
      else if (ch === ')') parens--;
      else if (ch === '[') brackets++;
      else if (ch === ']') brackets--;
    }
    if (group && trimmed && braces === 0 && parens === 1 && brackets === 0) {
      // An operator at the end of a spec keeps its expression open.
      continued =
        /[=+*/%&|^<>!.-]\s*$/.test(trimmed) || (trimmed.includes('=') && /,\s*$/.test(trimmed));
    }
  }

  return { file: filePath, lang, symbols, mtimeMs: Date.now() };
}

/** A declaration from `func` to its body, on one line, as the toolchain gives it. */
function funcSignature(code: string, start: number): string {
  let depth = 0;
  let end = start;
  for (; end < code.length; end++) {
    const ch = code[end];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === '{') {
      // `interface{}` and `struct{…}` are types in the header, not the body.
      if (depth === 0 && !/\b(?:interface|struct)\s*$/.test(code.slice(start, end))) break;
      depth++;
    } else if (ch === '}') depth--;
    else if (ch === '\n' && depth === 0) break;
  }
  // `code` has its comments blanked: one between two parameters is not signature.
  return code
    .slice(start, end)
    .replace(/\s+/g, ' ')
    .replace(/([([]) /g, '$1')
    .replace(/,? ([)\]])/g, '$1')
    .trim();
}

/** First line of the comment that ends on the line above, `//go:` directives aside. */
function docAbove(srcLines: string[], codeLines: string[], idx: number): string {
  let first = idx;
  while (first > 0 && srcLines[first - 1]?.trim() && !codeLines[first - 1]?.trim()) first--;
  for (const line of srcLines.slice(first, idx)) {
    if (/^\s*\/\/\w+:\S/.test(line)) continue;
    const text = line
      .replace(/^\s*(?:\/\/|\/\*+|\*(?!\/))?/, '')
      .replace(/\*\/\s*$/, '')
      .trim();
    if (text) return [...text].slice(0, 200).join('');
  }
  return '';
}

function addFallbackSymbol(
  symbols: IndexSymbol[],
  opts: {
    filePath: string;
    lang: SymbolLang;
    kind: IndexSymbol['kind'];
    name: string;
    line: number;
    col: number;
    signature: string;
    doc: string;
    scope: string;
  },
): void {
  symbols.push({
    id: 0,
    lang: opts.lang,
    kind: opts.kind,
    name: opts.name,
    file: opts.filePath,
    line: opts.line,
    col: opts.col,
    signature: opts.signature,
    docComment: opts.doc,
    scope: opts.scope,
    text: [opts.name, opts.signature, opts.doc].filter(Boolean).join(' '),
  });
}

function hasUnbalancedDelimiters(content: string): boolean {
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const closers = new Set(Object.values(pairs));
  const stack: string[] = [];
  for (const ch of content) {
    if (pairs[ch]) {
      stack.push(pairs[ch]);
    } else if (closers.has(ch) && stack.pop() !== ch) {
      return true;
    }
  }
  return stack.length > 0;
}

// ─── Native parse via `go run` ───────────────────────────────────────────────

async function syncGoParse(
  filePath: string,
  content: string,
  lang: SymbolLang,
): Promise<FileSymbols> {
  const empty: FileSymbols = { file: filePath, lang, symbols: [], mtimeMs: Date.now() };
  // Feed the source over stdin — never pass the target .go file as a CLI arg.
  // `go run script.go target.go` makes the toolchain treat target.go as a
  // second package file ("named files must all be in one directory") and
  // refuses *_test.go outright.
  try {
    const scriptPath = await privateScriptPath('ws-go-parse-', 'parse.go', GO_PARSE_SCRIPT);
    // argv-array form (no shell); the Go binary is resolved via PATHEXT on Windows.
    const result = await runToolchainChild(
      resolveWin32Command('go'),
      ['run', scriptPath],
      content,
      15_000,
      goSpawnOptions(scriptPath),
    );
    if (result?.code !== 0 || !result.stdout.trim()) return empty;

    const { symbols, refs } = parseParserOutput(result.stdout, lang);
    return {
      file: filePath,
      lang,
      symbols: toIndexSymbols(symbols, filePath, lang),
      refs,
      mtimeMs: Date.now(),
    };
  } catch {
    return empty;
  }
}
