import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { loadRuntimeDatabaseSync, resolveWstackPaths } from '@wrongstack/persistence';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const entry = new URL('../src/index.ts', import.meta.url).href;
const id = '2026-12-18/sess_01JX2S9V7T5M6N7P8Q9R0STXVW';
const marker = 'PRIVATE_FIXTURE_ONLY';
let root: string;
let home: string;
let cwd: string;
let project: string;

function put(file: string, text: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}
function snapshot() {
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .sort()
    .map((name) => {
      const file = path.join(root, name);
      const stat = statSync(file);
      return [
        name,
        stat.mtimeMs,
        stat.isFile() ? createHash('sha256').update(readFileSync(file)).digest('hex') : null,
      ];
    });
}
function invoke(session = id, args = ['chronicle', 'evidence', session], denied?: string) {
  const shim = path.join(root, 'cli.ts');
  put(shim, `import {main,runCliProcess} from ${JSON.stringify(entry)};runCliProcess(main);`);
  const before = snapshot();
  const result = spawnSync(
    'bun',
    [
      '--preload',
      path.join(root, 'guard.js'),
      process.env['EA01_BUILT'] === '1'
        ? fileURLToPath(new URL('../../../apps/wrongstack/dist/index.js', import.meta.url))
        : shim,
      ...args,
    ],
    {
      cwd,
      encoding: 'utf8',
      timeout: 10000,
      env: {
        PATH: process.env['PATH'],
        SystemRoot: process.env['SystemRoot'],
        HOME: root,
        USERPROFILE: root,
        WRONGSTACK_HOME: home,
        EA01_DENIED: denied,
        BUN_INSTALL_AUTO: 'disable',
        BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0',
      },
    },
  );
  expect(result.error).toBeUndefined();
  expect(result.stdout + result.stderr).not.toContain(marker);
  expect(result.stderr).toBe('');
  expect(snapshot()).toEqual(before);
  return result;
}
function report(session = id) {
  const result = invoke(session);
  expect(result.status).toBe(0);
  return JSON.parse(result.stdout);
}
function database(name: string, sql: string) {
  const Database = loadRuntimeDatabaseSync();
  const db = new Database(path.join(project, 'chronicle', name));
  try {
    db.exec(sql);
  } finally {
    db.close();
  }
}

