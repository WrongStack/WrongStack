import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MAX_INDEX_FILE_BYTES } from '../src/index-source-files.js';
import { runIndexerWithStore } from '../src/indexer.js';
import { IndexStore } from '../src/writer.js';

let projectRoot: string;
let store: IndexStore;
let source: string;

beforeEach(async () => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'index-publication-'));
  source = path.join(projectRoot, 'source.ts');
  fs.writeFileSync(source, 'export function original() {}');
  fs.writeFileSync(path.join(projectRoot, 'settings.json'), '{"enabled":true}');
  store = new IndexStore(projectRoot, { indexDir: path.join(projectRoot, '.db') });
  await runIndexerWithStore(store, { projectRoot });
});

afterEach(() => {
  vi.restoreAllMocks();
  store.close();
  fs.rmSync(projectRoot, { recursive: true, force: true });
});

it('rolls back cancellation during finalization, including scan history', async () => {
  const before = store.getStats().freshness;
  const controller = new AbortController();
  const setLastIndexed = store.setLastIndexed.bind(store);
  vi.spyOn(store, 'setLastIndexed').mockImplementationOnce((time) => {
    setLastIndexed(time);
    controller.abort();
  });
  fs.writeFileSync(source, 'export const unpublished = 1;');
  await expect(
    runIndexerWithStore(store, { projectRoot, force: true, signal: controller.signal }),
  ).rejects.toThrow();
  expect(controller.signal.aborted).toBe(true);
  expect(store.getStats().freshness).toEqual(before);
  expect(store.search('original')).toHaveLength(1);
  expect(store.search('unpublished')).toHaveLength(0);
});

it('requires full coverage before replacing an older graph', async () => {
  store.setMetadata('relation_graph_version', '1');
  await expect(runIndexerWithStore(store, { projectRoot, langs: ['json'] })).rejects.toThrow(
    /full/i,
  );
  expect(store.getMetadata('relation_graph_version')).toBe('1');
  expect(store.search('original')).toHaveLength(1);
});

it('keeps published rows and withholds completion on failed replacement', async () => {
  fs.truncateSync(source, MAX_INDEX_FILE_BYTES + 1);
  const onProgress = vi.fn();
  await expect(
    runIndexerWithStore(store, { projectRoot, force: true, onProgress }),
  ).rejects.toThrow(/too large/);
  expect(store.search('original')).toHaveLength(1);
  expect(onProgress.mock.calls.some(([current, total]) => current === total)).toBe(false);
});

it('publishes a migration with a failed new file without claiming fresh verification', async () => {
  store.setMetadata('relation_graph_version', '1');
  store.setMetadata('last_successful_full_scan', '123');
  const added = path.join(projectRoot, 'new.ts');
  fs.writeFileSync(added, '');
  fs.truncateSync(added, MAX_INDEX_FILE_BYTES + 1);
  fs.writeFileSync(source, 'export function updated() {}');
  const result = await runIndexerWithStore(store, { projectRoot });
  expect(result.fileOutcomes?.failed).toBe(1);
  expect(store.getMetadata('relation_graph_version')).toBe('2');
  expect(store.search('updated')).toHaveLength(1);
  expect(store.getStats().freshness).toMatchObject({
    lastSuccessfulFullScanAt: 123,
    lastFullScanFailedFiles: 1,
  });
});

it('reports completion after publication without reloading cleared metadata', async () => {
  const load = vi.spyOn(store, 'getAllFileMetas');
  fs.writeFileSync(source, 'export function replacement() {}');
  const seen: number[] = [];
  await runIndexerWithStore(store, {
    projectRoot,
    force: true,
    onProgress(current, total) {
      if (current === total) seen.push(store.search('replacement').length);
    },
  });
  expect(seen).toEqual([1]);
  expect(load).not.toHaveBeenCalled();
});

it('rejects an incomplete discovery before clearing the store', async () => {
  const clear = vi.spyOn(store, 'clearAll');
  await expect(
    runIndexerWithStore(store, { projectRoot: path.join(projectRoot, 'absent'), force: true }),
  ).rejects.toThrow(/incomplete discovery/i);
  expect(clear).not.toHaveBeenCalled();
  expect(store.search('original')).toHaveLength(1);
});

it('separates healthy verification, targeted edits and degraded scans', async () => {
  const healthy = store.getStats().freshness?.lastSuccessfulFullScanAt;
  expect(healthy).toBeGreaterThan(0);
  fs.writeFileSync(source, 'export const afterEdit = 1;');
  await runIndexerWithStore(store, { projectRoot, files: [source] });
  expect(store.getStats().freshness).toMatchObject({
    lastFullScanAt: healthy,
    lastIncrementalUpdateAt: expect.any(Number),
  });
  fs.truncateSync(source, MAX_INDEX_FILE_BYTES + 1);
  await runIndexerWithStore(store, { projectRoot });
  expect(store.getStats().freshness).toMatchObject({
    lastSuccessfulFullScanAt: healthy,
    lastFullScanFailedFiles: 1,
    lastFullScanErrors: 1,
    lastFullScanComplete: true,
  });
  expect(store.search('afterEdit')).toHaveLength(1);
});

it('fills a short lexical page with a related spelling without duplicates or filter leakage', async () => {
  vi.stubEnv('WRONGSTACK_INDEX_VECTORS', '1');
  try {
    store.close();
    store = new IndexStore(projectRoot, { indexDir: path.join(projectRoot, '.db') });
    fs.writeFileSync(source, 'export function reconcilePublicationStatus() {}');
    fs.writeFileSync(
      path.join(projectRoot, 'other.ts'),
      'export function reconcilePublicationsStatus() {}',
    );
    await runIndexerWithStore(store, { projectRoot, force: true });
    const query = 'reconcilePublicationStatus';
    const page = store.searchRanked(query, { lang: 'ts' }, 2);
    expect(page.results.map((r) => r.name)).toEqual([query, 'reconcilePublicationsStatus']);
    expect(page.total).toBe(2);
    expect(store.searchRanked(query, { file: 'source.ts' }, 2).results.map((r) => r.name)).toEqual([
      query,
    ]);
    expect(store.searchRanked(query, {}, 1).results.map((r) => r.name)).toEqual([query]);
  } finally {
    vi.unstubAllEnvs();
  }
});
