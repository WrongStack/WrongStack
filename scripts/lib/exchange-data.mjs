// Review snapshots, not restorable database images. Never sync a whole .db:
// it can contain personal rows, lease tokens, audit trails and deleted pages.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  decisionContentHash,
  formatArchitectureDecisionTransfer,
} from '../../packages/core/dist/storage/index.js';
import { projectDataDir, projectHash } from '../../packages/persistence/src/wstack-paths.ts';
import { DefaultSecretScrubber } from '../../packages/primitives/dist/redaction.js';
import { inspect } from './project-snapshot.mjs';

export const limit = 64 * 1024 * 1024;
const scrubber = new DefaultSecretScrubber();
const scopes = ['project', 'file', 'symbol'];
export const domains = ['sage', 'kanban', 'adr', 'atlas'];

export class ExchangeError extends Error {}
export function requireSafe(ok, message) {
  if (!ok) throw new ExchangeError(message);
}

// Neither the project nor its Git subprocesses get to configure the transport.
function git(root, ...args) {
  const { PATH, SystemRoot, TEMP, TMP } = process.env;
  return execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], {
    cwd: root,
    env: { PATH, SystemRoot, TEMP, TMP, GIT_TERMINAL_PROMPT: '0' },
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10000,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export function localProject({ root, home }, projectId) {
  const local = inspect(root, '.wrongstack');
  const state = local && inspect(local, 'state');
  requireSafe(state && projectDataDir(home) === state, 'Project-local storage not active');
  const identity = JSON.parse(fs.readFileSync(inspect(local, 'project.json'), 'utf8'));
  const meta = JSON.parse(fs.readFileSync(inspect(home, 'meta.json'), 'utf8'));
  requireSafe(
    identity.version === 1 &&
      identity.projectId === projectId &&
      meta.projectId === projectId &&
      meta.root === root,
    'Project identity mismatch',
  );
  requireSafe(
    path.resolve(git(root, 'rev-parse', '--show-toplevel')) === root &&
      !git(root, 'ls-files', '--', '.wrongstack/state'),
    'Unexpected root or tracked project state',
  );
  git(root, 'check-ignore', '-q', '--', '.wrongstack/state/');
  return local;
}

function fields(record, names) {
  const result = {};
  for (const name of names) {
    const value = record[name];
    if (value == null) continue;
    requireSafe(typeof value === 'string' || Number.isFinite(value), 'Unsupported snapshot field');
    if (name === 'path' || name === 'hub')
      requireSafe(
        typeof value === 'string' &&
          !path.posix.isAbsolute(value) &&
          !path.win32.isAbsolute(value) &&
          !value.split(/[\\/]/).includes('..'),
        'Non-portable project path',
      );
    result[name] = value;
  }
  return result;
}
function strings(values = []) {
  requireSafe(
    Array.isArray(values) && values.every((v) => typeof v === 'string'),
    'Invalid text list',
  );
  return values;
}
function memory(m) {
  if (!scopes.includes(m.scope) || m.status !== 'active') return;
  const anchors = (m.anchors ?? [])
    .filter((a) => ['file', 'directory', 'symbol', 'package'].includes(a.type))
    .map((a) => fields(a, ['type', 'path', 'symbol']));
  return { ...fields(m, ['id', 'scope', 'kind', 'text']), tags: strings(m.tags), anchors };
}
function board(b) {
  if (b.kind !== 'project') return;
  return {
    ...fields(b, ['id', 'title', 'description']),
    columns: b.columns.map((c) => fields(c, ['id', 'title', 'order'])),
    tasks: b.tasks.map((t) => ({
      ...fields(t, [
        'id',
        'title',
        'description',
        'columnId',
        'order',
        'priority',
        'status',
        'parentTaskId',
      ]),
      dependsOn: strings(t.dependsOn),
      notes: (t.notes ?? []).map((n) => fields(n, ['id', 'content'])),
    })),
  };
}
function rows(local, name, sql, project) {
  const file = inspect(local, name);
  if (!file) return [];
  for (const suffix of ['-wal', '-shm', '-journal']) inspect(local, name + suffix);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA busy_timeout=3000; BEGIN');
    const output = [];
    let size = 0;
    for (const { id, data } of db.prepare(sql).iterate()) {
      requireSafe(typeof data === 'string' && data.length <= limit, 'Invalid snapshot row');
      const record = JSON.parse(data);
      requireSafe(record.id === id, 'Snapshot record identity mismatch');
      const item = project(record);
      if (!item) continue;
      size += Buffer.byteLength(JSON.stringify(item));
      requireSafe(size <= limit && output.length < 100000, 'Snapshot too large');
      output.push(item);
    }
    return output;
  } finally {
    db.close();
  }
}
function atlas(root, local) {
  const file = inspect(local, 'atlas/atlas.json');
  if (!file) return [];
  requireSafe(
    !git(root, 'status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=all'),
    'Atlas requires a clean source tree',
  );
  const manifest = inspect(local, 'atlas/manifest.json');
  requireSafe(
    manifest && fs.statSync(file).size <= limit && fs.statSync(manifest).size <= limit,
    'Missing or oversized Atlas manifest',
  );
  const { digest: source } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  requireSafe(
    /^[a-f0-9]{64}$/.test(source) && Number.isSafeInteger(doc.schema),
    'Invalid Atlas metadata',
  );
  return [
    {
      source,
      tree: git(root, 'rev-parse', 'HEAD^{tree}'),
      schema: doc.schema,
      packages: doc.packages.map((p) => fields(p, ['name', 'files', 'hub', 'rank', 'summary'])),
      edges: doc.edges.map((e) => fields(e, ['from', 'to', 'weight', 'refType'])),
      files: doc.files.map((f) => ({
        ...fields(f, ['path', 'package', 'rank', 'concept']),
        symbols: f.symbols.map((s) => fields(s, ['name', 'kind', 'line'])),
      })),
    },
  ];
}

