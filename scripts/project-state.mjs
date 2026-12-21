import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  inspect,
  migrateProjectState,
  projectStateFiles,
  sqlite,
} from '../packages/core/src/project-state-migration.ts';
import {
  canonicalProjectRoot,
  projectDataDir,
  resolveWstackPaths,
  SQLITE_MAILBOX_FILE,
} from '../packages/persistence/src/wstack-paths.ts';

const root = canonicalProjectRoot(process.cwd());
const {
  projectDir: home,
  projectSlug,
  globalRoot,
} = resolveWstackPaths({ projectRoot: root, profileName: 'default' });
const local = path.join(root, '.wrongstack');
const state = path.join(local, 'state');

function migrate(activate) {
  if (projectDataDir(home) === state) return 'Local storage already active';
  return migrateProjectState(root, home, activate, DatabaseSync, SQLITE_MAILBOX_FILE);
}

async function main([action = 'status', repo, destination, ...extra]) {
  if (extra.length) throw new Error('Too many arguments');
  inspect(globalRoot, `projects/${projectSlug}`);
  inspect(root, '.wrongstack');
  if (action === 'exchange') {
    const { exchangeCommand } = await import('./lib/project-exchange.mjs');
    const result = await exchangeCommand({ root, home }, repo, destination);
    return JSON.stringify(result);
  }
  if (action === 'status' && !repo)
    return {
      projectSlug,
      home,
      active: projectDataDir(home),
      homeDatabases: projectStateFiles(home, SQLITE_MAILBOX_FILE).filter(sqlite),
    };
  if (action === 'preview' && !repo) return migrate(false);
  if (action === 'migrate' && repo === '--offline' && !destination) return migrate(true);
  if (action === 'export' && repo && !destination) {
    const { exportState } = await import('./lib/private-project-sync.mjs');
    return exportState(root, repo);
  }
  if (action === 'restore' && repo && destination) {
    const { restoreState } = await import('./lib/private-project-sync.mjs');
    return restoreState(repo, destination);
  }
  throw new Error(
    'Use status | preview | migrate --offline | export PRIVATE_CHECKOUT | restore SNAPSHOT NEW_DIRECTORY | exchange authorize|preview|once|watch|inbox|review PACKET|ack PACKET',
  );
}
try {
  console.log(await main(process.argv.slice(2)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
