/**
 * createVectorMemoryTools tests — verify tool shape, permissions, and execution.
 */
import * as os from 'node:os';
import * as path from 'node:path';
import type { Sage, SageSurface } from '@wrongstack/sage';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createVectorMemoryTools, VectorMemoryStore } from '../src/index.js';
import { FakeEmbeddingProvider } from './fake-provider.js';

const testRunId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function makeStore(): VectorMemoryStore {
  const projectRoot = path.join(
    os.tmpdir(),
    `wrongstack-vm-tools-${testRunId}-${Math.random().toString(36).slice(2, 8)}`,
  );
  return new VectorMemoryStore({
    provider: new FakeEmbeddingProvider({ dimensions: 32 }),
    projectRoot,
  });
}

describe('createVectorMemoryTools', () => {
  let store: VectorMemoryStore;

  beforeEach(() => {
    store = makeStore();
  });

  afterEach(() => {
    store.close();
  });

  it('exposes four tools with the expected names and permissions', () => {
    const tools = createVectorMemoryTools(store);
    expect(tools.map((t) => t.name)).toEqual([
      'vector_memory_remember',
      'vector_memory_search',
      'vector_memory_stats',
      'vector_memory_forget',
    ]);
    const remember = tools.find((t) => t.name === 'vector_memory_remember')!;
    const search = tools.find((t) => t.name === 'vector_memory_search')!;
    const stats = tools.find((t) => t.name === 'vector_memory_stats')!;
    const forget = tools.find((t) => t.name === 'vector_memory_forget')!;
    expect(remember.permission).toBe('confirm');
    expect(remember.mutating).toBe(true);
    expect(search.permission).toBe('auto');
    expect(search.mutating).toBe(false);
    expect(stats.permission).toBe('auto');
    expect(forget.permission).toBe('confirm');
    expect(forget.mutating).toBe(true);
  });

  it('executes vector_memory_remember and returns an id + hasVector flag', async () => {
    const tools = createVectorMemoryTools(store);
    const remember = tools.find((t) => t.name === 'vector_memory_remember')!;
    const result = (await remember.execute!({ text: 'persist me', tags: ['t'] }, {} as never, {
      signal: new AbortController().signal,
    })) as { id: string; hasVector: boolean };
    expect(result.id).toBeTypeOf('string');
    expect(result.hasVector).toBe(true);
  });

  it('executes vector_memory_search and returns ranked hits', async () => {
    await store.remember({ text: 'apple banana' });
    await store.remember({ text: 'apple mango' });
    const tools = createVectorMemoryTools(store);
    const search = tools.find((t) => t.name === 'vector_memory_search')!;
    const result = (await search.execute!({ query: 'apple banana', limit: 5 }, {} as never, {
      signal: new AbortController().signal,
    })) as { hits: Array<{ id: string; score: number; text: string }> };
    expect(result.hits.length).toBe(2);
    expect(result.hits[0]!.text).toContain('apple');
  });

  it('executes vector_memory_stats and returns counts', async () => {
    await store.remember({ text: 'one' });
    const tools = createVectorMemoryTools(store);
    const stats = tools.find((t) => t.name === 'vector_memory_stats')!;
    const result = (await stats.execute!({}, {} as never, {
      signal: new AbortController().signal,
    })) as {
      entries: number;
      vectors: number;
    };
    expect(result.entries).toBe(1);
    expect(result.vectors).toBe(1);
  });

  it('executes vector_memory_forget and reports removal', async () => {
    const entry = await store.remember({ text: 'goodbye' });
    const tools = createVectorMemoryTools(store);
    const forget = tools.find((t) => t.name === 'vector_memory_forget')!;
    const result = (await forget.execute!({ id: entry.id }, {} as never, {
      signal: new AbortController().signal,
    })) as { removed: boolean };
    expect(result.removed).toBe(true);
  });

  it('fails vector_memory_forget for an unknown id instead of returning removed:false', async () => {
    const tools = createVectorMemoryTools(store);
    const forget = tools.find((t) => t.name === 'vector_memory_forget')!;
    await expect(
      forget.execute!({ id: 'no-such-id' }, {} as never, { signal: new AbortController().signal }),
    ).rejects.toThrow(/no entry with id "no-such-id"/);
  });

  it('fails vector_memory_search when the embedding provider fails instead of returning no hits', async () => {
    const broken = new VectorMemoryStore({
      provider: {
        id: 'broken',
        dimensions: 32,
        embed: async () => {
          throw new Error('model not installed');
        },
      } as never,
      projectRoot: path.join(os.tmpdir(), `wrongstack-vm-broken-${testRunId}`),
    });
    try {
      const search = createVectorMemoryTools(broken).find(
        (t) => t.name === 'vector_memory_search',
      )!;
      await expect(
        search.execute!({ query: 'anything' }, {} as never, {
          signal: new AbortController().signal,
        }),
      ).rejects.toThrow(/Embedding provider "broken" failed: model not installed/);
      // The library default stays fail-open for fusion callers.
      expect(await broken.search('anything')).toEqual([]);
    } finally {
      broken.close();
    }
  });
});

