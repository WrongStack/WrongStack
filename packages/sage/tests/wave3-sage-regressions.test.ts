import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SqliteSageStore } from '../src/sqlite-store.js';
import { executeUnifiedSearch } from '../src/sqlite-store-search.js';

describe('sage Wave 3 regressions (F945, F946)', () => {
  it('sanitizes NaN and fractional limits in executeUnifiedSearch without crashing SQLite', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'sage-w3-'));
    const store = new SqliteSageStore({
      projectRoot: base,
      dbPath: path.join(base, 'sage.sqlite'),
    });
    try {
      await store.rememberSage({ text: 'alpha item memory', kind: 'fact' });
      await store.rememberSage({ text: 'beta item memory', kind: 'fact' });
      const host = (
        store as unknown as { adminHost: () => Parameters<typeof executeUnifiedSearch>[0] }
      ).adminHost();
      expect(executeUnifiedSearch(host, { text: '' }, { limit: Number.NaN }).hits).toHaveLength(2);
      expect(executeUnifiedSearch(host, { text: '' }, { limit: 1.9 }).hits).toHaveLength(1);
    } finally {
      store.close();
      await fs.rm(base, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('returns an empty list for limit: 0 and negative limits in listMemories', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'sage-w3-list-'));
    const store = new SqliteSageStore({
      projectRoot: base,
      dbPath: path.join(base, 'sage.sqlite'),
    });
    try {
      await store.rememberSage({ text: 'first memory item', kind: 'fact' });
      await store.rememberSage({ text: 'second memory item', kind: 'fact' });
      expect(await store.listMemories({ limit: 0 })).toEqual([]);
      expect(await store.listMemories({ limit: -3 })).toEqual([]);
      expect(await store.listMemories({ limit: 1 })).toHaveLength(1);
    } finally {
      store.close();
      await fs.rm(base, { recursive: true, force: true }).catch(() => {});
    }
  });
});
