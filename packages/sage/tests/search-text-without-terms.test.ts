import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SqliteSageStore } from '../src/sqlite-store.js';

let root: string;
let store: SqliteSageStore;

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sage-terms-'));
  store = new SqliteSageStore({ projectRoot: root });
  for (const text of [
    'Use C++ compiler flags from the shared toolchain file',
    'Güncel sürüm notları CHANGELOG dosyasında tutulur',
    'The deploy hook reads its token from the vault',
    'Ratios are written as 100% in the billing report',
  ]) {
    await store.rememberSage({ text, kind: 'fact', scope: 'project' });
  }
});

afterEach(async () => {
  await store.close();
  fs.rmSync(root, { recursive: true, force: true });
});

const texts = async (text: string, options = {}) => {
  const result = await store.unifiedSearchService({ text }, options);
  expect(result.totalCandidates).toBe(result.hits.length);
  return result.hits.map((hit) => hit.text);
};

// A text without a word of two characters gave no full-text term, and the
// search then ran with no text filter at all: every memory was a "match".
describe('unified search for text that has no full-text term', () => {
  it('finds the memories that contain the text', async () => {
    expect(await texts('C++')).toEqual(['Use C++ compiler flags from the shared toolchain file']);
    expect(await texts('%')).toEqual(['Ratios are written as 100% in the billing report']);
  });

  it('finds nothing when no memory contains it', async () => {
    expect(await texts('*')).toEqual([]);
    expect(await texts('_')).toEqual([]);
  });

  it('pages through the matches of such a text only', async () => {
    const first = await store.unifiedSearchService({ text: 'c' }, { limit: 1 });
    expect(first.totalCandidates).toBe(2);
    const next = await store.unifiedSearchService(
      { text: 'c', cursor: first.nextCursor! },
      { limit: 10 },
    );
    expect(next.hits).toHaveLength(1);
  });

  it('still lists everything for a blank text', async () => {
    expect(await texts('  ')).toHaveLength(4);
  });
});

describe('unified search terms', () => {
  it('ignores a term of underscores only', async () => {
    expect(await texts('__ hook')).toEqual(['The deploy hook reads its token from the vault']);
  });

  it('matches a letter typed as base letter plus combining mark', async () => {
    expect(await texts('gu\u0308ncel')).toEqual([
      'Güncel sürüm notları CHANGELOG dosyasında tutulur',
    ]);
  });
});
