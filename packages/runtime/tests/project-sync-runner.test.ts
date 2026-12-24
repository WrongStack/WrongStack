import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { startProjectSyncRunner } from '../src/project-sync-runner.js';

const fixture = fileURLToPath(new URL('./fixtures/sync-child.mjs', import.meta.url));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Bounded poll so spawn/exit races assert on real state, not sleeps. */
async function until(check: () => Promise<boolean>, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await check()) return;
    if (Date.now() > deadline) throw new Error('condition not reached in time');
    await wait(50);
  }
}

interface Environment {
  binding: string;
  env: NodeJS.ProcessEnv;
  dispose(): Promise<void>;
}

async function environment(binding: Record<string, unknown>): Promise<Environment> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sync-runner-binding-'));
  const bindingPath = path.join(root, 'exchange-binding.json');
  await fs.writeFile(bindingPath, JSON.stringify(binding), 'utf8');
  return {
    binding: bindingPath,
    env: { ...process.env, WRONGSTACK_EXCHANGE: bindingPath },
    dispose: () => fs.rm(root, { recursive: true, force: true }),
  };
}

const enabledBinding = (root: string) => ({
  enabled: true,
  autoStart: true,
  root,
  replicaId: 'a'.repeat(32),
});

const lockPath = (root: string) =>
  path.join(root, '.wrongstack', 'state', 'sync', 'runner.lock');
const statusPath = (root: string) =>
  path.join(root, '.wrongstack', 'state', 'sync', 'runner-status.json');

const owned: Array<ReturnType<typeof setTimeout>> = [];
afterEach(() => {
  for (const timer of owned.splice(0)) clearTimeout(timer);
});

describe('project sync runner ownership', () => {
  it('requires an absolute binding path, explicit opt-in and a matching root', async () => {
    const missing = await startProjectSyncRunner({ projectRoot: 'D:\\x', env: {} });
    expect(missing).toBeUndefined();

    const relative = await startProjectSyncRunner({
      projectRoot: 'D:\\x',
      env: { WRONGSTACK_EXCHANGE: 'relative.json' },
    });
    expect(relative).toBeUndefined();

    const off = await environment({ enabled: true, autoStart: false, root: 'D:\\x' });
    try {
      expect(
        await startProjectSyncRunner({ projectRoot: 'D:\\x', env: off.env, scriptPath: fixture }),
      ).toBeUndefined();
    } finally {
      await off.dispose();
    }

    const foreignRoot = await environment(enabledBinding('D:\\other'));
    try {
      expect(
        await startProjectSyncRunner({
          projectRoot: 'D:\\x',
          env: foreignRoot.env,
          scriptPath: fixture,
        }),
      ).toBeUndefined();
    } finally {
      await foreignRoot.dispose();
    }
  });

  it('starts one owned child, skips a second live owner and stops cleanly', async () => {
    // A fresh project root per test: the binding root must match it exactly.
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sync-runner-own-'));
    try {
      const env0 = await environment(enabledBinding(root));
      const first = await startProjectSyncRunner({
        projectRoot: root,
        env: env0.env,
        scriptPath: fixture,
        now: () => new Date(0),
      });
      expect(first?.owned).toBe(true);
      await until(async () => {
        const lock = await fs.readFile(lockPath(root), 'utf8').catch(() => '');
        return lock.includes('"pid":');
      });

      const second = await startProjectSyncRunner({
        projectRoot: root,
        env: env0.env,
        scriptPath: fixture,
      });
      expect(second).toBeUndefined();

      const status = JSON.parse(await fs.readFile(statusPath(root), 'utf8')) as {
        running: boolean;
        pid: number;
        startedAt: string;
      };
      expect(status.running).toBe(true);
      expect(status.startedAt).toBe('1970-01-01T00:00:00.000Z');
      expect(typeof status.pid).toBe('number');

      first?.stop();
      await until(
        async () =>
          (await fs.readFile(lockPath(root), 'utf8').catch(() => 'gone')) === 'gone',
      );
      await until(
        async () =>
          (await fs.readFile(statusPath(root), 'utf8').catch(() => 'gone')) === 'gone',
      );
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('takes over a lock whose owner is dead and refuses a forged live pid', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sync-runner-lock-'));
    try {
      const env0 = await environment(enabledBinding(root));
      const dir = path.join(root, '.wrongstack', 'state', 'sync');
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      // A stale lock from a pid that no longer exists must be taken over.
      await fs.writeFile(lockPath(root), JSON.stringify({ pid: 2147483000 }), 'utf8');
      // So must the status the dead owner left behind (F3404).
      await fs.writeFile(
        statusPath(root),
        JSON.stringify({ running: true, pid: 2147483000, startedAt: 'long ago' }),
        'utf8',
      );
      const first = await startProjectSyncRunner({
        projectRoot: root,
        env: env0.env,
        scriptPath: fixture,
        now: () => new Date(0),
      });
      expect(first?.owned).toBe(true);
      expect(JSON.parse(await fs.readFile(statusPath(root), 'utf8'))).toMatchObject({
        running: true,
        startedAt: '1970-01-01T00:00:00.000Z',
      });
      first?.stop();
      // stop() releases the lock asynchronously; wait for it before staging
      // the live-owner lock, or the async unlink would delete the guard's lock.
      await until(
        async () => (await fs.readFile(lockPath(root), 'utf8').catch(() => 'gone')) === 'gone',
      );

      // A live foreign pid must not be disturbed.
      const guard = spawn(process.execPath, ['-e', 'setInterval(() => {}, 10000)'], {
        stdio: 'ignore',
      });
      owned.push(setTimeout(() => guard.kill(), 15000));
      await until(async () => {
        try {
          process.kill(guard.pid!, 0);
          return true;
        } catch {
          return false;
        }
      });
      await fs.writeFile(lockPath(root), JSON.stringify({ pid: guard.pid }), 'utf8');
      const refused = await startProjectSyncRunner({
        projectRoot: root,
        env: env0.env,
        scriptPath: fixture,
      });
      expect(refused).toBeUndefined();
      expect(
        (await fs.readFile(lockPath(root), 'utf8')).includes(String(guard.pid)),
      ).toBe(true);
      guard.kill();
      await until(async () => {
        try {
          if (guard.pid) process.kill(guard.pid, 0);
          return false;
        } catch {
          return true;
        }
      });
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
