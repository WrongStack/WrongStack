import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parsePythonTree } from '../../codebase/src/py-tree-parser.js';
import {
  maskGoNonCode,
  parseSymbols as parseGo,
  parseGoWithoutToolchain,
} from '../src/codebase-index/go-parser.js';
import { runGoBatch, runPyBatch } from '../src/codebase-index/parser-batch.js';
import { parseSymbols as parsePy, resolvePythonBinary } from '../src/codebase-index/py-parser.js';
import type { Symbol as IndexSymbol } from '../src/codebase-index/schema.js';
import { __privateScriptPathsForTest } from '../src/codebase-index/toolchain-scripts.js';

const HAS_GO = spawnSync('go', ['version'], { windowsHide: true }).status === 0;

const SCHEMA_KINDS = new Set([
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
]);

const view = (symbols: readonly IndexSymbol[]) =>
  symbols.map((s) => ({
    kind: s.kind,
    name: s.name,
    line: s.line,
    col: s.col,
    scope: s.scope,
    signature: s.signature,
    doc: s.docComment,
  }));

const GO_SRC = [
  'package shapes',
  '',
  'type List[T any] struct{ items []T }',
  '',
  '// Push appends values.',
  'func (l *List[T]) Push(a, b T, rest ...T) {}',
  '',
  'func Map[T any](xs []T) []T { return xs }',
  '',
  'const (',
  '\tSmall = iota',
  '\tLarge',
  ')',
].join('\n');

