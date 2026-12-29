import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { parseBatchFiles, readBatchFiles } from '../src/indexer-batch-read.js';
import { detectLang } from '../src/languages.js';
import type { FileMeta } from '../src/schema.js';

it('releases source on a hash skip and after parsing a forced refresh', async () => {
  const file = fileURLToPath(new URL('../src/content-hash.ts', import.meta.url));
  const lang = detectLang(file);
  if (!lang) throw new Error('Expected TypeScript');
  const existingMeta = new Map<string, FileMeta>();
  const read = async (force: boolean) => {
    const [result] = await readBatchFiles([file], {
      signal: undefined,
      force,
      existingMeta,
      dirtyHashes: undefined,
    });
    if (result?.status !== 'fulfilled') throw new Error('Expected successful read');
    return result;
  };
  const first = await read(false);
  const { contentHash } = first.value;
  expect(first.value.content?.length).toBeGreaterThan(0);
  existingMeta.set(file, { file, lang, contentHash, mtimeMs: 0, symbolCount: 1, lastIndexed: 1 });
  const skipped = await read(false);
  expect(skipped.value.skippedMeta?.contentHash).toBe(contentHash);
  expect.soft(skipped.value.content?.length).toBeUndefined();
  const forced = await read(true);
  expect(forced.value.content).toBe(first.value.content);
  await parseBatchFiles([forced], [file], {
    parserPoolCandidateCount: 1,
    clearedAll: false,
    frugalRebuild: false,
    rebuildPool: {},
  });
  expect(forced.value.parsed).toBeTruthy();
  expect(forced.value.contentHash).toBe(contentHash);
  expect(forced.value.content?.length).toBeUndefined();
});
