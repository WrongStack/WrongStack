import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { normalizeBoard } from '../../../kanban/src/board-normalize.js';
import { SqliteKanbanStorage } from '../../../kanban/src/server/sqlite-storage.js';
import { SqliteSageStore } from '../../../sage/src/sqlite-store.js';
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

const preload = fileURLToPath(new URL('./exchange-github-fixture.mjs', import.meta.url));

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
    pending: number;
    queued: boolean;
  };
  config: { intervalMinutes: number };
  save: () => void;
  env: { WRONGSTACK_EXCHANGE_KEY: string };
}

/**
 * Two independent devices (separate checkout directories, keys and replica
 * ids) sharing only a temporary bare private repository through the mocked
 * Git Data API preload below. Mirrors ADR-61e8d248 §6.
 */
async function isolated(test: (a: Machine, b: Machine, dir: string) => Promise<void> | void) {
  const dir = path.join(repo, '.temp_files', `exchange-record-${randomUUID()}`);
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
    domains: ['sage', 'kanban'],
    devices: Object.fromEntries(
      clients.map((c) => [c.id, { accountId: 10, publicKey: c.publicKey }]),
    ),
  };
  function machine(client: (typeof clients)[number]): Machine {
    const root = path.join(dir, client.id);
    const local = path.join(root, '.wrongstack');
    const globalRoot = path.join(dir, 'home');
    const { projectDir: home } = resolveWstackPaths({ projectRoot: root, globalRoot });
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
      const args = [
        '--import',
        preload,
        script,
        'exchange',
        mode,
        ...(arg ? [arg] : []),
      ];
      const output = spawnSync('node', args, {
        cwd: root,
        timeout: 30000,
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
    save();
    config.signature = run('authorize').signature;
    save();
    return { root, local, home, run, config, save, env };
  }
  fs.mkdirSync(dir, { recursive: true });
  try {
    execFileSync('git', ['init', '-q', '--bare', bare], { timeout: 5000 });
    const [first, second] = clients;
    if (!first || !second) throw new Error('Two machines required');
    await test(machine(first), machine(second), dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function enroll(a: Machine, b: Machine) {
  expect(a.run('once').status).toBe('unchanged');
  expect(b.run('once').status).toBe('unchanged');
}

async function withSage<T>(
  machine: Machine,
  fn: (store: SqliteSageStore) => Promise<T>,
): Promise<T> {
  const store = new SqliteSageStore({ projectRoot: machine.root });
  try {
    return await fn(store);
  } finally {
    await store.drainMutations().catch(() => undefined);
    store.close();
  }
}

async function withKanban<T>(
  machine: Machine,
  fn: (storage: SqliteKanbanStorage) => Promise<T>,
): Promise<T> {
  const storage = await SqliteKanbanStorage.open(machine.root);
  try {
    return await fn(storage);
  } finally {
    storage.close();
  }
}

function sageHead(machine: Machine, entity: string) {
  const db = new (loadDatabaseSync())(path.join(machine.local, 'memories', 'sage.db'));
  try {
    return db.prepare('SELECT state, heads FROM ps_heads WHERE entity=?').get(entity) as
      | { state: string; heads: string }
      | undefined;
  } finally {
    db.close();
  }
}

function sageOpCount(machine: Machine) {
  const db = new (loadDatabaseSync())(path.join(machine.local, 'memories', 'sage.db'));
  try {
    return Number((db.prepare('SELECT count(*) AS n FROM ps_ops').get() as { n: number }).n);
  } finally {
    db.close();
  }
}

const now = () => new Date().toISOString();
const deliveryBoard = () =>
  normalizeBoard({
    id: 'board-1',
    title: 'Delivery',
    kind: 'project',
    columns: [
      { id: 'c1', title: 'Todo', order: 0 },
      { id: 'c2', title: 'Done', order: 1 },
    ],
    tasks: [
      {
        id: 'task-1',
        title: 'First',
        columnId: 'c1',
        status: 'pending',
        priority: 'medium',
        order: 0,
        createdAt: now(),
        updatedAt: now(),
      },
    ],
    createdAt: now(),
    updatedAt: now(),
    version: 1,
  });

it(
  'replicates SAGE and Kanban record ops through the Git exchange and merges offline tag edits',
  async () => {
    await isolated(async (a, b) => {
      enroll(a, b);
      const memory = await withSage(a, (s) => s.rememberSage({ text: 'shared fact', scope: 'project' }));
      expect(a.run('once').status).toBe('published');
      expect(b.run('once').status).toBe('unchanged');
      expect((await withSage(b, (s) => s.getSage(memory.id)))?.text).toBe('shared fact');

      await withKanban(a, (storage) => storage.writeBoard(deliveryBoard()));
      expect(a.run('once').status).toBe('published');
      expect(b.run('once').status).toBe('unchanged');
      const board = await withKanban(b, (storage) => storage.readBoard('board-1'));
      expect(board?.title).toBe('Delivery');
      expect(board?.tasks.map((task) => task.title)).toEqual(['First']);

      await withSage(a, (s) => s.updateSage(memory.id, { tags: ['alpha'] }));
      await withSage(b, (s) => s.updateSage(memory.id, { tags: ['beta'] }));
      expect(a.run('once').status).toBe('published');
      expect(b.run('once').status).toBe('published');
      expect(a.run('once').status).toBe('unchanged');
      expect((await withSage(a, (s) => s.getSage(memory.id)))?.tags).toEqual(['alpha', 'beta']);
      expect((await withSage(b, (s) => s.getSage(memory.id)))?.tags).toEqual(['alpha', 'beta']);
      expect(sageHead(a, memory.id)?.state).toBe('applied');
    });
  },
  180000,
);

it(
  'applies reverse-order history trails and parks offline double-edits as the same conflict set',
  async () => {
    await isolated(async (a, b) => {
      enroll(a, b);
      const chain = await withSage(a, (s) => s.rememberSage({ text: 'chained fact', scope: 'project' }));
      expect(a.run('once').status).toBe('published');
      await withSage(a, (s) => s.updateSage(chain.id, { tags: ['alpha'] }));
      expect(a.run('once').status).toBe('published');
      await withSage(a, (s) => s.updateSage(chain.id, { tags: ['alpha', 'beta'] }));
      expect(a.run('once').status).toBe('published');
      // B never pulled between commits: it must read the trail backwards and
      // apply it in causal order (a child before its parent fails sequence).
      expect(b.run('once').status).toBe('unchanged');
      const arrived = await withSage(b, (s) => s.getSage(chain.id));
      expect(arrived?.text).toBe('chained fact');
      expect(arrived?.tags).toEqual(['alpha', 'beta']);

      const disputed = await withSage(a, (s) =>
        s.rememberSage({ text: 'base text', scope: 'project' }),
      );
      expect(a.run('once').status).toBe('published');
      expect(b.run('once').status).toBe('unchanged');
      await withSage(a, (s) => s.updateSage(disputed.id, { text: 'from a' }));
      await withSage(b, (s) => s.updateSage(disputed.id, { text: 'from b' }));
      expect(a.run('once').status).toBe('published');
      expect(b.run('once').status).toBe('published');
      expect(a.run('once').status).toBe('unchanged');

      const aHead = sageHead(a, disputed.id);
      const bHead = sageHead(b, disputed.id);
      expect(aHead?.state).toBe('conflict');
      expect(bHead?.state).toBe('conflict');
      const headsA = JSON.parse(aHead?.heads ?? '[]') as string[];
      const headsB = JSON.parse(bHead?.heads ?? '[]') as string[];
      expect([...headsA].sort()).toEqual([...headsB].sort());
      expect(headsA).toHaveLength(2);
      expect((await withSage(a, (s) => s.getSage(disputed.id)))?.text).toBe('from a');
      expect((await withSage(b, (s) => s.getSage(disputed.id)))?.text).toBe('from b');
    });
  },
  240000,
);

it(
  'preserves delete/edit content and records the same conflict set on both devices',
  async () => {
    await isolated(async (a, b) => {
      enroll(a, b);
      const victim = await withSage(a, (s) => s.rememberSage({ text: 'delete me', scope: 'project' }));
      expect(a.run('once').status).toBe('published');
      expect(b.run('once').status).toBe('unchanged');
      expect((await withSage(b, (s) => s.getSage(victim.id)))?.text).toBe('delete me');

      await withSage(a, (s) => s.hardDeleteSage(victim.id));
      await withSage(b, (s) => s.updateSage(victim.id, { text: 'edited on b' }));
      expect(a.run('once').status).toBe('published');
      expect(b.run('once').status).toBe('published');
      expect(a.run('once').status).toBe('unchanged');

      const aHead = sageHead(a, victim.id);
      const bHead = sageHead(b, victim.id);
      expect(aHead?.state).toBe('conflict');
      expect(bHead?.state).toBe('conflict');
      expect([...JSON.parse(aHead?.heads ?? '[]')].sort()).toEqual(
        [...JSON.parse(bHead?.heads ?? '[]')].sort(),
      );
      // hardDeleteSage is a soft delete; the tombstone row keeps status deleted.
      expect((await withSage(a, (s) => s.getSage(victim.id)))?.status).toBe('deleted');
      expect((await withSage(b, (s) => s.getSage(victim.id)))?.text).toBe('edited on b');
    });
  },
  180000,
);

it(
  'reconciles a lost push reply, retries a durable outbox after an offline crash and ignores redelivery',
  async () => {
    await isolated(async (a, b) => {
      enroll(a, b);
      const first = await withSage(a, (s) => s.rememberSage({ text: 'lost reply', scope: 'project' }));
      expect(() => a.run('once', 'lost')).toThrow();
      expect(a.run('inbox').queued).toBe(true);
      expect(a.run('once').status).toBe('confirmed');
      expect(b.run('once').status).toBe('unchanged');
      expect((await withSage(b, (s) => s.getSage(first.id)))?.text).toBe('lost reply');

      const second = await withSage(a, (s) =>
        s.rememberSage({ text: 'after crash', scope: 'project' }),
      );
      expect(() => a.run('once', 'offline')).toThrow(/transport/);
      expect(a.run('inbox').queued).toBe(true);
      expect(a.run('once').status).toBe('published');
      expect(b.run('once').status).toBe('unchanged');
      expect((await withSage(b, (s) => s.getSage(second.id)))?.text).toBe('after crash');

      const ops = sageOpCount(b);
      fs.rmSync(path.join(b.local, 'state/sync/exchange.bin'));
      expect(b.run('once').status).toBe('unchanged');
      expect(sageOpCount(b)).toBe(ops);
      expect((await withSage(b, (s) => s.getSage(first.id)))?.text).toBe('lost reply');
      expect((await withSage(b, (s) => s.getSage(second.id)))?.text).toBe('after crash');
    });
  },
  240000,
);

it(
  'gates incoming SAGE text changes behind local review until the owner resolves them',
  async () => {
    await isolated(async (a, b) => {
      enroll(a, b);
      const memory = await withSage(a, (s) =>
        s.rememberSage({ text: 'original text', scope: 'project' }),
      );
      expect(a.run('once').status).toBe('published');
      expect(b.run('once').status).toBe('unchanged');
      expect((await withSage(b, (s) => s.getSage(memory.id)))?.text).toBe('original text');

      await withSage(a, (s) => s.updateSage(memory.id, { text: 'revised text' }));
      expect(a.run('once').status).toBe('published');
      expect(b.run('once').status).toBe('unchanged');

      expect((await withSage(a, (s) => s.getSage(memory.id)))?.text).toBe('revised text');
      expect((await withSage(b, (s) => s.getSage(memory.id)))?.text).toBe('original text');
      expect(sageHead(b, memory.id)?.state).toBe('review');
    });
  },
  180000,
);

it(
  'rejects an old key, a wrong project and detects a remote rewind',
  async () => {
    await isolated(async (a, b) => {
      enroll(a, b);
      const memory = await withSage(a, (s) =>
        s.rememberSage({ text: 'bound record', scope: 'project' }),
      );
      expect(a.run('once').status).toBe('published');
      expect(b.run('once').status).toBe('unchanged');
      expect((await withSage(b, (s) => s.getSage(memory.id)))?.text).toBe('bound record');

      expect(() => b.run('once', 'rewind')).toThrow(/Rewind/);

      const metaPath = path.join(b.home, 'meta.json');
      const meta = fs.readFileSync(metaPath, 'utf8');
      fs.writeFileSync(metaPath, JSON.stringify({ root: b.root, projectId: 'other' }));
      expect(() => b.run('once')).toThrow(/identity/);
      fs.writeFileSync(metaPath, meta);

      const oldKey = b.env.WRONGSTACK_EXCHANGE_KEY;
      b.env.WRONGSTACK_EXCHANGE_KEY = randomBytes(32).toString('hex');
      expect(() => b.run('once')).toThrow(/key mismatch/);
      b.env.WRONGSTACK_EXCHANGE_KEY = oldKey;
    });
  },
  180000,
);