describe('vector_memory_search SAGE-mirror model-visibility guard', () => {
  let store: VectorMemoryStore;

  beforeEach(() => {
    store = makeStore();
  });

  afterEach(() => {
    store.close();
  });

  /** Minimal valid `Sage` fixture for the visibility guard. */
  function sageFixture(id: string, contextPolicy: 'eligible' | 'never'): Sage {
    const now = new Date().toISOString();
    return {
      id,
      revision: 1,
      scope: 'project',
      kind: 'fact',
      status: 'active',
      contextPolicy,
      text: `sage memory ${id}`,
      importance: 0.5,
      confidence: 0.5,
      freshness: 1,
      tags: [],
      anchors: [],
      sources: [],
      createdAt: now,
      updatedAt: now,
    };
  }

  async function seedMirror(text: string, sageId: string): Promise<void> {
    await store.remember({
      text,
      metadata: { source: 'sage', sageId, sageKind: 'fact', sageScope: 'project' },
    });
  }

  const runSearch = async (
    sage: Pick<SageSurface, 'getSage'> | undefined,
    query = 'secret',
  ): Promise<Array<{ text: string }>> => {
    const search = createVectorMemoryTools(store, { sage }).find(
      (t) => t.name === 'vector_memory_search',
    )!;
    const result = (await search.execute!({ query }, {} as never, {
      signal: new AbortController().signal,
    })) as { hits: Array<{ text: string }> };
    return result.hits;
  };

  it('withholds a mirror row whose SAGE source fails the model-visibility guard', async () => {
    await seedMirror('operator-only secret note', 'sage-banned');
    const hits = await runSearch({
      getSage: async (id) => (id === 'sage-banned' ? sageFixture(id, 'never') : null),
    });
    expect(hits).toEqual([]);
  });

  it('keeps a mirror row whose SAGE source passes the guard and independent entries always', async () => {
    await seedMirror('shared project note', 'sage-ok');
    await store.remember({ text: 'independent vector note' });
    const hits = await runSearch(
      {
        getSage: async (id) => (id === 'sage-ok' ? sageFixture(id, 'eligible') : null),
      },
      'note',
    );
    expect(hits.map((h) => h.text)).toContain('sage memory sage-ok');
    expect(hits.map((h) => h.text)).not.toContain('shared project note');
    expect(hits.map((h) => h.text)).toContain('independent vector note');
  });

  it('fails closed: mirror rows are withheld when no SAGE surface is wired', async () => {
    await seedMirror('mirror without a surface', 'sage-any');
    await store.remember({ text: 'independent vector note' });
    const hits = await runSearch(undefined, 'note');
    expect(hits.map((h) => h.text)).toEqual(['independent vector note']);
  });

  it('withholds a mirror row whose SAGE id no longer resolves', async () => {
    await seedMirror('deleted sage memory', 'sage-gone');
    const hits = await runSearch({ getSage: async () => null });
    expect(hits).toEqual([]);
  });
});
