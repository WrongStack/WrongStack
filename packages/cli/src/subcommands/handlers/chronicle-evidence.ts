import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { gunzipSync } from 'node:zlib';
import { projectDataDir, resolveWstackPaths } from '@wrongstack/persistence';

const { closeSync, fstatSync, lstatSync, openSync, readSync, realpathSync } = fs;
const limit = 32 * 1024 * 1024;
const usage = 'Usage: wstack chronicle evidence <session-id>\n';

type Row = {
  availability: 'available' | 'unavailable' | 'unsupported';
  linkage: 'linked' | 'unlinked';
  version: number | null;
  reason: string;
};
function absent(reason: string, version: number | null = null): Row {
  return { availability: 'unavailable', linkage: 'unlinked', version, reason };
}
function observed(linkage: Row['linkage'], reason: string, version: number | null = null): Row {
  return { availability: 'available', linkage, version, reason };
}
function unsupported(version: number): Row {
  return { ...absent('unsupported-schema', version), availability: 'unsupported' };
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Inspect only fixed children beneath the selected state root. Do not follow a
// redirected project, session shard or artifact directory into another scope.
function checkedPath(root: string, relative: string): string {
  let file = root;
  for (const segment of relative.split('/')) {
    file = path.join(file, segment);
    if (lstatSync(file).isSymbolicLink()) throw new Error('redirected');
  }
  return file;
}

function snapshot(root: string, relative: string, max = limit): Buffer {
  const file = checkedPath(root, relative);
  const before = lstatSync(file);
  if (!before.isFile() || before.size > max) throw new Error('not bounded');
  const fd = openSync(file, 'r');
  try {
    const opened = fstatSync(fd);
    if (opened.ino !== before.ino || opened.dev !== before.dev || opened.size !== before.size)
      throw new Error('changed');
    const data = Buffer.alloc(before.size);
    let offset = 0;
    while (offset < data.length) {
      const n = readSync(fd, data, offset, data.length - offset, null);
      if (!n) throw new Error('short read');
      offset += n;
    }
    const after = fstatSync(fd);
    if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) throw new Error('changed');
    return data;
  } finally {
    closeSync(fd);
  }
}

