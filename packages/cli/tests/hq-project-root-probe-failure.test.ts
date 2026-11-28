/** Regression FIX25: a swallowed session-registry probe must not be reported
 * as 'unknown' project resolution. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@wrongstack/core/storage', () => ({
  getSessionRegistry: () => ({
    get: async (
      _id: string,
      opts?: { onProjectFailure?: (s: string, p: string, e: unknown) => void },
    ) => {
      opts?.onProjectFailure?.('proj', 'probe', Object.assign(new Error('EIO'), { code: 'EIO' }));
      return null;
    },
    list: async () => [],
  }),
}));

const { resolveHqProjectRoot } = await import('../src/hq-server/project-root.js');

describe('HQ project resolution', () => {
  it('reports unavailable when the registry probe failed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(
        resolveHqProjectRoot('/tmp/global', { sessionId: 'session-1' }),
      ).resolves.toEqual({
        status: 'unavailable',
      });
    } finally {
      warn.mockRestore();
    }
  });
});
