/**
 * Full-text search only finds the beginning of a word, and a Chinese or
 * Japanese sentence is one word to it. Text a person can see in a memory has
 * to be found by typing it.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RememberSageInput } from '../src/index.js';
import { SqliteSageStore } from '../src/sqlite-store.js';

let root: string;
let store: SqliteSageStore;

beforeEach(async () => {
  root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'wrongstack-inside-words-'));
  store = new SqliteSageStore({ projectRoot: root });
  await store.initialize();
});

afterEach(async () => {
  store.close();
  await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

async function remember(text: string, extra: Partial<RememberSageInput> = {}): Promise<string> {
  return (await store.rememberSage({ text, kind: 'fact', scope: 'project', ...extra })).id;
}

const ids = (memories: ReadonlyArray<{ id: string }>) => memories.map((memory) => memory.id);

describe('search inside words', () => {
  it.each([
    ['连接池', '数据库连接池的最大连接数是二十，超过后请求会排队等待。'],
    ['连接池 排队', '数据库连接池的最大连接数是二十，超过后请求会排队等待。'],
    ['起動', 'この設定ファイルは起動時に一度だけ読み込まれます。'],
    ['pool', 'The threadpool size follows the core count.'],
    ['lantı', 'Veritabanı bağlantıları yeniden kullanılır.'],
  ])('finds %s in both searches', async (query, text) => {
    const wanted = await remember(text);
    await remember('An unrelated note about release tags.');

    expect(ids(await store.searchSage(query))).toEqual([wanted]);
    const unified = await store.unifiedSearchService({ text: query });
    expect(ids(unified.hits)).toEqual([wanted]);
    expect(unified.totalCandidates).toBe(1);
  });

  it('finds every Chinese match, not only those at the start of a sentence', async () => {
    const start = await remember('连接池需要预热。');
    const inside = await remember('数据库连接池的最大连接数是二十。');
    const tagged = await remember('Warm the pool before the first request.', { tags: ['连接池'] });

    const expected = [start, inside, tagged].sort();
    expect(ids(await store.searchSage('连接池')).sort()).toEqual(expected);
    const unified = await store.unifiedSearchService({ text: '连接池' });
    expect(ids(unified.hits).sort()).toEqual(expected);
  });

  it('keeps whole-word results alone when there are any', async () => {
    const word = await remember('Warm the pool before the first request.');
    await remember('The threadpool size follows the core count.');

    expect(ids(await store.searchSage('pool'))).toEqual([word]);
    const unified = await store.unifiedSearchService({ text: 'pool' });
    expect(ids(unified.hits)).toEqual([word]);
    expect(unified.matchChannel).toBe('fts');
  });

  it('walks pages of matches inside words without a gap or a repeat', async () => {
    const wanted: string[] = [];
    for (let index = 0; index < 5; index++) {
      wanted.push(await remember(`Module ${index} owns a separate threadpool.`));
    }
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await store.unifiedSearchService({ text: 'pool', cursor }, { limit: 2 });
      seen.push(...ids(page.hits));
      cursor = page.nextCursor ?? undefined;
      // A whole-word match that appears later must not break the walk.
      if (seen.length === 2) await remember('Warm the pool first.', { importance: 1 });
    } while (cursor && seen.length < 20);
    expect([...seen].sort()).toEqual([...wanted].sort());
  });

  it('does not widen automatic recall', async () => {
    await remember('数据库连接池的最大连接数是二十。');
    await remember('The threadpool size follows the core count.');

    for (const query of ['连接池', 'pool']) {
      expect(await store.searchSage(query, { requireAllTerms: true })).toEqual([]);
      expect(await store.searchSage(query, { includeAudienceScoped: false })).toEqual([]);
    }
  });
});
