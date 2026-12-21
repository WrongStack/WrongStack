import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { loadDatabaseSync } from '../../src/utils/sqlite-database.js';
import { resolveWstackPaths } from '../../src/utils/wstack-paths.js';

const repo = fileURLToPath(new URL('../../../../', import.meta.url));
const script = path.join(repo, 'scripts/project-state.mjs');
const projectId = 'proj_01ARZ3NDEKTSV4RRFFQ69G5FAV';
function device() {
  const pair = generateKeyPairSync('ed25519');
  return {
    publicKey: pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    signingKey: pair.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
  };
}

it('requires a separate trusted binding even for local exchange preview', () => {
  const env = { ...process.env };
  delete env.WRONGSTACK_EXCHANGE;
  const run = spawnSync('node', [script, 'exchange', 'preview'], {
    cwd: repo,
    env,
    encoding: 'utf8',
    timeout: 10000,
  });
  expect(run.status).toBe(1);
  expect(run.stderr).toContain('WRONGSTACK_EXCHANGE');
});

const preload = process.versions.bun
  ? fileURLToPath(new URL('./exchange-github-fixture.mjs', import.meta.url))
  : new URL('./exchange-github-fixture.mjs', import.meta.url).href;
interface Machine {
  root: string;
  local: string;
  home: string;
  run: (
    mode: string,
    fault?: string,
    arg?: string,
  ) => {
    status: string;
    changed: Record<string, number>;
    pending: number | Record<string, unknown>;
    queued: boolean;
    review: string;
  };
  config: { intervalMinutes: number };
  save: () => void;
  decision: (title: string) => void;
  env: { WRONGSTACK_EXCHANGE_KEY: string };
}
function isolated(test: (a: Machine, b: Machine, dir: string) => void) {
  const dir = path.join(repo, '.temp_files', `exchange-${randomUUID()}`);
  const bare = path.join(dir, 'private.git');
  const admin = device();
  const clients = [device(), device()].map((c) => ({ ...c, id: randomBytes(16).toString('hex') }));
  const key = randomBytes(32);
  const base = '1'.repeat(40);
  const policy = {
    version: 1,
    projectId,
    channel: randomBytes(16).toString('hex'),
    epoch: 1,
    base,
    repository: 'team/private',
    repositoryId: 42,
    keyHash: createHash('sha256').update(key).digest('hex'),
    // SAGE/Kanban are record-domain sync; ADR/Atlas stay whole filtered snapshots.
    domains: ['adr', 'atlas'],
    devices: Object.fromEntries(
      clients.map((c) => [c.id, { accountId: 10, publicKey: c.publicKey }]),
    ),
  };
  function machine(client: (typeof clients)[number]) {
    const root = path.join(dir, client.id);
    const local = path.join(root, '.wrongstack');
    const globalRoot = path.join(dir, 'home');
    const { projectDir: home, projectHash } = resolveWstackPaths({ projectRoot: root, globalRoot });
    const binding = path.join(dir, `${client.id}.json`);
    const config = {
      root,
      admin: admin.publicKey,
      enabled: true,
      accountId: 10,
      replicaId: client.id,
      trustedHead: base,
      policy,
      signature: '',
      intervalMinutes: 0,
    };
    const save = () => fs.writeFileSync(binding, JSON.stringify(config), { mode: 0o600 });
    for (const folder of [home, 'state/decisions', 'memories', 'kanbans'].map((s) =>
      path.isAbsolute(s) ? s : path.join(local, s),
    ))
      fs.mkdirSync(folder, { recursive: true });
    execFileSync('git', ['init', '-q', root], { timeout: 5000 });
    fs.writeFileSync(path.join(root, '.git', 'info', 'exclude'), '.wrongstack/\n');
    fs.writeFileSync(path.join(local, 'project.json'), JSON.stringify({ version: 1, projectId }));
    fs.writeFileSync(path.join(home, 'meta.json'), JSON.stringify({ root, projectId }));
    fs.writeFileSync(path.join(home, 'local-state-v1.json'), JSON.stringify({ root }));
    const env = {
      ...process.env,
      WRONGSTACK_HOME: globalRoot,
      WRONGSTACK_EXCHANGE: binding,
      WRONGSTACK_EXCHANGE_KEY: key.toString('hex'),
      WRONGSTACK_EXCHANGE_SIGNING: client.signingKey,
      WRONGSTACK_EXCHANGE_GITHUB: randomUUID(),
      EXCHANGE_TEST_BARE: bare,
    };
    function run(mode: string, fault = '', arg?: string) {
      const args =
        fault === 'watch'
          ? [fileURLToPath(new URL('./exchange-github-fixture.mjs', import.meta.url))]
          : ['--import', preload, script, 'exchange', mode, ...(arg ? [arg] : [])];
      const output = spawnSync('node', args, {
        cwd: root,
        timeout: 15000,
        encoding: 'utf8',
        env: {
          ...env,
          EXCHANGE_TEST_FAULT: fault,
          EXCHANGE_TEST_HOME: home,
          WRONGSTACK_EXCHANGE_ADMIN: mode === 'authorize' ? admin.signingKey : '',
        },
      });
      if (output.error) throw output.error;
      if (output.status !== 0) throw new Error(output.stderr);
      return JSON.parse(output.stdout.trim().split('\n')[0] ?? '');
    }
    function decision(title: string) {
      const content = {
        title,
        context: 'Context',
        decision: 'Use snapshots',
        alternatives: [],
        consequences: [],
        constraints: [],
        scope: [],
        revisitWhen: '',
      };
      const contentHash = createHash('sha256').update(JSON.stringify(content)).digest('hex');
      const db = new (loadDatabaseSync())(path.join(local, 'state/decisions/decisions.sqlite'));
      try {
        db.exec('PRAGMA busy_timeout=3000');
        db.exec(
          'CREATE TABLE IF NOT EXISTS architecture_decisions(id TEXT PRIMARY KEY, record_json TEXT)',
        );
        db.prepare('INSERT OR REPLACE INTO architecture_decisions VALUES(?,?)').run(
          'decision',
          JSON.stringify({
            ...content,
            id: 'decision',
            projectId: projectHash,
            status: 'accepted',
            contentHash,
          }),
        );
      } finally {
        db.close();
      }
    }
    save();
    config.signature = run('authorize').signature;
    save();
    return { root, local, home, run, config, save, decision, env };
  }
  fs.mkdirSync(dir, { recursive: true });
  try {
    execFileSync('git', ['init', '-q', '--bare', bare], { timeout: 5000 });
    const [first, second] = clients;
    if (!first || !second) throw new Error('Two machines required');
    test(machine(first), machine(second), dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

it(
  'recovers a lost reply once, delivers conflicting edits for review without applying them, and detects tampering and rollback',
  () =>
    isolated((a, b, dir) => {
      a.decision('desktop edit');
      b.decision('laptop edit');
      expect(a.run('preview').changed).toEqual({ adr: 1 });
      expect(fs.existsSync(path.join(a.local, 'state/sync'))).toBe(false);
      expect(() => a.run('once', 'lost')).toThrow();
      expect(a.run('inbox').queued).toBe(true);
      expect(a.run('once').status).toBe('confirmed');
      expect(() => b.run('once', 'tamper')).toThrow(/signature/);
      expect(b.run('once')).toMatchObject({ status: 'published', pending: 1 });
      const result = a.run('once');
      expect(result).toMatchObject({ status: 'unchanged', pending: 1 });
      expect(b.run('once')).toEqual(result);
      for (const [client, title] of [
        [a, 'laptop edit'],
        [b, 'desktop edit'],
      ] as const) {
        const names = Object.keys(client.run('inbox').pending);
        expect(names).toHaveLength(1);
        const name = names[0] ?? '';
        expect(fs.readFileSync(path.join(client.local, 'state/sync', name)).includes(title)).toBe(
          false,
        );
        const review = client.run('review', '', name);
        const packet = JSON.parse(fs.readFileSync(path.join(dir, review.review), 'utf8'));
        expect(packet.data.adr).toHaveLength(1);
        expect(packet.data.adr[0].content.proposal.title).toBe(title);
        client.run('ack', '', name);
        expect(client.run('once').pending).toBe(0);
      }
      expect(() => a.run('once', 'rewind')).toThrow(/Rewind/);
    }),
  60000,
);

it(
  'sends portable decision content without granting local authority',
  () =>
    isolated((a, b, dir) => {
      a.decision('Decision');
      expect(a.run('preview').changed).toEqual({ adr: 1 });
      expect(a.run('once').status).toBe('published');
      a.decision('Later');
      expect(a.run('preview').changed).toEqual({ adr: 1 });
      expect(b.run('once').pending).toBe(1);
      const [name] = Object.keys(b.run('inbox').pending);
      const review = b.run('review', '', name);
      const output = fs.readFileSync(path.join(dir, review.review), 'utf8');
      expect(output).not.toMatch(/accepted|private|mirror/);
      expect(JSON.parse(output).data).toMatchObject({
        adr: [{ content: { format: 'wrongstack-adr', proposal: { title: 'Decision' } } }],
      });
      expect(fs.existsSync(path.join(b.local, 'state/decisions/decisions.sqlite'))).toBe(false);
    }),
  30000,
);

it(
  'requires explicit scheduling, retries transient transport failures and cancels the next interval',
  () =>
    isolated((a) => {
      a.decision('scheduled');
      expect(() => a.run('watch')).toThrow(/intervalMinutes/);
      a.config.intervalMinutes = 5;
      a.save();
      expect(a.run('watch', 'watch').status).toBe('published');
      expect(a.run('once').status).toBe('unchanged');
    }),
  30000,
);

it(
  'does not send a stale snapshot after its source disappears, or share a dirty Atlas',
  () =>
    isolated((a, b) => {
      a.decision('temporary');
      expect(() => a.run('once', 'offline')).toThrow(/transport/);
      expect(a.run('inbox').queued).toBe(true);
      fs.renameSync(
        path.join(a.local, 'state/decisions'),
        path.join(a.local, 'state/decisions-unavailable'),
      );
      expect(a.run('once').status).toBe('unchanged');
      expect(a.run('inbox').queued).toBe(false);
      expect(b.run('once').pending).toBe(0);
      fs.mkdirSync(path.join(a.local, 'atlas'));
      fs.writeFileSync(path.join(a.local, 'atlas/atlas.json'), '{}');
      fs.writeFileSync(path.join(a.root, 'dirty.txt'), 'local only');
      expect(() => a.run('preview')).toThrow(/clean source tree/);
      fs.renameSync(path.join(a.home, 'local-state-v1.json'), path.join(a.home, 'inactive'));
      expect(() => a.run('once')).toThrow(/not active/);
    }),
  30000,
);

it(
  'blocks mismatched accounts, public remotes, private text, other roots and wrong keys',
  () =>
    isolated((a) => {
      a.decision('name@example.org');
      expect(() => a.run('preview')).toThrow(/Sensitive/);
      a.decision('safe');
      for (const fault of ['account', 'public'])
        expect(() => a.run('once', fault)).toThrow(/authorization/);
      a.env.WRONGSTACK_EXCHANGE_KEY = randomBytes(32).toString('hex');
      expect(() => a.run('once')).toThrow(/key mismatch/);
      fs.writeFileSync(
        path.join(a.home, 'meta.json'),
        JSON.stringify({ root: a.root, projectId: 'other' }),
      );
      expect(() => a.run('once')).toThrow(/identity/);
    }),
  30000,
);
