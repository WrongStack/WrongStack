// Shared with the offline Node command. Keep imports independent of built workspace packages.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

type DatabaseConstructor = typeof import('node:sqlite').DatabaseSync;

// A fresh directory is required for every output. Never follow a redirected input.
export function inspect(base: string, relative: string) {
  let file = base;
  for (const part of relative.split('/')) {
    if (!part || part === '.' || part === '..' || /[:\\]/.test(part))
      throw new Error('Invalid path');
    file = path.join(file, part);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return undefined;
    if (stat.isSymbolicLink() || (!stat.isDirectory() && (!stat.isFile() || stat.nlink !== 1))) {
      throw new Error(`Unsafe project file: ${relative}`);
    }
  }
  return file;
}

export function checkDatabase(file: string, DatabaseSync: DatabaseConstructor) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    if (db.prepare('PRAGMA quick_check(1)').get()?.quick_check !== 'ok') {
      throw new Error(`SQLite validation failed: ${path.basename(file)}`);
    }
  } finally {
    db.close();
  }
}

export const sqlite = (name: string) => /\.(db|sqlite)$/.test(name);

export async function snapshot(
  base: string,
  relative: string,
  directory: string,
  DatabaseSync: DatabaseConstructor,
) {
  const source = inspect(base, relative);
  if (!source) throw new Error(`Missing input: ${relative}`);
  const target = path.join(directory, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  if (sqlite(relative)) {
    for (const suffix of ['-wal', '-shm', '-journal']) inspect(base, relative + suffix);
    const db = new DatabaseSync(source, { readOnly: true });
    try {
      // Pin the WAL read view. Otherwise a busy owner can restart the backup indefinitely.
      db.exec('PRAGMA busy_timeout=3000; BEGIN');
      const pages = db.prepare('PRAGMA page_count').get()?.page_count;
      if (!pages) throw new Error(`Empty SQLite input: ${relative}`);
      // Standalone Bun has no node:sqlite backup API. Its SQLite serializer
      // reads the pinned view, including committed WAL pages, preserving rowids.
      if (process.versions.bun) {
        if (!('serialize' in db) || typeof db.serialize !== 'function')
          throw new Error('SQLite snapshot unavailable');
        const image: unknown = db.serialize();
        if (!(image instanceof Uint8Array) || image.length === 0)
          throw new Error('Invalid SQLite snapshot');
        fs.writeFileSync(target, image, { flag: 'wx', mode: 0o600 });
      } else {
        const { backup }: typeof import('node:sqlite') = createRequire(import.meta.url)(
          'node:sqlite',
        );
        await backup(db, target, { rate: 2048 });
      }
    } finally {
      db.close();
    }
    fs.chmodSync(target, 0o600);
    checkDatabase(target, DatabaseSync);
  } else {
    const data = fs.readFileSync(source);
    fs.writeFileSync(target, data, { flag: 'wx', mode: 0o600 });
    if (!fs.readFileSync(target).equals(data)) throw new Error(`Copy failed: ${relative}`);
  }
  return target;
}

export function projectStateFiles(home: string, mailboxFile: string) {
  const names = [
    mailboxFile,
    'sessions/catalog.sqlite',
    'chronicle/chronicle.sqlite',
    'chronicle/metrics.db',
    'decisions/decisions.sqlite',
    'codebase-index/index.db',
    'techstack/techstack.db',
    'memory.md',
    'plan.json',
  ];
  const worktrees = inspect(home, 'codebase-index-worktrees');
  if (worktrees) {
    for (const key of fs.readdirSync(worktrees)) {
      if (/^[a-z0-9-]+-[a-f0-9]{6}$/.test(key))
        names.push(`codebase-index-worktrees/${key}/index.db`);
    }
  }
  function collect(dir: string) {
    const source = inspect(home, dir);
    if (!source) return;
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
      const name = `${dir}/${entry.name}`;
      if (entry.isSymbolicLink()) throw new Error(`Redirected input: ${name}`);
      if (entry.isDirectory()) collect(name);
      else if (entry.isFile() && !/\.(lock|tmp)$/.test(name)) names.push(name);
    }
  }
  for (const dir of ['specs', 'task-graphs', 'autophase', 'sdd-boards', 'requirement-intakes'])
    collect(dir);
  const chronicle = inspect(home, 'chronicle');
  if (chronicle) {
    for (const file of fs.readdirSync(chronicle)) {
      if (/^\d{4}-\d{2}-\d{2}\.events\.jsonl(?:\.gz)?$/.test(file)) names.push(`chronicle/${file}`);
    }
  }
  return names.filter((name) => inspect(home, name)).sort();
}

