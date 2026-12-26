import { describe, expect, it, vi } from 'vitest';
import { getRecentActivity } from '../src/agent-helpers.js';

const mockUnlockFile = vi.fn<() => Promise<{ ok: boolean }>>();
const mockLockFile = vi.fn<() => Promise<{ ok: boolean }>>();
const mockGetFileHealth = vi.fn<() => Promise<{ lock_owner?: string }>>();

vi.mock('../src/gate.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/gate.js')>();
  return {
    ...actual,
    getWrongTrace: async () => ({
      isAvailable: true,
      lockFile: mockLockFile,
      unlockFile: mockUnlockFile,
      getFileHealth: mockGetFileHealth,
    }),
    preflightFileEdit: async () => ({ kind: 'allow' }),
  };
});

describe('wrongtrace edge cases', () => {
  it('preserves recent_collisions metadata in getFrictionMatrix when edges is absent', async () => {
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === '/api/health') {
          return Response.json({ ok: true, socket_path: '' });
        }
        if (url.pathname === '/api/metrics/friction') {
          return Response.json({
            recent_collisions: [
              {
                event_id: 'ev1',
                file_path: 'src/app.ts',
                author_model: 'model-a',
                overwriter_model: 'model-b',
                overwriter_time: '2026-08-24T12:00:00Z',
              },
            ],
            total_collisions: 1,
          });
        }
        return Response.json([]);
      },
    });
    try {
      const { createWrongTraceClient } = await import('../src/client.js');
      const client = await createWrongTraceClient({ baseUrl: server.url.origin });
      const activity = await getRecentActivity(client, 'src/app.ts', 10);
      expect(activity.length).toBeGreaterThanOrEqual(1);
    } finally {
      server.stop(true);
    }
  });

  it('bumps path epoch after confirmed unlock so stale raced postToolUse skips unlock', async () => {
    let releaseHealth!: (v: { lock_owner: string }) => void;
    let lockCalls = 0;
    mockLockFile.mockImplementation(async () => {
      lockCalls++;
      return { ok: lockCalls === 1 };
    });
    mockUnlockFile.mockResolvedValue({ ok: true });
    mockGetFileHealth.mockImplementation(
      () =>
        new Promise((resolve) => {
          releaseHealth = resolve;
        }),
    );

    const { createWrongTraceHookPair } = await import('../src/hooks.js');
    const pair = createWrongTraceHookPair(() => 's1', { cwd: process.cwd() });

    // Edit 1 acquires the lock (ok: true); Edit 2 races on the same path & owner (ok: false).
    await pair.preToolUse({ toolName: 'edit', toolInput: { path: 'src/a.ts' }, sessionId: 's1' });
    await pair.preToolUse({ toolName: 'edit', toolInput: { path: 'src/a.ts' }, sessionId: 's1' });

    // Edit 1 finishes first (count 2 -> 1, no unlock); Edit 2 finishes next (count 1 -> 0,
    // wasRaced=true so it awaits getFileHealth).
    await pair.postToolUse({ toolName: 'edit', toolInput: { path: 'src/a.ts' }, sessionId: 's1' });
    const racedPost = pair.postToolUse({
      toolName: 'edit',
      toolInput: { path: 'src/a.ts' },
      sessionId: 's1',
    });

    // While racedPost is stalled in getFileHealth, Edit 3 acquires and releases the lock.
    // Release bumps pathEpoch, so stale racedPost must NOT issue a second unlock.
    mockLockFile.mockResolvedValueOnce({ ok: true });
    await pair.preToolUse({ toolName: 'edit', toolInput: { path: 'src/a.ts' }, sessionId: 's1' });
    await pair.postToolUse({ toolName: 'edit', toolInput: { path: 'src/a.ts' }, sessionId: 's1' });
    expect(mockUnlockFile).toHaveBeenCalledTimes(1);

    releaseHealth({ lock_owner: 'wrongstack:s1' });
    await racedPost;
    expect(mockUnlockFile).toHaveBeenCalledTimes(1);
  });
});
