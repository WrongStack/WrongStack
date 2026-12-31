import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BoundedSet,
  collectSourceFiles,
  collectSourceFilesAsync,
  matchesExtension,
} from '../src/runtime/index.js';

let root = '';
const expected = () => ['alpha.ts', 'Beta.ts', 'zeta.ts'].map((name) => join(root, name));

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'sdk-source-order-'));
  mkdirSync(join(root, 'nested'));
  for (const name of ['zeta.ts', 'Beta.ts', 'alpha.ts']) writeFileSync(join(root, name), '');
  writeFileSync(join(root, 'nested', 'leaf.ts'), '');
});
afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('source collection locale order', () => {
  it('async collection uses locale ordering and respects depth zero', async () => {
    expect(await collectSourceFilesAsync(root, { extensions: ['.ts'], maxDepth: 0 })).toEqual(
      expected(),
    );
  });

  it('sync collection honors the documented locale-aware ordering', () => {
    expect(
      collectSourceFiles(root, { extensions: ['.ts'], maxDepth: 0 }),
      'FAIL: synchronous source collection must use locale-aware ordering',
    ).toEqual(expected());
  });

  it('sync and async collectors keep the same ordering when recursing', async () => {
    const options = { extensions: ['ts'], maxDepth: 1 };
    const asynchronous = await collectSourceFilesAsync(root, options);
    expect(asynchronous).toContain(join(root, 'nested', 'leaf.ts'));
    expect(collectSourceFiles(root, options), 'FAIL: sync/async source order diverged').toEqual(
      asynchronous,
    );
  });

  it('normalizes relative single-file roots to absolute paths and tolerates missing roots (F83)', async () => {
    const targetFile = join(root, 'alpha.ts');
    const relFile = relative(process.cwd(), targetFile);
    const syncFiles = collectSourceFiles(relFile, { extensions: ['.ts'] });
    const asyncFiles = await collectSourceFilesAsync(relFile, { extensions: ['.ts'] });
    expect(syncFiles).toEqual([resolve(relFile)]);
    expect(isAbsolute(syncFiles[0]!)).toBe(true);
    expect(asyncFiles).toEqual([resolve(relFile)]);

    const missing = join(root, 'does-not-exist.ts');
    expect(collectSourceFiles(missing, { extensions: ['.ts'] })).toEqual([]);
    expect(await collectSourceFilesAsync(missing, { extensions: ['.ts'] })).toEqual([]);
  });

  it('promotes accessed BoundedSet entries in LRU order on has() (F83)', () => {
    const set = new BoundedSet<string>({ max: 2 });
    set.add('hot');
    set.add('cold');
    expect(set.has('hot')).toBe(true);
    set.add('newest');
    expect(set.has('hot')).toBe(true);
    expect(set.has('cold')).toBe(false);
    expect(set.has('newest')).toBe(true);
  });

  it('matches compound extensions like .d.ts and .test.ts and normalizes non-finite maxDepth (F129)', async () => {
    expect(matchesExtension('src/types.d.ts', ['.d.ts'])).toBe(true);
    expect(matchesExtension('src/foo.test.ts', ['test.ts'])).toBe(true);
    expect(matchesExtension('src/foo.ts', ['.d.ts'])).toBe(false);
    expect(matchesExtension('.d.ts', ['.d.ts'])).toBe(false);
    expect(collectSourceFiles(root, { extensions: ['.ts'], maxDepth: -1 })).toEqual(expected());
    expect(await collectSourceFilesAsync(root, { extensions: ['.ts'], maxDepth: -1 })).toEqual(
      expected(),
    );
  });
});

describe('source collection follows links like the sync walker', () => {
  const dirLinkType = process.platform === 'win32' ? 'junction' : 'dir';
  let linkedRoot = '';
  let outside = '';
  let fileLinkCreated = false;

  beforeAll(() => {
    linkedRoot = mkdtempSync(join(tmpdir(), 'sdk-source-links-'));
    // The link target lives outside the scanned tree so these sources are
    // reachable only through the link itself.
    outside = mkdtempSync(join(tmpdir(), 'sdk-source-links-target-'));
    mkdirSync(join(linkedRoot, 'plain'));
    writeFileSync(join(linkedRoot, 'top.ts'), '');
    writeFileSync(join(linkedRoot, 'plain', 'nested.ts'), '');
    writeFileSync(join(outside, 'linked.ts'), '');
    symlinkSync(outside, join(linkedRoot, 'link'), dirLinkType);
    try {
      symlinkSync(join(outside, 'linked.ts'), join(linkedRoot, 'linked-file.ts'), 'file');
      fileLinkCreated = true;
    } catch {
      // A file link needs symlink privilege on Windows; the directory link
      // covers the contract there.
    }
    // A link back to the scanned root itself must terminate and must not
    // duplicate the root's own files.
    symlinkSync(linkedRoot, join(linkedRoot, 'loop'), dirLinkType);
  });
  afterAll(() => {
    for (const dir of [linkedRoot, outside]) if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('scans sources behind linked directories and linked files in both walkers', async () => {
    const options = { extensions: ['.ts'] };
    const sync = collectSourceFiles(linkedRoot, options);
    const asynchronous = await collectSourceFilesAsync(linkedRoot, options);
    expect(sync, 'FAIL: sync walker must follow the directory link').toContain(
      join(linkedRoot, 'link', 'linked.ts'),
    );
    expect(asynchronous).toEqual(sync);
    expect(asynchronous).toContain(join(linkedRoot, 'top.ts'));
    if (fileLinkCreated) {
      expect(asynchronous).toContain(join(linkedRoot, 'linked-file.ts'));
    }
  });

  it('terminates and does not duplicate entries through a link back to the root', async () => {
    const options = { extensions: ['.ts'] };
    const asynchronous = await collectSourceFilesAsync(linkedRoot, options);
    expect(asynchronous).toEqual(collectSourceFiles(linkedRoot, options));
    // The root is visited once: its own files appear exactly one time each.
    expect(asynchronous.filter((file) => file === join(linkedRoot, 'top.ts'))).toHaveLength(1);
    expect(
      asynchronous.filter((file) => file === join(linkedRoot, 'plain', 'nested.ts')),
    ).toHaveLength(1);
  });
});
