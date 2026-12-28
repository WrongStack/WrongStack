import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const state = '.wrongstack/state/temp-companion';
const namespace = '.temp_files/wrongstack';
const hour = 3600000;
const hours = {
  scratch: 1,
  log: 24,
  build: 24,
  verification: 72,
  diagnostic: 168,
  ambiguous: 168,
  evidence: null,
  backup: null,
};
export const categories = Object.keys(hours);
export function check(condition, message) {
  if (!condition) throw new Error(message);
}
const stat = (p) => lstatSync(p, { bigint: true, throwIfNoEntry: false });
function identity(s) {
  check(s?.ino && s.birthtimeNs > 0n, 'Missing filesystem identity');
  return `${s.dev}:${s.ino}:${s.birthtimeNs}`;
}
function regular(s) {
  check(s?.isFile() && s.nlink === 1n, 'Not a private regular file');
  return identity(s);
}

// Validate each component before resolving the next one, including SQLite sidecars.
function directory(root, relative, create = false) {
  let current = root;
  const device = stat(root).dev;
  for (const name of relative.split('/')) {
    current = join(current, name);
    if (create && !stat(current)) {
      try {
        mkdirSync(current, { mode: 0o700 });
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
    }
    const s = stat(current);
    if (!s) return null;
    check(
      s.isDirectory() && s.dev === device && realpathSync.native(current) === current,
      'Unsafe directory',
    );
  }
  return identity(stat(current));
}
function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd,
    timeout: 5000,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}
function tracked(root) {
  check(
    realpathSync.native(git(root, 'rev-parse', '--show-toplevel').trimEnd()) === root,
    'Wrong worktree',
  );
  const files = git(root, 'ls-files', '-z', '--', `:(icase)${state}`, `:(icase)${namespace}`)
    .toLowerCase()
    .split('\0');
  check(!files.some((p) => p.startsWith(state)), 'Tracked registry');
  return new Set(files.map((p) => p.split('/')[2]));
}

export function openRegistry(cwd, create = false) {
  const root = realpathSync.native(cwd);
  if (!directory(root, state, false) && !create) return null;
  const filename = join(root, state, 'registry.sqlite');
  if (!create && !stat(filename)) return null;
  const index = tracked(root);
  git(root, 'check-ignore', '-q', '--', `${state}/registry.sqlite`);
  const projectFile = join(root, '.wrongstack/project.json');
  regular(stat(projectFile));
  const { projectId } = JSON.parse(readFileSync(projectFile, 'utf8'));
  check(
    typeof projectId === 'string' && /^proj_[A-Z0-9]{26}$/.test(projectId),
    'Missing project identity',
  );
  const binding = JSON.stringify([projectId, root, identity(stat(root))]);
  check(directory(root, state, create), 'Registry directory missing');
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const file = stat(filename + suffix);
    if (file) regular(file);
  }
  const fresh = !stat(filename);
  check(!fresh || create, 'Registry disappeared');
  const db = new DatabaseSync(filename, { readOnly: !create });
  try {
    db.exec('PRAGMA busy_timeout=2000; PRAGMA trusted_schema=OFF');
    if (fresh) {
      db.exec(`BEGIN IMMEDIATE;
        CREATE TABLE IF NOT EXISTS scope (id INTEGER PRIMARY KEY CHECK(id=1),binding TEXT NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS items(
          id TEXT PRIMARY KEY, owner TEXT NOT NULL, purpose TEXT NOT NULL, category TEXT NOT NULL,
          folder TEXT NOT NULL, inode TEXT NOT NULL, created INTEGER NOT NULL, lease INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'active', finished INTEGER, snapshot TEXT, disposable INTEGER NOT NULL DEFAULT 0,
          advice TEXT, updated INTEGER, bytes INTEGER NOT NULL DEFAULT 0) STRICT;
        CREATE UNIQUE INDEX IF NOT EXISTS coordinator ON items(status) WHERE status='cleaning';`);
      db.prepare('INSERT OR IGNORE INTO scope VALUES(1,?)').run(binding);
      db.exec('COMMIT');
    }
    check(
      db.prepare('PRAGMA quick_check').get().quick_check === 'ok' &&
        db.prepare('SELECT binding FROM scope WHERE id=1').get()?.binding === binding,
      'Registry integrity or scope mismatch',
    );
    return { db, root, index };
  } catch (e) {
    db.close();
    throw e;
  }
}

