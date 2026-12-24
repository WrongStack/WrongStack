import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Logger } from '@wrongstack/contracts/types';
import { withFileLock } from '@wrongstack/core/utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MCPTaskContext } from '../src/task-identity.js';
import { MCPTaskJournal } from '../src/task-journal.js';
import { MCPTaskRecovery } from '../src/task-recovery.js';

const dirs: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true });
});
async function tempDir() {
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'mcp-idle-read-'));
  dirs.push(dir);
  return dir;
}
const owner = { sessionId: 'session', agentId: 'leader' };
const task = {
  taskId: 'task',
  status: 'working' as const,
  createdAt: '2026-10-22T12:00:00Z',
  lastUpdatedAt: '2026-10-22T12:00:00Z',
  ttlMs: null,
};

describe('asking for MCP task receipts every few seconds (F3408)', () => {
  it('touches nothing on disk when there is no journal', async () => {
    const directory = path.join(await tempDir(), 'mcp-tasks');
    expect(await new MCPTaskJournal(directory).list(owner)).toEqual([]);
    await expect(fs.stat(directory)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('answers while another process holds the lock', async () => {
    const directory = await tempDir();
    const journal = new MCPTaskJournal(directory);
    await journal.create(owner, 'server', 'build', 'a'.repeat(64), task, randomUUID());
    await withFileLock(path.join(directory, 'journal.json'), async () => {
      const receipts = await Promise.race([
        journal.list(owner),
        new Promise((resolve) => setTimeout(() => resolve('waited for the lock'), 1_000)),
      ]);
      expect(receipts).toMatchObject([{ taskId: 'task' }]);
    });
  });

  it('reports an unreadable journal once, with its cause', async () => {
    const directory = await tempDir();
    await fs.writeFile(path.join(directory, 'journal.json'), '{"version":2}');
    const warn = vi.fn();
    const recovery = new MCPTaskRecovery(directory, {
      withClient: async () => {
        throw new Error('not used');
      },
      log: { warn } as unknown as Logger,
    });
    const context = {
      agentId: owner.agentId,
      session: { id: owner.sessionId },
      signal: new AbortController().signal,
      messages: [],
    } as unknown as MCPTaskContext;
    try {
      // Every provider change asks at once, like a tick of the timer.
      for (let i = 0; i < 3; i++) {
        recovery.setContextProvider(() => context);
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      expect(warn.mock.calls).toEqual([
        ['MCP task recovery journal is unavailable: Invalid MCP task journal'],
      ]);
    } finally {
      recovery.dispose();
    }
  });
});
