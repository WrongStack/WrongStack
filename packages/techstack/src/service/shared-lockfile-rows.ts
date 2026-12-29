import type { DependencyObservation, Workspace } from '../types.js';

/**
 * Workspaces of a monorepo share one lockfile, and each adapter call reports all of it: eleven
 * workspaces listed 1,300 packages as 9,000 rows. Keep a transitive package where a direct
 * dependency of the workspace reaches it. A locked package that no known edge reaches is still
 * installed, so it stays once, in the outermost workspace, and its advisories are still checked.
 */
export function shareLockfileRows(
  rows: readonly DependencyObservation[],
  workspaces: readonly Workspace[],
): DependencyObservation[] {
  if (workspaces.length < 2) return [...rows];
  const children = new Map<string, string[]>();
  for (const row of rows)
    for (const parent of row.parentIds ?? []) {
      const list = children.get(parent) ?? [];
      list.push(row.id);
      children.set(parent, list);
    }
  const reached = new Set(rows.filter((row) => row.direct).map((row) => row.id));
  // A Set also visits what is added while it is iterated.
  for (const id of reached) for (const child of children.get(id) ?? []) reached.add(child);

  const instance = (row: DependencyObservation) => {
    const lockfile = row.evidence.find((item) => item.kind === 'lockfile')?.source;
    return lockfile && JSON.stringify([lockfile, row.ecosystem, row.name, row.locked]);
  };
  const depth = new Map(workspaces.map((item) => [item.id, item.relativeRoot.length]));
  const depthOf = (row: DependencyObservation) => depth.get(row.workspaceId) ?? Infinity;
  const owner = new Map<string, DependencyObservation>();
  for (const row of rows) {
    const key = instance(row);
    if (!key) continue;
    const current = owner.get(key);
    const better =
      !current ||
      (reached.has(row.id) && !reached.has(current.id)) ||
      (reached.has(row.id) === reached.has(current.id) && depthOf(row) < depthOf(current));
    if (better) owner.set(key, row);
  }
  const kept = rows.filter((row) => {
    if (reached.has(row.id)) return true;
    const key = instance(row);
    return !key || owner.get(key) === row;
  });
  const ids = new Set(kept.map((row) => row.id));
  return kept.map((row) => {
    if (!row.parentIds || row.parentIds.every((id) => ids.has(id))) return row;
    const { parentIds, ...rest } = row;
    const known = parentIds.filter((id) => ids.has(id));
    return known.length ? { ...rest, parentIds: known } : rest;
  });
}
