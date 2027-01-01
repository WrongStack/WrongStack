import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseParserBatchOutput, parseParserOutput } from '../src/parser-output.js';
import { IndexStore } from '../src/writer.js';

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

describe('Wave 14 Codebase regressions (F1230-F1232)', () => {
  it('F1230: deleteSymbolsForFile removes outgoing refs for deleted symbols', async () => {
    const dir = await makeTempDir('w14-f1230-');
    const store = new IndexStore(path.join(dir, 'idx.sqlite'));
    try {
      const [_callee, caller] = store.insertSymbols([
        {
          name: 'callee',
          kind: 'function',
          lang: 'ts',
          file: 'b.ts',
          line: 1,
          col: 0,
          signature: 'function callee()',
          docComment: '',
          scope: '',
          text: '',
        },
        {
          name: 'caller',
          kind: 'function',
          lang: 'ts',
          file: 'a.ts',
          line: 1,
          col: 0,
          signature: 'function caller()',
          docComment: '',
          scope: '',
          text: '',
        },
      ]);
      store.insertRefs(caller!.id!, [
        { fromId: caller!.id!, toName: 'callee', callType: 'call', line: 2, lang: 'ts' },
      ]);
      store.resolveRefs();
      expect(store.getAllResolvedRefs()).toHaveLength(1);

      store.deleteSymbolsForFile('a.ts');
      expect(store.getAllResolvedRefs()).toHaveLength(0);
    } finally {
      store.close();
    }
  });

  it('F1231: parseParserOutput and parseParserBatchOutput never throw on null JSON or null array entries', () => {
    expect(parseParserOutput('null', 'py')).toEqual({ symbols: [], refs: [] });
    expect(parseParserOutput('{"symbols":[null],"refs":[null]}', 'py')).toEqual({
      symbols: [],
      refs: [],
    });
    const batch = parseParserBatchOutput(
      '{"results":[null,{"file":"a.py","symbols":[null,{"name":"f","kind":"function","line":1,"col":0}],"refs":[null]}]}',
      'py',
    );
    expect(batch).toHaveLength(1);
    expect(batch[0]?.symbols).toHaveLength(1);
    expect(batch[0]?.refs).toHaveLength(0);
  });

  it('F1232: searchRanked fallback returns matching candidates when bm25 yields zero tokens', async () => {
    const dir = await makeTempDir('w14-f1232-');
    const store = new IndexStore(path.join(dir, 'idx.sqlite'));
    try {
      store.insertSymbols([
        {
          name: 'alpha',
          kind: 'function',
          lang: 'ts',
          file: 'a.ts',
          line: 1,
          col: 0,
          signature: 'function alpha() { return secret(); }',
          docComment: '',
          scope: '',
          text: '',
        },
      ]);
      const punct = store.searchRanked('()', undefined, 10);
      expect(punct.total).toBe(1);
      expect(punct.results).toHaveLength(1);
      expect(punct.results[0]?.name).toBe('alpha');
    } finally {
      store.close();
    }
  });
});
