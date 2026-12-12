import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { IndexStore } from '../src/writer.js';

describe('IndexStore.replaceEmptyFile file_rank cleanup (F3152)', () => {
  it('deletes stale file_rank rows when a previously ranked file becomes empty', () => {
    const dir = mkdtempSync(join(tmpdir(), 'codebase-empty-rank-'));
    const dbPath = join(dir, 'index.sqlite');
    const store = new IndexStore(dbPath);
    try {
      const now = Date.now();
      store.commitBatch([
        {
          file: 'src/a.ts',
          lang: 'ts',
          mtimeMs: now,
          contentHash: 'h1',
          symbolCount: 1,
          symbols: [
            {
              name: 'alpha',
              qualifiedName: 'alpha',
              scope: '',
              kind: 'function',
              file: 'src/a.ts',
              lang: 'ts',
              line: 1,
              col: 0,
              endLine: 3,
              isExported: 1,
              signature: 'function alpha()',
              docComment: '',
            },
          ],
          refs: [],
        },
        {
          file: 'src/b.ts',
          lang: 'ts',
          mtimeMs: now,
          contentHash: 'h2',
          symbolCount: 1,
          symbols: [
            {
              name: 'beta',
              qualifiedName: 'beta',
              scope: '',
              kind: 'function',
              file: 'src/b.ts',
              lang: 'ts',
              line: 1,
              col: 0,
              endLine: 3,
              isExported: 1,
              signature: 'function beta()',
              docComment: '',
            },
          ],
          refs: [],
        },
      ]);
      store.replaceRanks(
        [],
        [
          { file: 'src/a.ts', rank: 0.6, inDeg: 1, outDeg: 0 },
          { file: 'src/b.ts', rank: 0.4, inDeg: 0, outDeg: 1 },
        ],
      );

      store.replaceEmptyFile({
        file: 'src/b.ts',
        lang: 'ts',
        mtimeMs: now + 1,
        symbolCount: 0,
        lastIndexed: now + 1,
        contentHash: '',
      });

      expect(store.getTopFileRanks(10).map((r) => r.file)).toEqual(['src/a.ts']);
      expect(store.getRankedFiles(10).map((r) => r.file)).toEqual(['src/a.ts']);
      expect(store.getRankCounts().files).toBe(1);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
