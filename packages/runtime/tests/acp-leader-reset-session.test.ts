import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bindAcpLeaderHost,
  deleteLeaderSession,
  readLeaderSession,
  resetAcpLeaderSession,
  trackAcpLeader,
  untrackAcpLeader,
  writeLeaderSession,
} from '../src/acp-leader.js';

const tempDirs: string[] = [];

function makeStateDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ws-acp-reset-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  bindAcpLeaderHost(undefined);
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('ACP leader session reset on /clear and delete', () => {
  it('deletes only the cleared session mapping from acp-leader-sessions.json', async () => {
    const stateDir = makeStateDir();
    await writeLeaderSession(stateDir, 'sess-1', {
      agentId: 'claude-code',
      agentSessionId: 'claude-old-1',
    });
    await writeLeaderSession(stateDir, 'sess-2', {
      agentId: 'claude-code',
      agentSessionId: 'claude-keep-2',
    });

    await deleteLeaderSession(stateDir, 'sess-1');

    expect(await readLeaderSession(stateDir, 'sess-1', 'claude-code')).toBeUndefined();
    expect(await readLeaderSession(stateDir, 'sess-2', 'claude-code')).toBe('claude-keep-2');
  });

  it('resetAcpLeaderSession tears down the live leader session and clears persisted resume state', async () => {
    const stateDir = makeStateDir();
    await writeLeaderSession(stateDir, 'sess-clear', {
      agentId: 'claude-code',
      agentSessionId: 'claude-stale',
    });

    bindAcpLeaderHost({
      events: {} as never,
      projectRoot: stateDir,
      stateDir,
      getConfig: () => ({}) as never,
      permission: () => ({}) as never,
      context: () => ({ meta: {} }) as never,
      listTools: () => [],
      getTool: () => undefined,
      runTool: async () => ({ content: '', isError: true }),
    });

    const resetSession = vi.fn(async () => {});
    const fakeLeader = { closeAll: vi.fn(async () => {}), resetSession };
    trackAcpLeader(fakeLeader);
    try {
      await resetAcpLeaderSession('sess-clear');
    } finally {
      untrackAcpLeader(fakeLeader);
    }

    expect(resetSession).toHaveBeenCalledWith('sess-clear');
    expect(await readLeaderSession(stateDir, 'sess-clear', 'claude-code')).toBeUndefined();
  });
});
