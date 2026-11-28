/** Regression FIX24: GET /api/sessions must surface swallowed catalog probe
 * failures as diagnostics instead of a bare 200 [] ("no sessions"). */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@wrongstack/core/storage', () => ({
  getSessionRegistry: () => ({
    list: async (opts?: { onProjectFailure?: (s: string, p: string, e: unknown) => void }) => {
      opts?.onProjectFailure?.('proj', 'metadata', Object.assign(new Error('EIO'), { code: 'EIO' }));
      return [];
    },
  }),
}));

const { handleApiSessions } = await import('../src/server/http-server/api-handlers.js');

function fakeRes() {
  const calls: Array<{ head: number; body: string }> = [];
  return {
    calls,
    writeHead: (head: number) => calls.push({ head, body: '' }),
    end: (body: string) => { if (calls.length) calls[calls.length - 1]!.body = body; },
  } as never;
}

describe('sessions API registry failure visibility', () => {
  it('emits a diagnostic when the catalog swallowed a probe failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const res = fakeRes();
      await handleApiSessions(res, '/tmp/global');
      expect(warn.mock.calls.some((c) => String(c[0]).includes('session_registry_unavailable'))).toBe(true);
      expect((res as unknown as { calls: Array<{ head: number }> }).calls[0]?.head).toBe(200);
    } finally {
      warn.mockRestore();
    }
  });
});