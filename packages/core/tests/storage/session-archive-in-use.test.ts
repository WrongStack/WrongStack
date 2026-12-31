import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { DefaultSessionStore } from '../../src/storage/index.js';

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-archive-in-use-'));
  for (const id of ['busy', 'idle']) {
    await fs.writeFile(
      path.join(dir, `${id}.jsonl`),
      `${JSON.stringify({ type: 'session_start', ts: '2026-01-01T00:00:00.000Z', id })}\n`,
    );
  }
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const policy = { hotKeepSessions: 0, archiveAfterDays: 0, backfill: true };

it('counts a session another process has open as skipped, not failed', async () => {
  const store = new DefaultSessionStore({
    dir,
    // The wording the runtime's guard answers with (runtime/src/container.ts).
    isSessionInUse: async (id) => (id === 'busy' ? 'active in demo (PID 42)' : null),
  });
  const result = await store.archiveIdle(policy);
  expect(result).toMatchObject({ archived: 1, skipped: 1, failed: 0 });
  expect(result.results.find((row) => row.id === 'busy')?.reason).toContain('demo (PID 42)');
});

it('counts a real failure even when its message contains the word live', async () => {
  const store = new DefaultSessionStore({
    dir,
    isSessionInUse: async (id) => {
      if (id === 'busy') throw new Error("EPERM: open 'C:\\Users\\oliver\\busy.jsonl'");
      return null;
    },
  });
  expect(await store.archiveIdle(policy)).toMatchObject({ archived: 1, failed: 1 });
});
