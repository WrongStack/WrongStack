import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { diagnoseSessions, repairSessionSummaries } from '../../src/storage/session-doctor.js';

describe('session-doctor pre-aborted signal regressions', () => {
  it('rejects diagnoseSessions immediately on pre-aborted signal even on empty dir', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'doctor-preabort-'));
    try {
      const ac = new AbortController();
      ac.abort(new Error('cancelled'));
      const onProgress = vi.fn();
      await expect(
        diagnoseSessions({ sessionsDir: tmpDir, signal: ac.signal, onProgress }),
      ).rejects.toThrow('cancelled');
      expect(onProgress).not.toHaveBeenCalled();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects repairSessionSummaries immediately on pre-aborted signal even with 0 targets', async () => {
    const ac = new AbortController();
    ac.abort(new Error('cancelled'));
    const onProgress = vi.fn();
    await expect(
      repairSessionSummaries({
        report: {
          sessionsDir: '/tmp/empty',
          totals: { sessions: 0, bytes: 0, snapshotBytes: 0, unparsableLines: 0 },
          byCode: {},
          sessions: [],
          unreadable: [],
        },
        signal: ac.signal,
        onProgress,
      }),
    ).rejects.toThrow('cancelled');
    expect(onProgress).not.toHaveBeenCalled();
  });
});
