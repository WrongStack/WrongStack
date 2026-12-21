import * as fs from 'node:fs';
import path from 'node:path';
import {
  loadRuntimeDatabaseSync,
  projectDataDir,
  SQLITE_MAILBOX_FILE,
} from '@wrongstack/persistence';
import pkg from '../package.json' with { type: 'json' };
import { satisfies } from './plugin/loader-semver.js';
import { inspect, migrateProjectState, projectStateFiles } from './project-state-migration.js';
import { withFileLock } from './utils/atomic-write.js';
import { toErrorMessage } from './utils/error.js';
import { writeErr } from './utils/term.js';
import type { WstackPaths } from './utils/wstack-paths.js';

// The old release did not record its version per project. Detect legacy layout,
// not a global last-run version: projects can be opened months after an update.
export async function upgradeProjectState(
  paths: WstackPaths,
  root: string,
  projectId: string | undefined,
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
      if (previous.root !== root || (previous.projectId && previous.projectId !== projectId)) {
        throw new Error('Project state identity mismatch; inspect home metadata before upgrading');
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
