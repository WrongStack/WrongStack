import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { VectorMemoryStore } from '../src/store.js';
import { createVectorMemoryTools } from '../src/tools.js';

describe('vector_memory_search pagination past withheld SAGE mirrors (F3148)', () => {
  it('pages past withheld SAGE mirrors to fill requested limit with visible entries', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vec-search-page-'));
    const dbPath = join(dir, 'vec.sqlite');
    const provider = {
      id: 'stub-2d',
      dimensions: 2,
      async embed(texts: string[]) {
        return texts.map((t) => {
          if (t.includes('hidden') || t === 'target') return new Float32Array([1, 0]);
          if (t.includes('visible-1')) return new Float32Array([0.9, 0.4359]);
          return new Float32Array([0.8, 0.6]);
        });
      },
    };

    const store = new VectorMemoryStore({ projectRoot: dir, dbPath, provider });
    try {
      await store.remember({
        text: 'hidden mirror 1',
        metadata: { source: 'sage', sageId: 'hidden-1' },
      });
      await store.remember({
        text: 'hidden mirror 2',
        metadata: { source: 'sage', sageId: 'hidden-2' },
      });
      await store.remember({
        text: 'hidden mirror 3',
        metadata: { source: 'sage', sageId: 'hidden-3' },
      });
      await store.remember({ text: 'visible-1 independent note' });
      await store.remember({ text: 'visible-2 independent note' });

      const tools = createVectorMemoryTools(store);
      const searchTool = tools.find((t) => t.name === 'vector_memory_search');
      expect(searchTool).toBeDefined();

      const res2 = (await searchTool?.execute(
        { query: 'target', limit: 2 },
        {} as never,
        { signal: new AbortController().signal, toolUseId: 't1' } as never,
      )) as { hits: Array<{ text: string }> };
      expect(res2.hits.map((h) => h.text)).toEqual([
        'visible-1 independent note',
        'visible-2 independent note',
      ]);

      const res1 = (await searchTool?.execute(
        { query: 'target', limit: 1 },
        {} as never,
        { signal: new AbortController().signal, toolUseId: 't2' } as never,
      )) as { hits: Array<{ text: string }> };
      expect(res1.hits.map((h) => h.text)).toEqual(['visible-1 independent note']);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
