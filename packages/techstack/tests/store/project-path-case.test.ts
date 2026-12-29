import { expect, it } from 'vitest';
import { TechStackStore } from '../../src/store/sqlite.js';
import type { Snapshot } from '../../src/types.js';

// The project id is the project path. On Windows `cd d:\repo` and `cd D:\Repo` are one
// project, and projectSlug opens one database for both.
it.runIf(process.platform === 'win32')('finds a project under another letter case', () => {
  const store = new TechStackStore({ projectSlug: 'x', dbPath: ':memory:' });
  const snapshot = (id: string, projectId: string, createdAt: string): Snapshot => ({
    id,
    projectId,
    targetRoot: projectId,
    fingerprint: 'f',
    createdAt,
    adapterVersion: '1',
    coverage: 'full',
    workspaces: [],
    dependencies: [],
    findings: [],
  });
  try {
    store.saveSnapshot(snapshot('a', 'D:\\Repo', '2026-01-01T00:00:00.000Z'));
    store.saveSnapshot(snapshot('b', 'd:\\repo', '2026-01-02T00:00:00.000Z'));
    store.saveSnapshot(snapshot('other', 'D:\\Repo2', '2026-01-03T00:00:00.000Z'));
    expect(store.getSnapshot('D:\\Repo')?.id).toBe('b');
    expect(store.listSnapshots('d:\\REPO').map((row) => row.id)).toEqual(['b', 'a']);
    expect(store.deleteSnapshotsBefore('D:\\REPO', '2026-01-02')).toBe(1);
  } finally {
    store.close();
  }
});
