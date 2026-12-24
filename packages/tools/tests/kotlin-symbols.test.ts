import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { replaceSymbolInFile } from '../src/codebase-index/ast-symbol-mutator.js';
import { readSymbolInFile } from '../src/codebase-index/ast-symbol-reader.js';

const KOTLIN = `package a

class Foo(private val limit: Int = 1) {
    val size = 1
    companion object {
        fun create(): Foo { return Foo() }
    }
    private fun loop(gen: Int) {
        println(gen)
    }
}

object Registry {
    fun register() {}
}

interface Shape { fun area(): Int }

fun String.shout(): String = uppercase()
`;

describe('Kotlin symbols', () => {
  let root: string;
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-kotlin-'));
    await fs.writeFile(path.join(root, 'Foo.kt'), KOTLIN);
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it.each([
    ['Foo', 3, 11],
    ['Foo.size', 4, 4],
    ['Foo.create', 6, 6],
    ['loop', 8, 10],
    ['Foo.loop', 8, 10],
    ['Registry', 13, 15],
    ['Registry.register', 14, 14],
    ['Shape.area', 17, 17],
    ['shout', 19, 19],
  ])('reads %s', async (symbol, startLine, endLine) => {
    const found = await readSymbolInFile({ file: 'Foo.kt', symbol }, root);
    expect([found.startLine, found.endLine]).toEqual([startLine, endLine]);
  });

  it('replaces the body of a member function', async () => {
    await replaceSymbolInFile(
      { file: 'Foo.kt', symbol: 'Foo.loop', newBody: 'println(gen + 1)' },
      root,
    );
    expect(await fs.readFile(path.join(root, 'Foo.kt'), 'utf8')).toBe(
      KOTLIN.replace('println(gen)', 'println(gen + 1)'),
    );
  });

  it('refuses bare statements for an expression body and accepts an expression', async () => {
    const replace = (newBody: string) =>
      replaceSymbolInFile({ file: 'Foo.kt', symbol: 'shout', newBody }, root);
    await expect(replace('return trim()')).rejects.toThrow(/expression body/);
    expect(await fs.readFile(path.join(root, 'Foo.kt'), 'utf8')).toBe(KOTLIN);
    await replace('= trim()');
    expect(await fs.readFile(path.join(root, 'Foo.kt'), 'utf8')).toBe(
      KOTLIN.replace('= uppercase()', '= trim()'),
    );
  });

  it('says that a language has no parser instead of doubting the name', async () => {
    await fs.writeFile(path.join(root, 'a.lua'), 'function top()\n  return 1\nend\n');
    await expect(readSymbolInFile({ file: 'a.lua', symbol: 'top' }, root)).rejects.toThrow(
      /no parser for lua files/,
    );
    await expect(
      replaceSymbolInFile({ file: 'a.lua', symbol: 'top', newBody: 'return 2' }, root),
    ).rejects.toThrow(/no parser for lua files/);
  });
});