function offlineFingerprint(home: string, mailboxFile: string) {
  const names = projectStateFiles(home, mailboxFile);
  const servers = [
    '.mailbox-server.json',
    '.session-catalog-server.json',
    'chronicle/server.json',
    'codebase-index/server.json',
  ];
  for (const name of names.filter((n) => n.startsWith('codebase-index-worktrees/')))
    servers.push(`${path.posix.dirname(name)}/server.json`);
  for (const name of servers) {
    const file = inspect(home, name);
    if (!file) continue;
    const { pid } = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error(`Check daemon metadata: ${name}`);
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ESRCH') continue;
      throw error;
    }
    throw new Error(`Stop WrongStack clients and daemons before migration: ${name} is active`);
  }
  return JSON.stringify(
    names.flatMap((name) =>
      (sqlite(name) ? [name, `${name}-wal`, `${name}-journal`] : [name]).map((file) => {
        const stat = fs.statSync(path.join(home, file), { throwIfNoEntry: false, bigint: true });
        // A read-only WAL connection can create an empty log. It has no frames.
        if (file.endsWith('-wal') && !stat?.size) return [file, 'empty'];
        return [file, String(stat?.ino), String(stat?.size), String(stat?.mtimeNs)];
      }),
    ),
  );
}

const GIT_READ_ENV = [
  'PATH',
  'Path',
  'SystemRoot',
  'HOME',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'XDG_CONFIG_HOME',
  'GIT_CONFIG_GLOBAL',
  'GIT_CONFIG_NOSYSTEM',
  'TEMP',
  'TMP',
];

/** No provider keys or vault passphrase reach git (buildChildEnv is out of reach here). */
function gitReadEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const name of GIT_READ_ENV)
    if (process.env[name] !== undefined) env[name] = process.env[name];
  return env;
}

export async function migrateProjectState(
  root: string,
  home: string,
  activate: boolean,
  DatabaseSync: DatabaseConstructor,
  mailboxFile: string,
) {
  const local = inspect(root, '.wrongstack');
  if (!local) throw new Error('Missing local project directory');
  const state = path.join(local, 'state');
  const marker = path.join(home, 'local-state-v1.json');
  if (inspect(home, 'local-state-v1.json')) throw new Error('Concurrent activation');
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'core.fsmonitor=false', ...args], {
      cwd: root,
      // Read-only rev-parse/ls-files: no credential belongs in this child.
      // Only what git needs to run and find its config (safe.directory).
      env: gitReadEnv(),
      encoding: 'utf8',
      timeout: 10000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  if (inspect(local, 'state'))
    throw new Error('Existing state directory: inspect before migrating');
  if (
    path.resolve(git('rev-parse', '--show-toplevel')) !== root ||
    git('ls-files', '--', '.wrongstack/state')
  )
    throw new Error('Unexpected root or tracked state');

  const meta = inspect(home, 'meta.json');
  if (meta && path.resolve(JSON.parse(fs.readFileSync(meta, 'utf8')).root) !== root)
    throw new Error('Home project identity mismatch');
  const before = activate ? offlineFingerprint(home, mailboxFile) : undefined;
  const names = projectStateFiles(home, mailboxFile);
  const temp = fs.mkdtempSync(path.join(local, 'state-preview-'));
  try {
    // Require the directories themselves to be excluded, not just a probe suffix.
    for (const dir of ['state', path.basename(temp)])
      git('check-ignore', '-q', '--', `.wrongstack/${dir}/`);
    for (const name of names) await snapshot(home, name, temp, DatabaseSync);
    const summary = `${names.filter(sqlite).length} checked SQLite snapshots, ${names.filter((name) => !sqlite(name)).length} project documents`;
    if (!activate) return `${summary} in ${temp} (preview only)`;
    if (offlineFingerprint(home, mailboxFile) !== before)
      throw new Error('Source changed during migration');
    fs.mkdirSync(home, { recursive: true, mode: 0o700 });
    const staged = `${marker}.${randomUUID()}.tmp`;
    fs.writeFileSync(staged, JSON.stringify({ root }), { flag: 'wx', mode: 0o600 });
    try {
      // Publish only a complete tree. The home marker is the activation point;
      // the original files remain available for offline rollback.
      if (inspect(local, 'state')) throw new Error('Concurrent activation');
      fs.renameSync(temp, state);
      try {
        fs.linkSync(staged, marker);
      } catch (error) {
        fs.renameSync(state, temp);
        throw error;
      }
    } finally {
      fs.unlinkSync(staged);
    }
    return `${summary} activated in ${state}; home originals retained for rollback`;
  } catch (error) {
    fs.rmSync(temp, { recursive: true, force: true });
    throw error;
  }
}
