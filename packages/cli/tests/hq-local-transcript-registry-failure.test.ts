/** Regression FIX28: a failed session-registry read must not masquerade as
 * "no local transcript" (null → silent fallback to the live ring). */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@wrongstack/core/storage', () => ({
  getSessionRegistry: () => ({
    get: async () => {
      throw new Error('SQLITE_BUSY');
    },
  }),
}));

const { readLocalSubagentTranscript } = await import('../src/hq-server/utils.js');

describe('local transcript registry failure', () => {
  it('propagates a registry failure instead of returning null', async () => {
    await expect(readLocalSubagentTranscript('s1', 'sub-1')).rejects.toThrow('SQLITE_BUSY');
  });
});
