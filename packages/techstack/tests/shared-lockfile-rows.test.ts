import { describe, expect, it } from 'vitest';
import { shareLockfileRows } from '../src/service/shared-lockfile-rows.js';
import type { DependencyObservation, Workspace } from '../src/types.js';

const workspace = (id: string, relativeRoot: string): Workspace => ({
  id,
  relativeRoot,
  ecosystem: 'npm',
  confidence: 1,
  manifests: [],
  lockfiles: [],
  coverage: 'full',
});
/** `ws:name`; parents are names in the same workspace, `*` marks a direct dependency. */
const row = (ws: string, name: string, parents = '', lock = 'bun.lock'): DependencyObservation => ({
  id: `${ws}:${name}`,
  workspaceId: ws,
  ecosystem: 'npm',
  name,
  sourceType: 'registry',
  direct: parents === '*',
  scope: parents === '*' ? 'runtime' : 'transitive',
  locked: '1.0.0',
  status: 'current',
  evidence: [{ kind: 'lockfile', source: lock, retrievedAt: '2026-01-01T00:00:00Z' }],
  ...(parents && parents !== '*'
    ? { parentIds: parents.split(' ').map((parent) => `${ws}:${parent}`) }
    : {}),
});
const ids = (rows: readonly DependencyObservation[]) => rows.map((dep) => dep.id).sort();

describe('packages of a lockfile shared by several workspaces', () => {
  const spaces = [workspace('deep', 'packages/a'), workspace('top', '.')];

  it('stay in each workspace that reaches them, and lose the parents of other workspaces', () => {
    const rows = shareLockfileRows(
      [
        row('deep', 'react', '*'),
        row('deep', 'scheduler', 'react vite'),
        row('deep', 'vite', ''),
        row('top', 'vite', '*'),
        row('top', 'scheduler', 'react vite'),
        row('top', 'react', ''),
      ],
      spaces,
    );
    expect(ids(rows)).toEqual(['deep:react', 'deep:scheduler', 'top:scheduler', 'top:vite']);
    expect(rows.find((dep) => dep.id === 'deep:scheduler')?.parentIds).toEqual(['deep:react']);
  });

  it('are kept once, in the outermost workspace, when nothing is known to reach them', () => {
    const rows = [row('deep', 'react', '*'), row('deep', 'lost'), row('top', 'lost')];
    expect(ids(shareLockfileRows(rows, spaces))).toEqual(['deep:react', 'top:lost']);
  });

  it('are not confused with the same package of another lockfile', () => {
    const rows = [row('deep', 'lost', '', 'packages/a/bun.lock'), row('top', 'lost')];
    expect(ids(shareLockfileRows(rows, spaces))).toEqual(['deep:lost', 'top:lost']);
  });

  it('survive a dependency cycle, and other versions stay separate', () => {
    const other = { ...row('top', 'loop-b'), id: 'top:loop-b@2', locked: '2.0.0' };
    const rows = shareLockfileRows(
      [
        row('deep', 'react', '*'),
        row('deep', 'loop-a', 'react loop-b'),
        row('deep', 'loop-b', 'loop-a'),
        row('top', 'loop-a', 'loop-b'),
        row('top', 'loop-b', 'loop-a'),
        other,
      ],
      spaces,
    );
    expect(ids(rows)).toEqual(['deep:loop-a', 'deep:loop-b', 'deep:react', 'top:loop-b@2']);
  });

  it('are left alone in a project with one workspace', () => {
    const rows = [row('top', 'vite', '*'), row('top', 'lost')];
    expect(shareLockfileRows(rows, [spaces[1]!])).toEqual(rows);
  });
});