beforeEach(() => {
  const tmp = fileURLToPath(new URL('../../../.temp_files/', import.meta.url));
  mkdirSync(tmp, { recursive: true });
  root = mkdtempSync(path.join(tmp, 'ea01-'));
  cwd = path.join(root, 'local çalışma');
  home = path.join(root, 'state');
  mkdirSync(cwd);
  project = resolveWstackPaths({ projectRoot: cwd, globalRoot: home }).projectDir;
  mkdirSync(path.join(project, 'chronicle'), { recursive: true });
  put(
    path.join(project, 'sessions', id + '.jsonl'),
    [
      JSON.stringify({ type: 'session_start', id }),
      JSON.stringify({ type: 'llm_response', text: marker }),
    ].join('\n'),
  );
  put(
    path.join(root, 'guard.js'),
    `import fs from 'node:fs';import net from 'node:net';import cp from 'node:child_process';
    const deny=()=>{process.stderr.write('unexpected side effect');process.exit(91)};
    import path from 'node:path';
    const forbidden=['automation','projects/other'].map(p=>path.resolve(process.env.WRONGSTACK_HOME,p));
    for(const obj of [fs,fs.promises]){
      for(const key of ['open','openSync','readFile','readFileSync','lstat','lstatSync','readdir','readdirSync']){
        const original=obj[key];if(!original)continue;
        obj[key]=(p,...args)=>{
          if(typeof p==='string' && forbidden.some(dir=>path.resolve(p)===dir||path.resolve(p).startsWith(dir+path.sep)))deny();
          if(process.env.EA01_DENIED && p===process.env.EA01_DENIED && key===(path.basename(p)==='.git'?'lstatSync':'openSync'))throw Object.assign(new Error('PRIVATE_FIXTURE_ONLY'),{code:'EACCES'});
          return original(p,...args);
        };
      }
      for(const key of Object.keys(obj))if(/^(write|append|mkdir|rename|unlink|rm|truncate|chmod|createWriteStream)/.test(key))obj[key]=deny;
      for(const key of ['open','openSync'])if(obj[key]){const original=obj[key];obj[key]=(p,f,...args)=>{if(f!==undefined&&f!=='r'&&f!==0)deny();return original(p,f,...args)}}
    }
    for(const key of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork'])cp[key]=deny;
    net.Socket.prototype.connect=deny;globalThis.fetch=deny;Bun.spawn=deny;Bun.spawnSync=deny;Bun.write=deny;`,
  );
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('chronicle evidence CLI', () => {
  it('links only exact session evidence and leaves checkpointed WAL files unchanged', () => {
    database(
      'metrics.db',
      `PRAGMA journal_mode=WAL; PRAGMA user_version=6; CREATE TABLE task_outcomes(session_id TEXT); INSERT INTO task_outcomes VALUES ('${id}'); CREATE TABLE file_lineage(session_id TEXT); CREATE TABLE provider_daily(day TEXT)`,
    );
    database(
      'chronicle.sqlite',
      `PRAGMA user_version=3; CREATE TABLE events(session_id TEXT); INSERT INTO events VALUES ('${id}')`,
    );
    put(
      path.join(home, 'automation/jobs.json'),
      JSON.stringify({
        version: 1,
        runs: [{ job: { projectRoot: cwd }, result: { sessionId: 'other', text: marker } }],
      }),
    );
    const first = report();
    expect(first).toMatchObject({
      session: { linkage: 'linked' },
      provider: { linkage: 'linked' },
      journal: { version: 3, linkage: 'linked' },
      tasks: { version: 6, linkage: 'linked' },
      automation: { linkage: 'unlinked' },
    });
    expect(report()).toEqual(first);
  });
  it('rejects options before, inside and after the command without booting', () => {
    for (const args of [
      ['--ascii', 'chronicle', 'evidence', id],
      ['chronicle', '--ascii', 'evidence', id],
      ['chronicle', 'evidence', id, '--ascii'],
      ['--profile', 'example', 'chronicle', 'evidence', id],
    ]) {
      expect(invoke(id, args).status).toBe(2);
    }
  });
  it('isolates an incompatible task table from readable file and aggregate evidence', () => {
    database(
      'metrics.db',
      "PRAGMA user_version=6; CREATE TABLE task_outcomes(task_id TEXT); CREATE TABLE file_lineage(session_id TEXT); INSERT INTO file_lineage VALUES ('" +
        id +
        "'); CREATE TABLE provider_daily(day TEXT)",
    );
    expect(report()).toMatchObject({
      tasks: { availability: 'unavailable', reason: 'table-unavailable' },
      files: { linkage: 'linked' },
      daily: { availability: 'available' },
    });
  });
  it('reads a compressed flat resumed session without printing payloads', () => {
    const legacy = 'legacy-session_01';
    writeFileSync(
      path.join(project, 'sessions', legacy + '.jsonl.gz'),
      gzipSync(
        [
          JSON.stringify({ type: 'session_resumed', id: legacy }),
          JSON.stringify({ type: 'llm_response', text: marker }),
        ].join('\n'),
      ),
    );
    expect(report(legacy)).toMatchObject({
      session: { linkage: 'linked' },
      provider: { linkage: 'linked' },
    });
  });
  it('declines malformed or identity-free transcripts and unreadable database paths', () => {
    mkdirSync(path.join(project, 'chronicle', 'metrics.db'));
    for (const body of [
      '{',
      JSON.stringify({ type: 'llm_response', text: marker }),
      JSON.stringify({ type: 'session_start', id: 'other' }),
    ]) {
      put(path.join(project, 'sessions/broken.jsonl'), body);
      expect(report('broken')).toMatchObject({
        session: { availability: 'unavailable' },
        provider: { linkage: 'unlinked' },
        tasks: { availability: 'unavailable' },
      });
    }
  });
  it('keeps session evidence when a database open is denied', () => {
    database('chronicle.sqlite', 'PRAGMA user_version=3; CREATE TABLE events(session_id TEXT)');
    expect(report().journal.availability).toBe('available');
    const result = invoke(id, undefined, path.join(project, 'chronicle', 'chronicle.sqlite'));
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      session: { linkage: 'linked' },
      journal: { reason: 'snapshot-unavailable' },
    });
  });
  it('does not probe SQLite sidecars through a redirected Chronicle directory', () => {
    const other = path.join(home, 'projects/other/chronicle');
    put(path.join(other, 'chronicle.sqlite-wal'), marker);
    put(path.join(other, 'metrics.db-journal'), marker);
    const directory = path.join(project, 'chronicle');
    rmSync(directory, { recursive: true });
    symlinkSync(other, directory, process.platform === 'win32' ? 'junction' : 'dir');
    expect(report()).toMatchObject({
      session: { linkage: 'linked' },
      journal: { availability: 'unavailable', reason: 'snapshot-unavailable' },
      tasks: { availability: 'unavailable', reason: 'snapshot-unavailable' },
    });
  });
  it('does not follow a redirected date shard', () => {
    const other = path.join(home, 'projects/other');
    const redirected = '2025-01-01/foreign';
    put(
      path.join(other, 'foreign.jsonl'),
      JSON.stringify({ type: 'session_start', id: redirected }),
    );
    symlinkSync(
      other,
      path.join(project, 'sessions/2025-01-01'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    expect(report(redirected).session.availability).toBe('unavailable');
  });
  it('preserves the rest of the report when Git metadata is inaccessible', () => {
    const git = path.join(cwd, '.git');
    mkdirSync(git);
    const baseline = report();
    expect(baseline.repository.availability).toBe('available');
    const result = invoke(id, undefined, git);
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      ...baseline,
      repository: {
        availability: 'unavailable',
        linkage: 'unlinked',
        version: null,
        reason: 'git-marker-unreadable',
      },
    });
  });
  it('keeps session usage unknown when only daily totals remain', () => {
    rmSync(path.join(project, 'sessions', id + '.jsonl'));
    database(
      'metrics.db',
      `PRAGMA user_version=6;
       CREATE TABLE provider_daily(day TEXT, input_tokens INTEGER);
       INSERT INTO provider_daily VALUES ('2026-12-18', 1200)`,
    );
    expect(report()).toMatchObject({
      session: { availability: 'unavailable', linkage: 'unlinked' },
      provider: { availability: 'unavailable', linkage: 'unlinked' },
      daily: { availability: 'available', linkage: 'unlinked', reason: 'aggregate-only' },
    });
  });
  it('reports absent sources in a legacy non-Git project', () => {
    const legacy = 'sess_01JX2S9V7T5M6N7P8Q9R0STXVW';
    put(
      path.join(project, 'sessions', legacy + '.jsonl'),
      JSON.stringify({
        type: 'session_start',
        id: legacy,
        ts: '2025-01-01T00:00:00Z',
        model: marker,
      }),
    );
    expect(report(legacy)).toMatchObject({
      session: { linkage: 'linked' },
      repository: { availability: 'unavailable' },
      journal: { availability: 'unavailable' },
      provider: { availability: 'unavailable' },
    });
  });
  it('does not migrate newer schemas or read unstable snapshots', () => {
    database('metrics.db', 'PRAGMA user_version=99');
    put(path.join(project, 'chronicle/chronicle.sqlite-wal'), marker);
    expect(report()).toMatchObject({
      tasks: { version: 99, availability: 'unsupported' },
      journal: { availability: 'unavailable' },
    });
  });
  it('rejects path input and ignores a matching suffix in another project', () => {
    put(path.join(home, 'projects/other/sessions/absent.jsonl'), marker);
    expect(report('absent').session.availability).toBe('unavailable');
    expect(invoke('../other').status).toBe(2);
  });
  it('does not credit a matching worker ID, plan or old CI result to the host session', () => {
    put(
      path.join(home, 'automation/jobs.json'),
      JSON.stringify({
        version: 1,
        runs: [{ id: 'A', job: { projectRoot: cwd }, result: { sessionId: id } }],
      }),
    );
    put(
      path.join(home, 'automation/runs/A/pull-request.json'),
      JSON.stringify({ plan: { repository: marker } }),
    );
    put(
      path.join(home, 'automation/runs/A/ci.json'),
      JSON.stringify({ commit: 'H1', status: 'passed' }),
    );
    expect(report()).toMatchObject({
      automation: {
        availability: 'unavailable',
        linkage: 'unlinked',
        reason: 'no-project-scoped-state',
      },
      publication: { linkage: 'unlinked' },
      ci: { linkage: 'unlinked' },
    });
  });
});
