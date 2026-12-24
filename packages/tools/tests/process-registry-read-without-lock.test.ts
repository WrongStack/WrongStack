import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const root = vi.hoisted(() => ({ dir: '' }));
vi.mock('@wrongstack/core/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@wrongstack/core/utils')>()),
  wstackGlobalRoot: () => root.dir,
}));

const { PersistentProcessRegistry } = await import('../src/process-registry-persistent.js');

beforeEach(async () => {
  root.dir = await fs.mkdtemp(path.join(os.tmpdir(), 'registry-read-'));
});
afterEach(async () => {
  await fs.rm(root.dir, { recursive: true, force: true, maxRetries: 5 });
});

it('answers kill checks while another process holds the write lock', async () => {
  // Every shell command with a kill word asks this, and a busy disk that kept
  // the lock past five seconds failed the command.
  const entry = {
    pid: 4242,
    name: 'wrongstack',
    command: 'wstack',
    startedAt: Date.now(),
    protected: true,
    instanceId: 'other',
    hostname: os.hostname(),
    lastHeartbeat: Date.now(),
  };
  await fs.writeFile(
    path.join(root.dir, 'process-registry.json'),
    JSON.stringify({
      version: 1,
      instances: [[`${os.hostname()}:4242`, entry]],
      protectedPatterns: [],
      lastCleanup: 0,
    }),
  );
  const registry = new PersistentProcessRegistry();
  try {
    const lock = (registry as unknown as { lockPath: string }).lockPath;
    await fs.writeFile(lock, `1:${os.hostname()}:abcd:${Date.now()}`);

    const startedAt = Date.now();
    expect(await registry.isProtectedPid(4242)).toBe(true);
    expect(await registry.getAllProtectedPids()).toContain(4242);
    expect((await registry.getGlobalStatus()).protectedCount).toBeGreaterThan(0);
    expect(Date.now() - startedAt).toBeLessThan(3_000);
  } finally {
    registry.stop();
  }
}, 30_000);