function transcript(root: string, base: string, id: string) {
  const file = `${base}/sessions/${id}.jsonl`;
  const missing = absent('no-readable-transcript');
  try {
    let bytes: Buffer;
    try {
      bytes = snapshot(root, file);
    } catch (error) {
      if (!record(error) || error['code'] !== 'ENOENT') throw error;
      bytes = gunzipSync(snapshot(root, `${file}.gz`), { maxOutputLength: limit });
    }
    let matched = false;
    let provider = false;
    for (const line of bytes.toString('utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      const event: unknown = JSON.parse(line);
      if (!record(event)) return { session: absent('invalid-event'), provider: missing };
      if (event['type'] === 'session_start' || event['type'] === 'session_resumed') {
        if (event['id'] !== id) return { session: absent('identity-mismatch'), provider: missing };
        matched = true;
      }
      if (event['type'] === 'llm_response') provider = true;
    }
    return {
      session: matched ? observed('linked', 'exact-session') : absent('missing-identity'),
      provider:
        matched && provider ? observed('linked', 'llm-response') : absent('no-linked-response'),
    };
  } catch {
    return { session: missing, provider: missing };
  }
}

// A read-only filesystem SQLite connection may still create WAL sidecars.
// Never hand SQLite a pathname. Only inspect a stable, checkpointed copy.
function inspectDatabase(
  root: string,
  file: string,
  expected: number,
  id: string,
  tables: string[],
): Row[] {
  const all = (row: Row) => tables.map(() => row);
  let version: number | null = null;
  try {
    const busy = () => {
      // lstat on a sidecar still follows redirects in its parent directories.
      const directory = checkedPath(root, path.posix.dirname(file));
      const database = path.join(directory, path.posix.basename(file));
      return ['-wal', '-shm', '-journal'].some(
        (suffix) => lstatSync(database + suffix, { throwIfNoEntry: false }) !== undefined,
      );
    };
    if (busy()) return all(absent('active-sidecar'));
    const bytes = snapshot(root, file, 128 * 1024 * 1024);
    if (busy()) return all(absent('active-sidecar'));
    if (bytes.length < 100 || bytes.toString('ascii', 0, 16) !== 'SQLite format 3\0')
      return all(absent('invalid-header'));
    version = bytes.readInt32BE(60);
    if (version !== expected) return all(unsupported(version));
    if (!process.versions['bun']) return all(absent('snapshot-reader-unavailable', version));
    // SQLite deserialize requires rollback format even for a fully checkpointed WAL image.
    if (bytes[18] === 2 && bytes[19] === 2) {
      bytes[18] = 1;
      bytes[19] = 1;
    }
    const { Database } = createRequire(import.meta.url)('bun:sqlite');
    const db: DatabaseSync = Database.deserialize(bytes, true);
    try {
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA query_only=ON');
      return tables.map((table) => {
        try {
          const schema = db
            .prepare(
              "SELECT 1 FROM sqlite_schema WHERE name=? AND type='table' AND sql LIKE 'CREATE TABLE %'",
            )
            .get(table);
          if (!schema) return absent('missing-table', version);
          if (table === 'provider_daily') return observed('unlinked', 'aggregate-only', version);
          const match = db.prepare(`SELECT 1 FROM ${table} WHERE session_id=? LIMIT 1`).get(id);
          return match
            ? observed('linked', 'exact-session', version)
            : observed('unlinked', 'no-session-reference', version);
        } catch {
          return absent('table-unavailable', version);
        }
      });
    } finally {
      db.close();
    }
  } catch {
    return all(absent('snapshot-unavailable', version));
  }
}

function repositoryEvidence(projectRoot: string): Row {
  try {
    const git = lstatSync(path.join(projectRoot, '.git'), { throwIfNoEntry: false });
    return git?.isDirectory() || git?.isFile()
      ? observed('unlinked', 'git-marker-only')
      : absent('no-git-marker');
  } catch {
    return absent('git-marker-unreadable');
  }
}

export function evidenceCommand(
  args: string[],
  cwd: string,
  write: (text: string) => void,
): number {
  const [id] = args;
  if (
    args.length !== 1 ||
    !id ||
    id.length > 255 ||
    !/^(?:\d{4}-\d{2}-\d{2}\/)?[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id) ||
    /^(?:con|nul|prn|aux|com\d|lpt\d)$/i.test(path.basename(id))
  ) {
    write(usage);
    return args.length === 1 && (id === '--help' || id === '-h') ? 0 : 2;
  }
  try {
    const projectRoot = realpathSync.native(cwd);
    const { globalRoot, projectSlug } = resolveWstackPaths({ projectRoot, profileName: 'default' });
    const base = `projects/${projectSlug}`;
    const home = path.join(globalRoot, base);
    const data = projectDataDir(home);
    const dbRoot = data === home ? globalRoot : data;
    const dbBase = data === home ? `${base}/chronicle` : 'chronicle';
    const [journal] = inspectDatabase(dbRoot, `${dbBase}/chronicle.sqlite`, 3, id, ['events']);
    const [tasks, files, daily] = inspectDatabase(dbRoot, `${dbBase}/metrics.db`, 6, id, [
      'task_outcomes',
      'file_lineage',
      'provider_daily',
    ]);
    const result = {
      ...transcript(globalRoot, base, id),
      journal,
      tasks,
      files,
      daily,
      repository: repositoryEvidence(projectRoot),
      // Machine-wide job records cannot be inspected within the project boundary.
      automation: absent('no-project-scoped-state'),
      publication: absent('no-authoritative-run-link'),
      ci: absent('no-authoritative-run-link'),
    };
    write(`${JSON.stringify(result, null, 2)}\n`);
    return 0;
  } catch {
    write('Local evidence unavailable.\n');
    return 1;
  }
}