describe.skipIf(!HAS_GO)('go toolchain parser', () => {
  it('single-file and batch paths produce identical symbols', { timeout: 120_000 }, async () => {
    const single = await parseGo({ file: 'shapes.go', content: GO_SRC, lang: 'go' });
    const batch = (await runGoBatch([{ file: 'shapes.go', content: GO_SRC, lang: 'go' }])).get(
      'shapes.go',
    );
    expect(batch).toBeDefined();
    // The batch program used to report 1-based columns.
    expect(view(batch?.symbols ?? [])).toEqual(view(single.symbols));
    expect(single.symbols.find((s) => s.name === 'Map')?.col).toBe(0);
  });

  it('scopes generic receivers and keeps complete signatures', { timeout: 120_000 }, async () => {
    const { symbols } = await parseGo({ file: 'shapes.go', content: GO_SRC, lang: 'go' });
    expect(symbols.find((s) => s.name === 'Push')).toMatchObject({
      kind: 'method',
      scope: 'shapes.List.Push',
      signature: 'func (l *List[T]) Push(a, b T, rest ...T)',
      docComment: 'Push appends values.',
    });
    expect(symbols.find((s) => s.name === 'Map')?.signature).toBe('func Map[T any](xs []T) []T');
    expect(symbols.find((s) => s.name === 'List')?.signature).toBe(
      'type List[T any] struct{ items []T }',
    );
  });

  it('ignores the go.mod of the directory wstack runs in', { timeout: 120_000 }, async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-hostile-gomod-'));
    await fs.writeFile(
      path.join(dir, 'go.mod'),
      'module hostile\n\ngo 1.99\n\ntoolchain go1.99.0\n',
    );
    const previous = process.cwd();
    process.chdir(dir);
    try {
      const { symbols, refs } = await parseGo({
        file: 'hello.go',
        content: 'package main\n\nfunc Hello[T any]() {}\n',
        lang: 'go',
      });
      // Only `go run` returns references, also when there are none; the regex
      // fallback leaves them out.
      expect(refs).toBeDefined();
      expect(symbols.find((s) => s.name === 'Hello')?.signature).toBe('func Hello[T any]()');
    } finally {
      process.chdir(previous);
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('go regex fallback', () => {
  const fallback = (code: string) =>
    parseGoWithoutToolchain('demo.go', 'package demo\n' + code).symbols;

  it('accepts Go letters in package and function identifiers', () => {
    expect(
      parseGoWithoutToolchain('demo.go', 'package örnek\nfunc Ölç() {}').symbols[0]?.scope,
    ).toBe('örnek.Ölç');
  });

  it('recognizes receivers without whitespace after func', () => {
    expect(fallback('func(t *T)Run(){}')[0]?.scope).toBe('demo.T.Run');
  });

  it('locates both names in a value specification', () => {
    expect(fallback('var A, B int').map((s) => s.col)).toEqual([4, 7]);
  });

  it.each([
    ['const (A = 1)', ['A']],
    ['const (\n A = 1 +\n other\n B = 2\n)', ['A', 'B']],
    ['type (\n Box[\n T any,\n ] struct { v T }\n End int\n)', ['Box', 'End']],
  ] as const)('extracts grouped declarations in %s', (source, expected) => {
    expect(fallback(source).map((s) => s.name)).toEqual(expected);
  });

  it('survives delimiters in literals and indexes only top-level declarations', () => {
    const { symbols } = parseGoWithoutToolchain(
      '/p/tools.go',
      [
        'package tools',
        '',
        '// func ghost() {}',
        'const (',
        '\tOpen = "("',
        '\tClose, Other = ")", `}`',
        '\t_ = iota',
        ')',
        '',
        'type Box[T any] struct{ v T }',
        '',
        'func (b *Box[T]) Get() T {',
        '\tvar local = strings.Split("a(b", "(")',
        '\ttype inner struct{}',
        '\treturn b.v',
        '}',
        '',
        'func Map[T any](xs []T) []T { return xs }',
        'var x, y int',
      ].join('\n'),
    );
    expect(symbols.map((s) => `${s.kind}:${s.name}`)).toEqual([
      'const:Open',
      'const:Close',
      'const:Other',
      'type:Box',
      'method:Get',
      'function:Map',
      'var:x',
      'var:y',
    ]);
    expect(symbols.find((s) => s.name === 'Get')?.scope).toBe('tools.Box.Get');
  });

  const DECLARATIONS = [
    'package shapes',
    '',
    '/*',
    'Area adds up.',
    '*/',
    'func Area(',
    '\tw, h int, // both',
    '\topts ...interface{},',
    ') (total int, err error) {',
    '\treturn w * h, nil',
    '}',
    '',
    '//go:noinline',
    '// Each calls f.',
    '// It stops early.',
    'func (l *List[T]) Each(f func(x struct{ A int }) bool) { l.walk(f) }',
    '',
    '// Not a doc comment.',
    '',
    'func Plain() {}',
    '',
    'const (',
    '\t// Small is small.',
    '\tSmall = 1',
    ')',
    '',
  ].join('\n');
  const described = (symbols: readonly IndexSymbol[]) =>
    symbols.map((s) => [s.name, s.kind === 'const' ? '' : s.signature, s.docComment]);

  it('gives signatures without the body, and doc comments', () => {
    const { symbols } = parseGoWithoutToolchain('/p/shapes.go', DECLARATIONS);
    expect(described(symbols)).toEqual([
      ['Area', 'func Area(w, h int, opts ...interface{}) (total int, err error)', 'Area adds up.'],
      ['Each', 'func (l *List[T]) Each(f func(x struct{ A int }) bool)', 'Each calls f.'],
      ['Plain', 'func Plain()', ''],
      ['Small', '', 'Small is small.'],
    ]);
  });

  it.skipIf(!HAS_GO)('agrees with the toolchain', { timeout: 120_000 }, async () => {
    const native = await parseGo({ file: 'shapes.go', content: DECLARATIONS, lang: 'go' });
    expect(native.refs).toBeDefined();
    const fallback = parseGoWithoutToolchain('shapes.go', DECLARATIONS);
    expect(described(fallback.symbols)).toEqual(described(native.symbols));
  });

  it('still refuses genuinely unbalanced source', () => {
    expect(parseGoWithoutToolchain('/p/a.go', 'package main\nfunc {').symbols).toEqual([]);
  });

  it('masks without moving offsets', () => {
    const src = 'a := "x(" // c)\n/* { */ b := `\n}` + \'(\'';
    const masked = maskGoNonCode(src);
    expect(masked).toHaveLength(src.length);
    expect(masked.split('\n')).toHaveLength(src.split('\n').length);
    expect(masked).not.toMatch(/[(){}]/);
  });
});

const PY_FILE = 'C:\\repo\\pkg\\svc.pyw';
const PY_SRC = `\ufeff${[
  '# Türkçe yorum: ğüşıöç İŞ',
  'import os',
  'from typing import List as L',
  '',
  'class Svc:',
  '    """Service façade."""',
  '    @staticmethod',
  '    def make(): pass',
  '    @classmethod',
  '    def build(cls, *args, key=None, **kw): pass',
  '    @property',
  '    def size(self): return 1',
  '    async def run(self): pass',
  '',
  'async def main():',
  '    """Entry point."""',
  '',
  'değer, ŞEY = 1, 2',
].join('\n')}\n`;

describe('python toolchain parser', () => {
  it('emits schema kinds, no import symbols, and parses UTF-8 with a BOM', async (ctx) => {
    const bin = await resolvePythonBinary();
    if (!bin) return ctx.skip();

    const single = await parsePy({ file: PY_FILE, content: PY_SRC, lang: 'py' });
    expect(Object.fromEntries(single.symbols.map((s) => [s.name, s.kind]))).toEqual({
      Svc: 'class',
      make: 'method',
      build: 'method',
      size: 'property',
      run: 'method',
      main: 'function',
      değer: 'var',
      ŞEY: 'const',
    });
    expect(single.symbols.every((s) => SCHEMA_KINDS.has(s.kind))).toBe(true);
    expect(single.symbols.find((s) => s.name === 'build')?.signature).toBe(
      'def build(cls, *args, key, **kw)',
    );
    expect(single.symbols.find((s) => s.name === 'run')?.signature).toBe('async def run(self)');
    expect(single.symbols.find((s) => s.name === 'Svc')?.docComment).toBe('Service façade.');
    expect(single.symbols.find((s) => s.name === 'main')?.scope).toBe('svc.main');
    expect(single.refs?.some((r) => r.callType === 'import' && r.module === 'os')).toBe(true);

    const batch = (await runPyBatch([{ file: PY_FILE, content: PY_SRC, lang: 'py' }], bin)).get(
      PY_FILE,
    );
    expect(batch).toBeDefined();
    expect(view(batch?.symbols ?? [])).toEqual(view(single.symbols));
  });

  it('writes its scripts into private random directories', async (ctx) => {
    const bin = await resolvePythonBinary();
    if (!bin) return ctx.skip();
    await parsePy({ file: 'x.py', content: 'x = 1\n', lang: 'py' });
    const paths = (await __privateScriptPathsForTest()).filter(Boolean);
    expect(paths.length).toBeGreaterThan(0);
    for (const scriptPath of paths) {
      expect(path.basename(path.dirname(scriptPath))).toMatch(
        /^ws-(?:go|py)-parse-[A-Za-z0-9]{6}$/,
      );
    }
  });
});

describe('python without a runtime', () => {
  const SOURCE = [
    'from . import util',
    'import os.path as p',
    '',
    'LIMIT: int = 3',
    'a = b = 1',
    '',
    'class Store(Base, Generic[T], metaclass=Meta):',
    '    """',
    '    Keeps things.',
    '    """',
    '    size: int',
    '    __secret = 1',
    '    if LIMIT:',
    '        def get(self, key, /, default=None, *, strict: bool = False, **kw) -> dict[str, int]:',
    '            hidden = os.getenv(key); return util.load(util.load(key))',
    '    @functools.cached_property',
    '    def total(self): return len(self)',
    '    @x.setter',
    '    async def y(self, *values): ...',
    '',
    'def main(): pass',
    '',
  ].join('\n');

  it('indexes methods, docstrings and references', async () => {
    const parsed = await parsePythonTree('C:\\pkg\\store.py', SOURCE);
    expect(parsed?.symbols.map((s) => [s.kind, s.scope, s.signature, s.docComment])).toEqual([
      ['const', 'store', 'LIMIT: int = ...', ''],
      ['var', 'store', 'a = ...', ''],
      ['var', 'store', 'b = ...', ''],
      ['class', 'store.Store', 'class Store(Base, Generic): ...', 'Keeps things.'],
      ['var', 'store.Store', 'size: int', ''],
      ['method', 'store.Store.get', 'def get(self, key, default, *, strict, **kw) -> dict', ''],
      ['property', 'store.Store.total', 'def total(self)', ''],
      ['property', 'store.Store.y', 'async def y(self, *values)', ''],
      ['function', 'store.main', 'def main()', ''],
    ]);
    const refs = parsed?.refs?.map((ref) => `${ref.callType}:${ref.module ?? ''}:${ref.toName}`);
    expect(refs).toEqual(
      expect.arrayContaining([
        'import:.:util',
        'import:os.path:path',
        'inherit::Base',
        'inherit::Generic',
        'call::getenv',
      ]),
    );
    expect(refs?.filter((ref) => ref === 'call::load')).toHaveLength(1);
  });

  it('keeps the declarations around a syntax error', async () => {
    const parsed = await parsePythonTree(
      'm.py',
      'def ok(): pass\n\nx = = 1\n\ndef after(): pass\n',
    );
    expect(parsed?.symbols.map((s) => s.name)).toEqual(expect.arrayContaining(['ok', 'after']));
  });

  it("agrees with Python's own parser", async (ctx) => {
    if (!(await resolvePythonBinary())) return ctx.skip();
    const native = await parsePy({ file: 'store.py', content: SOURCE, lang: 'py' });
    const fallback = await parsePythonTree('store.py', SOURCE);
    expect(view(fallback?.symbols ?? [])).toEqual(view(native.symbols));
    const keys = (refs: typeof native.refs) =>
      refs?.map((ref) => `${ref.callType}:${ref.module ?? ''}:${ref.toName}:${ref.line}`).sort();
    expect(keys(fallback?.refs)).toEqual(keys(native.refs));
  });
});
