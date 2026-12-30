import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { VectorMemoryStore } from '../src/store.js';
import { createVectorMemoryTools } from '../src/tools.js';

describe('vector-memory closed store and pre-aborted tool regressions', () => {
  it('throws VectorMemoryStore is closed on activeProviderId after close()', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vm-closed-'));
    const store = new VectorMemoryStore({
      projectRoot: tmpDir,
      provider: { id: 'stub', dimensions: 3, embed: async () => new Float32Array(3) } as never,
    });
    try {
      expect(store.activeProviderId).toBe('stub');
      store.close();
      expect(() => store.activeProviderId).toThrow(/VectorMemoryStore is closed/);
    } finally {
      store.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects vector_memory_remember and vector_memory_forget on pre-aborted signal without mutating store', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vm-abort-'));
    const store = new VectorMemoryStore({
      projectRoot: tmpDir,
      provider: {
        id: 'stub',
        dimensions: 3,
        embed: async () => new Float32Array([1, 0, 0]),
      } as never,
    });
    try {
      const tools = createVectorMemoryTools(store);
      const remember = tools.find((t) => t.name === 'vector_memory_remember')!;
      const forget = tools.find((t) => t.name === 'vector_memory_forget')!;
      const ac = new AbortController();
      ac.abort(new Error('cancelled'));

      await expect(
        remember.execute({ text: 'nope' }, {} as never, { signal: ac.signal }),
      ).rejects.toThrow('cancelled');
      expect(store.stats().entries).toBe(0);

      const entry = await store.remember({ text: 'keep' });
      await expect(
        forget.execute({ id: entry.id }, {} as never, { signal: ac.signal }),
      ).rejects.toThrow('cancelled');
      expect(store.get(entry.id)).toBeDefined();
    } finally {
      store.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
