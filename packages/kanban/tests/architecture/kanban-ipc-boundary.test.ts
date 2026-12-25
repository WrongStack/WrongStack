import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { KANBAN_SERVER_METHODS } from '../../src/server/protocol.js';

const repoRoot = path.resolve(import.meta.dirname, '../../../..');

function read(relativePath: string): string {
  return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

describe('Kanban IPC ownership boundary', () => {
  it('keeps SQLite construction inside the elected project server storage', () => {
    const productionFiles = walk(path.join(repoRoot, 'packages')).filter(
      (file) =>
        /\.(?:ts|tsx)$/.test(file) &&
        !file.includes(`${path.sep}tests${path.sep}`) &&
        !file.includes(`${path.sep}governance${path.sep}`) &&
        !file.endsWith(`${path.sep}server${path.sep}sqlite-storage.ts`) &&
        // vector-memory keeps its own SQLite store, deliberately separate
        // from SAGE's DB (see packages/vector-memory/src/store.ts header) so
        // the two stores cannot contend on the same file lock. It is not
        // kanban data and does not route through the kanban daemon.
        !file.endsWith(`${path.sep}vector-memory${path.sep}src${path.sep}store.ts`) &&
        // migration-rehearsal's `new DatabaseSync(...)` is not a database this
        // process opens: it lives inside a script string handed to `node -e`,
        // and it opens `:memory:` in that child. No file, no lock, no kanban
        // data — nothing for the IPC owner to arbitrate.
        !file.endsWith(
          `${path.sep}plugins${path.sep}src${path.sep}migration-rehearsal${path.sep}index.ts`,
        ) &&
        // sqlite-inspector's `new DatabaseSync(...)` is also inside a script
        // string run in a child process. It opens a user-chosen project SQLite
        // file read-only (immutable when no WAL exists), never kanban data.
        !file.endsWith(
          `${path.sep}plugins${path.sep}src${path.sep}sqlite-inspector${path.sep}child-script.ts`,
        ) &&
        // The offline SAGE eval is a developer script, not shipped code: it
        // opens the live sage.db only to `VACUUM INTO` a private snapshot.
        // No kanban data is involved.
        !file.endsWith(`${path.sep}sage${path.sep}scripts${path.sep}sage-eval.ts`) &&
        // The one-time project-state migration opens home databases read-only
        // to snapshot them, and refuses to run while a known owner is alive.
        // It never writes kanban data or bypasses the daemon for live reads.
        !file.endsWith(`${path.sep}core${path.sep}src${path.sep}project-state-migration.ts`),
    );
    const offenders = productionFiles
      .filter((file) => /\bnew\s+DatabaseSync\s*\(/.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(repoRoot, file));
    expect(offenders).toEqual([]);
  });

  it('makes production storage fail closed to IPC', () => {
    const storage = read('packages/kanban/src/storage.ts');
    const facade = read('packages/kanban/src/server/kanban-store.ts');
    const server = read('packages/kanban/src/server/project-server.ts');

    expect(storage).toContain('getProductionKanbanStorage(projectRoot)');
    // The in-process escape hatch has one definition now. It used to be spelled
    // out here and again in `client-domain.ts`, where the two copies could
    // drift and quietly change which code path the whole suite exercises.
    const testMode = read('packages/kanban/src/test-mode.ts');
    expect(testMode).toContain("process.env['NODE_ENV'] === 'test'");
    expect(testMode).toContain("process.env['VITEST'] === 'true'");
    expect(testMode).toContain("process.env['WRONGSTACK_KANBAN_FORCE_IPC'] !== '1'");
    for (const consumer of [
      'packages/kanban/src/storage.ts',
      'packages/kanban/src/client-domain.ts',
    ]) {
      const source = read(consumer);
      expect(source, consumer).toContain('isInProcessTestMode()');
      expect(source, consumer).not.toContain("process.env['VITEST']");
    }
    expect(facade).toContain('clients require the project IPC owner');
    expect(facade).not.toContain("from '../manager.js'");
    expect(facade).not.toContain("from '../storage.js'");
    expect(server).toContain('SqliteKanbanStorage.open(projectRoot,');
    expect(server).toContain('installKanbanStorageBackend(projectRoot, sqliteStorage)');
    const migration = read('packages/kanban/src/server/sqlite-schema-migration.ts');
    expect(migration).toContain('await removeLegacyFiles(dir, legacyFiles)');
    expect(migration.indexOf("db.exec('COMMIT')")).toBeGreaterThan(-1);
    expect(migration.lastIndexOf("db.exec('COMMIT')")).toBeLessThan(
      migration.lastIndexOf('await removeLegacyFiles(dir, legacyFiles)'),
    );
  });

  it('routes stateful package exports through the daemon domain allowlist', () => {
    const index = read('packages/kanban/src/index.ts');
    const clientDomain = read('packages/kanban/src/client-domain.ts');
    const projectServer = read('packages/kanban/src/server/project-server.ts');

    expect(index).toContain("from './client-domain.js'");
    expect(index).not.toContain('KANBAN_SQLITE_FILE');
    expect(clientDomain).toContain("requestWithReconnect(connect, 'domainCall'");
    expect(clientDomain).toContain('stateful clients require IPC');
    expect(projectServer).toContain("'domainCall'");
    expect(projectServer).toContain('KANBAN_DOMAIN_OPERATIONS');
    expect(projectServer).toContain('protocolMethods.has(req.method)');
    expect([...KANBAN_SERVER_METHODS]).toEqual([
      'ping',
      'shutdown',
      'domainCall',
      // v11: the calling host's answer to a daemon `criterion-judge` frame.
      // Settles only a judgment sent on the same connection; never a domain op.
      'criterionJudgeResult',
      'storageListBoardIds',
      'storageReadBoard',
      'storageWriteBoard',
      'storageAppendEvent',
      'storageReadEvents',
      'storageAppendBoardHistory',
      'storageReadBoardHistory',
      'storageDeleteBoard',
      'storageReadMetadata',
      'storageWriteMetadata',
      // v12: owner-transaction record sync for project exchange. Applies ops
      // inside the daemon's own SQLite transaction; never opens another store.
      'storageRecordSync',
      'workflowEnqueueCommand',
      'workflowDrainCommands',
      'workflowReadState',
      'workflowWriteState',
      'workflowListStates',
      'workflowDeleteState',
    ]);
  });

  it('keeps raw Kanban paths and SQLite ownership out of other packages', () => {
    const productionFiles = walk(path.join(repoRoot, 'packages')).filter(
      (file) =>
        /\.(?:ts|tsx)$/.test(file) &&
        !file.includes(`${path.sep}tests${path.sep}`) &&
        !file.includes(`${path.sep}packages${path.sep}kanban${path.sep}src${path.sep}`),
    );
    const forbidden =
      /(?:@wrongstack\/kanban\/test-support|getKanbanDir|getKanbanPath|getKanbanEventsPath|SqliteKanbanStorage|_kanban\.sqlite|\.wrongstack[\\/]+kanbans)/;
    const offenders = productionFiles
      .filter((file) => forbidden.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(repoRoot, file));
    expect(offenders).toEqual([]);
  });

  it('uses daemon events instead of production filesystem watchers', () => {
    // The sync lives in the shared HQ host module; the CLI file only re-exports it.
    const hqSync = read('packages/runtime/src/hq-host/kanban-hq-sync.ts');
    const watcher = read('packages/webui-server/src/server/kanban-board-watcher.ts');
    expect(hqSync).not.toMatch(/from ['"]node:fs/);
    expect(hqSync).toContain('bridgeKanbanSupervisor');
    expect(watcher).not.toMatch(/from ['"]node:fs/);
    expect(watcher).toContain('subscribeKanbanDaemonEvents');
  });
});

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(fullPath));
    else files.push(fullPath);
  }
  return files;
}
