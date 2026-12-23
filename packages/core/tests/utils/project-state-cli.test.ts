import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import { upgradeProjectState } from '../../src/boot-project-state.js';
import { SessionCatalogStore } from '../../src/session-catalog/store.js';
import { createProjectId } from '../../src/utils/project-identity.js';
import { loadDatabaseSync } from '../../src/utils/sqlite-database.js';
import { resolveWstackPaths } from '../../src/utils/wstack-paths.js';

const script = fileURLToPath(new URL('../../../../scripts/project-state.mjs', import.meta.url));
function fixture() {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'project state '));
  const root = path.join(dir, 'source');
  const globalRoot = path.join(dir, 'home');
  const repo = path.join(dir, 'private');
  const local = path.join(root, '.wrongstack');
  fs.mkdirSync(local, { recursive: true });
  const options = { projectRoot: root, globalRoot };
  const home = resolveWstackPaths(options).projectDir;
  fs.mkdirSync(home, { recursive: true });
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, timeout: 10000 });
  git('init', '-q', repo);
  git('init', '-q', root);
  fs.writeFileSync(path.join(root, '.gitignore'), '.wrongstack/\n');
  const env = {
    ...process.env,
    WRONGSTACK_HOME: globalRoot,
    WRONGSTACK_STATE_KEY: randomBytes(32).toString('hex'),
  };
  const run = (...args: string[]) => {
    const result = spawnSync('node', [script, ...args], {
      cwd: root,
      env,
      encoding: 'utf8',
      timeout: 20000,
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  return {
    dir,
    root,
    repo,
    home,
    local,
    env,
    run,
    options,
    git,
    dispose: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

it('preserves the path fallback and existing metadata for a malformed project identity', async () => {
  const f = fixture();
  const { bootConfig } = await import('../../src/boot.js');
  vi.stubEnv('WRONGSTACK_HOME', f.options.globalRoot);
  try {
    const paths = resolveWstackPaths(f.options);
    const original = JSON.stringify({ root: f.root, projectId: 'previous' });
    fs.writeFileSync(paths.projectMeta, original);
    fs.writeFileSync(paths.projectMemory, 'legacy');
    fs.writeFileSync(path.join(f.local, 'project.json'), '{');
    const result = await bootConfig({ flags: { cwd: f.root }, skipIdentityValidation: true });
    expect(result.wpaths.projectMemory).toBe(paths.projectMemory);
    expect(fs.readFileSync(paths.projectMeta, 'utf8')).toBe(original);
    expect(fs.existsSync(path.join(f.local, 'state'))).toBe(false);
  } finally {
    vi.unstubAllEnvs();
    const { activateProjectStateGuard } = await import('../../src/utils/project-state-guard.js');
    (await activateProjectStateGuard(f.root)).close();
    f.dispose();
  }
});

it('switches an existing project during shared boot before returning paths to consumers', async () => {
  const f = fixture();
  const { bootConfig } = await import('../../src/boot.js');
  vi.stubEnv('WRONGSTACK_HOME', f.options.globalRoot);
  try {
    fs.writeFileSync(path.join(f.home, 'meta.json'), JSON.stringify({ root: f.root }));
    const catalog = new SessionCatalogStore(f.home);
    catalog.close();
    fs.writeFileSync(path.join(f.home, 'memory.md'), 'before upgrade');
    const result = await bootConfig({ flags: { cwd: f.root }, skipIdentityValidation: true });
    const state = path.join(f.local, 'state');
    expect(result.wpaths.projectMemory).toBe(path.join(state, 'memory.md'));
    expect(fs.readFileSync(result.wpaths.projectMemory, 'utf8')).toBe('before upgrade');
    expect(fs.existsSync(path.join(state, 'sessions/catalog.sqlite'))).toBe(true);
    expect(fs.existsSync(path.join(f.home, 'sessions/catalog.sqlite'))).toBe(true);
  } finally {
    vi.unstubAllEnvs();
    const { activateProjectStateGuard } = await import('../../src/utils/project-state-guard.js');
    (await activateProjectStateGuard(f.root)).close();
    f.dispose();
  }
});

it('defers for live owners, then migrates all eight stores once even when skipping releases', async () => {
  const f = fixture();
  const Database = loadDatabaseSync();
  const names = [
    '_mailbox.sqlite',
    'sessions/catalog.sqlite',
    'chronicle/chronicle.sqlite',
    'chronicle/metrics.db',
    'codebase-index/index.db',
    'codebase-index-worktrees/flatworm-0a1d94/index.db',
    'decisions/decisions.sqlite',
    'techstack/techstack.db',
  ];
  const paths = resolveWstackPaths(f.options);
  const upgrade = (version: string) => upgradeProjectState(paths, f.root, f.root, version);
  const state = path.join(f.local, 'state');
  const owner = path.join(f.home, 'chronicle/server.json');
  const read = (file: string) => {
    const db = new Database(file, { readOnly: true });
    try {
      expect(db.prepare('PRAGMA integrity_check').all()).toEqual([{ integrity_check: 'ok' }]);
      return {
        schema: db.prepare('SELECT type,name,sql FROM sqlite_schema ORDER BY type,name').all(),
        count: db.prepare('SELECT count(*) AS n FROM entries').get(),
        rows: db
          .prepare('SELECT rowid, label, hex(data) AS data FROM entries ORDER BY rowid')
          .all(),
      };
    } finally {
      db.close();
    }
  };
  try {
    fs.writeFileSync(paths.projectMeta, JSON.stringify({ root: f.root }));
    for (const name of names) {
      const file = path.join(f.home, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const db = new Database(file);
      try {
        db.exec(
          'PRAGMA journal_mode=WAL; CREATE TABLE entries(label TEXT, data BLOB); CREATE INDEX label ON entries(label)',
        );
        db.prepare("INSERT INTO entries(rowid,label,data) VALUES(7,?,X'00FF'),(99,NULL,NULL)").run(
          name,
        );
      } finally {
        db.close();
      }
    }
    await upgrade('1.8.18');
    await upgrade('1.8.19-rc.1');
    expect(fs.existsSync(state)).toBe(false);
    fs.writeFileSync(owner, JSON.stringify({ pid: process.pid }));
    await upgrade('1.8.19');
    expect(fs.existsSync(state)).toBe(false);
    expect(fs.existsSync(path.join(f.home, 'local-state-v1.json'))).toBe(false);
    fs.unlinkSync(owner);
    await Promise.all([upgrade('1.10.0'), upgrade('1.10.0')]);
    for (const name of names) {
      const original = read(path.join(f.home, name));
      expect(original.count).toEqual({ n: 2 });
      expect(read(path.join(state, name))).toEqual(original);
    }
    fs.writeFileSync(path.join(state, 'memory.md'), 'local revision');
    fs.writeFileSync(path.join(f.home, 'memory.md'), 'old revision');
    await upgrade('2.0.0');
    expect(fs.readFileSync(resolveWstackPaths(f.options).projectMemory, 'utf8')).toBe(
      'local revision',
    );
  } finally {
    f.dispose();
  }
});

it('never publishes unignored, wrong-project or corrupt upgrade data', async () => {
  const f = fixture();
  try {
    const paths = resolveWstackPaths(f.options);
    const attempt = () => upgradeProjectState(paths, f.root, f.root, '1.8.19');
    const state = path.join(f.local, 'state');
    const marker = path.join(f.home, 'local-state-v1.json');
    const identity = path.join(f.local, 'project.json');
    fs.writeFileSync(identity, JSON.stringify({ version: 1, projectId: createProjectId() }));
    fs.writeFileSync(
      paths.projectMeta,
      JSON.stringify({ root: f.root, projectId: createProjectId(), idFromMain: true }),
    );
    fs.writeFileSync(path.join(f.home, 'memory.md'), 'original');
    await expect(attempt()).rejects.toThrow(/identity mismatch/);
    fs.unlinkSync(identity);
    fs.writeFileSync(paths.projectMeta, JSON.stringify({ root: f.root }));
    fs.writeFileSync(path.join(f.root, '.gitignore'), '');
    await attempt();
    expect(fs.existsSync(marker)).toBe(false);
    fs.writeFileSync(path.join(f.root, '.gitignore'), '.wrongstack/\n');
    fs.writeFileSync(path.join(f.home, '_mailbox.sqlite'), 'invalid');
    await attempt();
    expect(fs.existsSync(state)).toBe(false);
    expect(fs.existsSync(marker)).toBe(false);
    expect(fs.readdirSync(f.local)).toEqual([]);
    expect(fs.readFileSync(paths.projectMemory, 'utf8')).toBe('original');
  } finally {
    f.dispose();
  }
});

it('refuses active owners and existing state; offline activation keeps transcripts and is idempotent', () => {
  const f = fixture();
  try {
    const owner = path.join(f.home, '.mailbox-server.json');
    fs.writeFileSync(owner, JSON.stringify({ pid: process.pid }));
    fs.writeFileSync(path.join(f.home, 'memory.md'), 'project');
    const catalog = new SessionCatalogStore(f.home);
    catalog.close();
    expect(() => f.run('migrate', '--offline')).toThrow(/is active/);
    fs.unlinkSync(owner);
    const state = path.join(f.local, 'state');
    fs.mkdirSync(state);
    expect(() => f.run('migrate', '--offline')).toThrow(/Existing state/);
    fs.rmdirSync(state);
    expect(f.run('migrate', '--offline')).toContain('1 checked SQLite');
    expect(f.run('migrate', '--offline')).toContain('already active');
    expect(fs.readFileSync(resolveWstackPaths(f.options).projectMemory, 'utf8')).toBe('project');
    const reopened = new SessionCatalogStore(f.home);
    try {
      expect(reopened.databasePath).toBe(path.join(state, 'sessions', 'catalog.sqlite'));
      expect(reopened.sessionsDir).toBe(path.join(f.home, 'sessions'));
    } finally {
      reopened.close();
    }
  } finally {
    f.dispose();
  }
});

it('exports only encrypted allowlisted data and restores committed WAL rows, never uncommitted changes', () => {
  const f = fixture();
  const Database = loadDatabaseSync();
  fs.mkdirSync(path.join(f.local, 'memories'));
  const file = 'memories/sage.db';
  const db = new Database(path.join(f.local, file));
  try {
    db.exec(
      `PRAGMA journal_mode=WAL; CREATE TABLE memories(message TEXT); INSERT INTO memories VALUES('private row'); BEGIN IMMEDIATE; INSERT INTO memories VALUES('pending')`,
    );
    fs.writeFileSync(path.join(f.local, 'memories/server.json'), 'excluded');
    fs.writeFileSync(path.join(f.local, 'trust.json'), 'excluded');
    fs.mkdirSync(path.join(f.local, 'atlas'));
    fs.writeFileSync(path.join(f.local, 'atlas/ATLAS.md'), 'private atlas'.repeat(1400000));
    expect(() => f.run('export', f.root)).toThrow(/separate/);
    f.git('-C', f.repo, 'config', '--local', 'wrongstack.privateState', 'true');
    const snapshot = f.run('export', f.repo);
    for (const component of fs.readdirSync(snapshot)) {
      expect(fs.readFileSync(path.join(snapshot, component)).includes('private')).toBe(false);
    }
    const restored = path.join(f.dir, 'restored');
    const key = f.env.WRONGSTACK_STATE_KEY;
    f.env.WRONGSTACK_STATE_KEY = randomBytes(32).toString('hex');
    expect(() => f.run('restore', snapshot, restored)).toThrow(/authenticat/i);
    f.env.WRONGSTACK_STATE_KEY = key;
    expect(f.run('restore', snapshot, restored)).toContain('Restored 2 files');
    expect(fs.readFileSync(path.join(restored, 'atlas/ATLAS.md'), 'utf8')).toBe(
      'private atlas'.repeat(1400000),
    );
    expect(fs.existsSync(path.join(restored, 'memories/server.json'))).toBe(false);
    const copy = new Database(path.join(restored, file), { readOnly: true });
    try {
      expect(copy.prepare('SELECT message FROM memories').all()).toEqual([
        { message: 'private row' },
      ]);
    } finally {
      copy.close();
    }
    expect(() => f.run('restore', snapshot, restored)).toThrow(/EEXIST/);
    fs.appendFileSync(path.join(snapshot, '0-0.bin'), 'tampered');
    expect(() => f.run('restore', snapshot, path.join(f.dir, 'bad'))).toThrow(/authenticat/i);
    expect(fs.existsSync(path.join(f.dir, 'bad'))).toBe(false);
  } finally {
    db.close();
    f.dispose();
  }
});
