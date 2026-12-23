import * as fs from 'node:fs';
import path from 'node:path';
import {
  loadRuntimeDatabaseSync,
  projectDataDir,
  SQLITE_MAILBOX_FILE,
} from '@wrongstack/persistence';
import pkg from '../package.json' with { type: 'json' };
import { readStateIdentity } from './boot-project-registration.js';
import { satisfies } from './plugin/loader-semver.js';
import { inspect, migrateProjectState, projectStateFiles } from './project-state-migration.js';
import { withFileLock } from './utils/atomic-write.js';
import { toErrorMessage } from './utils/error.js';
import { projectIdentityPath } from './utils/project-identity.js';
import { writeErr } from './utils/term.js';
import type { WstackPaths } from './utils/wstack-paths.js';

// The old release did not record its version per project. Detect legacy layout,
// not a global last-run version: projects can be opened months after an update.
export async function upgradeProjectState(
  paths: WstackPaths,
  root: string,
  checkoutRoot: string,
  version = pkg.version,
): Promise<void> {
  const home = paths.projectDir;
  if (!/^\d+\.\d+\.\d+(?:\+[\w.-]+)?$/.test(version) || !satisfies('>=1.8.19', version)) return;
  if (!paths.projectMeta || !fs.existsSync(paths.projectMeta) || projectDataDir(home) !== home)
    return;
  if (!fs.existsSync(path.join(root, '.git'))) return;
  inspect(paths.globalRoot, 'projects/' + paths.projectSlug);
  const marker = path.join(home, 'local-state-v1.json');
  // Wait for competing upgrades. A lock timeout must not open the old stores
  // while another process could still publish a new marker.
  await withFileLock(
    marker,
    async () => {
      if (projectDataDir(home) !== home) return;
      const meta = inspect(home, 'meta.json');
      if (!meta) return;
      const previous = JSON.parse(fs.readFileSync(meta, 'utf8'));
      if (previous.root !== root) {
        throw new Error(
          `Project state identity mismatch: ${meta} belongs to ${previous.root}, not to ${root}`,
        );
      }
      // Only two IDs of the main checkout itself can conflict. A worktree or a
      // cleaned checkout has no project.json yet, and an ID that did not come
      // from the main checkout gives way to the one that does.
      const { main, recorded, fromMain } = await readStateIdentity(paths, checkoutRoot, root);
      if (main && recorded && recorded !== main) {
        const file = projectIdentityPath(root);
        if (fromMain) {
          throw new Error(
            `Project state identity mismatch: ${file} has ${main}, but the saved state belongs to ${recorded}.\n` +
              `  Same project, new ID: set "projectId" in ${meta} to ${main}.\n` +
              `  Same project, old ID: delete ${file}; the next start restores ${recorded}.\n` +
              `  Another project: move ${home} away; it holds that project's sessions and data.`,
          );
        }
        writeErr(`[wstack] Project ID ${recorded} replaced by ${main} from ${file}\n`);
      }
      if (!projectStateFiles(home, SQLITE_MAILBOX_FILE).length) return;
      try {
        const summary = await migrateProjectState(
          root,
          home,
          true,
          loadRuntimeDatabaseSync(),
          SQLITE_MAILBOX_FILE,
        );
        writeErr('[wstack] ' + summary + '\n');
      } catch (error) {
        // Do not retry in the background once consumers have opened their stores.
        // Re-resolving in boot also validates a marker published during cleanup.
        writeErr(
          '[wstack] Project state migration deferred until next startup: ' +
            toErrorMessage(error) +
            '\n',
        );
      }
    },
    { timeoutMs: 120000, staleMs: 600000 },
  );
}