// One exclusively-created output per workspace. Never accept a caller-supplied path.
function location(id) {
  check(typeof id === 'string' && /^[a-f0-9]{32}$/.test(id), 'Invalid artifact ID');
  return `${namespace}/${id}`;
}
export function allocate({ root, db }, owner, { category, purpose }, now) {
  check(
    owner &&
      categories.includes(category) &&
      typeof purpose === 'string' &&
      purpose.trim() &&
      purpose.length <= 160,
    'Expected owner, category and short purpose',
  );
  const id = randomUUID().replaceAll('-', '');
  const dir = location(id);
  directory(root, namespace, true);
  mkdirSync(join(root, dir), { mode: 0o700 });
  const folder = directory(root, dir);
  check(folder, 'Workspace creation failed');
  const path = `${dir}/output.tmp`;
  const fd = openSync(join(root, path), 'wx', 0o600);
  try {
    const inode = regular(fstatSync(fd, { bigint: true }));
    db.prepare(
      'INSERT INTO items(id,owner,purpose,category,folder,inode,created,lease) VALUES(?,?,?,?,?,?,?,?)',
    ).run(id, owner, purpose, category, folder, inode, now, now + hour);
    return { id, path };
  } finally {
    closeSync(fd);
  }
}
export function inspect(store, row, now) {
  const { root, index } = store;
  const dir = location(row.id);
  const path = `${dir}/output.tmp`;
  const item = {
    id: row.id,
    path,
    purpose: row.purpose,
    category: row.category,
    bytes: 0,
    finished: row.finished,
    advice: row.advice,
  };
  try {
    check(
      categories.includes(row.category) && directory(root, dir) === row.folder && row.folder,
      'Workspace changed',
    );
    if (index.has(row.id)) return { ...item, reason: 'tracked' };
    const names = readdirSync(join(root, dir));
    check(names.length === 1 && names[0] === 'output.tmp', 'Unexpected workspace contents');
    const s = stat(join(root, path));
    check(regular(s) === row.inode && s.dev === stat(root).dev, 'Replaced file');
    const snapshot = `${s.size}:${s.mtimeNs}:${s.ctimeNs}`;
    check(
      row.status === 'active' || row.status === 'protected' || snapshot === row.snapshot,
      'Output changed',
    );
    item.bytes = Number(s.size);
    if (row.status === 'active')
      return {
        ...item,
        snapshot,
        reason: row.lease > now && now >= row.created ? 'active' : 'orphaned',
      };
    if (row.status !== 'completed') return { ...item, reason: row.status };
    const retention = hours[row.category];
    if (row.disposable !== 1 || !retention || row.finished < row.created || !row.finished)
      return { ...item, reason: 'protected' };
    item.expires = row.finished + retention * hour;
    if (row.category === 'ambiguous' && row.advice !== 'transient')
      return { ...item, reason: row.advice ? 'protected' : 'review' };
    return { ...item, reason: now >= item.expires ? 'eligible' : 'retention' };
  } catch {
    return { ...item, reason: 'conflict' };
  }
}
export function transition(store, owner, { action, id, disposable }, now) {
  const { db } = store;
  const row = db.prepare('SELECT * FROM items WHERE id=? AND owner=?').get(id, owner);
  check(row && owner, 'Not the registered owner');
  const item = inspect(store, row, now);
  if (action === 'protect') {
    check(
      db
        .prepare(
          "UPDATE items SET status='protected',disposable=0 WHERE id=? AND status IN ('active','completed')",
        )
        .run(id).changes === 1,
      'Cannot protect',
    );
  } else {
    check(item.reason === 'active', 'Not an active, intact workspace');
    const result =
      action === 'renew'
        ? db
            .prepare("UPDATE items SET lease=? WHERE id=? AND status='active' AND lease>?")
            .run(now + hour, id, now)
        : db
            .prepare(
              "UPDATE items SET status='completed',finished=?,snapshot=?,disposable=?,bytes=? WHERE id=? AND status='active' AND lease>?",
            )
            .run(now, item.snapshot, Number(disposable === true), item.bytes, id, now);
    check(result.changes === 1, 'Lost lease');
  }
  return { id, action };
}
export function verifyRemoval({ root }, row) {
  const dir = location(row.id);
  return directory(root, dir) === row.folder && readdirSync(join(root, dir)).length === 0;
}
