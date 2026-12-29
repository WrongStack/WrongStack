import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const verifyWithHostNpm = vi.hoisted(() =>
  vi.fn(async (snapshot: object) => ({ ...snapshot, diagnostics: ['checked with npm'] })),
);
vi.mock('../src/service/native-host.js', () => ({ verifyWithHostNpm }));

import { TechStackEngine } from '../src/service.js';
import { TechStackStore } from '../src/store/sqlite.js';

let root: string;
let store: TechStackStore;
beforeEach(async () => {
  verifyWithHostNpm.mockClear();
  root = await mkdtemp(join(tmpdir(), 'techstack-npm-check-'));
  // No dependencies: the analysis asks no registry.
  await writeFile(join(root, 'package.json'), '{"name":"x","engines":{"node":">=20.9"}}');
  store = new TechStackStore({ projectSlug: 'p', dbPath: ':memory:' });
});
afterEach(async () => {
  store.close();
  await rm(root, { recursive: true, force: true });
});
const analyze = (options: object) =>
  new TechStackEngine(store).analyze('p', { targetRoot: root, ...options });

it('stores what the npm check found, made for the Node the project declares', async () => {
  const { signal } = new AbortController();
  const { snapshot } = await analyze({ depth: 'enrich', verifyWithNpm: true, signal });
  expect(verifyWithHostNpm).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ targetRoot: root }),
    { node: '20.9' },
    signal,
  );
  expect(store.getSnapshotById(snapshot.id)?.diagnostics).toEqual(['checked with npm']);
});

it('runs no npm check offline or when the host did not ask for it', async () => {
  await analyze({ depth: 'inventory', verifyWithNpm: true });
  await analyze({ depth: 'enrich' });
  expect(verifyWithHostNpm).not.toHaveBeenCalled();
});
