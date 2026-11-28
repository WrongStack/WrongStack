/** Regression FIX29: a rejected registry.list() must resolve unavailable. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@wrongstack/core/storage', () => ({
  getSessionRegistry: () => ({
    get: async () => null,
    list: async () => {
      throw new Error('SQLITE_BUSY');
    },
  }),
}));

const { resolveHqProjectRoot } = await import('../src/hq-server/project-root.js');

describe('HQ project resolution with list failure', () => {
  it('reports unavailable instead of unknown', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(resolveHqProjectRoot('/tmp/global', { projectId: 'proj' })).resolves.toEqual({
        status: 'unavailable',
      });
    } finally {
      warn.mockRestore();
    }
  });
});
