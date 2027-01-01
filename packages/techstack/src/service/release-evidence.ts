import { selectCorrection } from '../policy/correction.js';
import { compareVersions } from '../policy/status.js';
import type { PublishedRelease } from '../registry/releases.js';
import type { DependencyObservation as Row } from '../types.js';

/** A bounded declaration is not a lock. Only an exact published child pin is proof for this edge. */
export function parentEvidence(
  rows: readonly Row[],
  catalogs: ReadonlyMap<string, readonly PublishedRelease[]>,
  floors: ReadonlyMap<string, string>,
) {
  const index = new Map(rows.map((row) => [row.id, row]));
  return rows.map((child) => {
    const floor = floors.get(child.id);
    const fixes = [];
    if (floor && !child.direct && child.parentIds?.length) {
      const published = new Set(catalogs.get(child.id)?.map((r) => r.version));
      for (const parentId of child.parentIds) {
        const parent = index.get(parentId);
        if (
          !parent?.direct ||
          parent.workspaceId !== child.workspaceId ||
          parent.ecosystem !== child.ecosystem ||
          parent.advisory === 'affected' ||
          parent.deprecated ||
          parent.yanked
        )
          continue;
        for (const release of catalogs.get(parentId) ?? []) {
          const pin = release.dependencies?.[child.name];
          if (!pin || !published.has(pin)) continue;
          let cmp: number;
          try {
            cmp = compareVersions(pin, floor);
          } catch {
            continue;
          }
          if (cmp < 0) continue;
          if (!selectCorrection(parent, [release.version], [release.version])) continue;
          fixes.push({ parentId, parentVersion: release.version, childVersion: pin });
        }
      }
    }
    return fixes.length || child.parentCorrections ? { ...child, parentCorrections: fixes } : child;
  });
}
