/** Regression FIX19: a swallowed session-catalog probe must not masquerade as
 * a plain "Session not found" on GET /api/sessions/:id/agents. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@wrongstack/core/storage', () => ({
  getSessionRegistry: () => ({
    get: async (_id: string, opts?: { onProjectFailure?: (s: string, p: string, e: unknown) => void }) => {
      opts?.onProjectFailure?.('proj', 'probe', Object.assign(new Error('EIO'), { code: 'EIO' }));
      return undefined;
    },
  }),
}));

const { handleApiSessionAgents } = await import(
  '../src/server/http-server/api-handlers.js'
);

function fakeRes() {
  const calls: Array<{ head: number; body: string }> = [];
  return {
    calls,
    writeHead: (head: number) => calls.push({ head, body: '' }),
    end: (body: string) => {
      if (calls.length) calls[calls.length - 1]!.body = body;
    },
  } as never;
}

describe('session-agents API registry failure visibility', () => {
  it('names swallowed registry failures in the 404 body', async () => {
    const res = fakeRes();
    await handleApiSessionAgents(res, '/tmp/global', 'session-1');
    const calls = (res as unknown as { calls: Array<{ head: number; body: string }> }).calls;
    expect(calls[0]?.head).toBe(404);
    expect(JSON.parse(calls[0]?.body ?? '{}')).toMatchObject({
      error: 'Session not found',
      registryFailures: [expect.stringContaining('probe/EIO')],
    });
  });
});