// Refuse rather than silently redact. Pattern screening cannot detect all PII.
export function screen(data, selected) {
  requireSafe(
    data &&
      Object.keys(data).length === selected.length &&
      selected.every((d) => Array.isArray(data[d])),
    'Snapshot domains mismatch',
  );
  let count = 0;
  function walk(value, depth) {
    requireSafe(depth <= 12 && ++count <= 2000000, 'Snapshot structure too large');
    if (typeof value === 'string') {
      requireSafe(
        scrubber.scrub(value) === value &&
          !/(?:[\w.+-]@[\w.-]{1,253}\.[a-z]{2,}|\b[A-Z]:[\\/]|\/(?:Users|home)\/|\b(?:password|api[_-]?key|secret|token)\s*[:=]\s*\S)/i.test(
            value,
          ),
        'Sensitive snapshot text; publication refused',
      );
    } else if (value && typeof value === 'object') {
      for (const v of Object.values(value)) walk(v, depth + 1);
    }
  }
  walk(data, 0);
  requireSafe(Buffer.byteLength(JSON.stringify(data)) <= limit, 'Snapshot too large');
}

export function collect(root, local, selected) {
  const sources = {
    sage: () =>
      rows(
        local,
        'memories/sage.db',
        "SELECT id,data FROM memories WHERE scope IN ('project','file','symbol') ORDER BY id",
        memory,
      ),
    kanban: () =>
      rows(
        local,
        'kanbans/_kanban.sqlite',
        'SELECT id,payload AS data FROM kanban_boards ORDER BY id',
        board,
      ),
    atlas: () => atlas(root, local),
    adr: () =>
      rows(
        local,
        'state/decisions/decisions.sqlite',
        'SELECT id,record_json AS data FROM architecture_decisions ORDER BY id',
        (r) => {
          requireSafe(
            r.projectId === projectHash(root) && r.contentHash === decisionContentHash(r),
            'Invalid local ADR identity or content',
          );
          return { id: r.id, content: JSON.parse(formatArchitectureDecisionTransfer(r)) };
        },
      ),
  };
  const data = Object.fromEntries(selected.map((d) => [d, sources[d]()]));
  screen(data, selected);
  return data;
}
