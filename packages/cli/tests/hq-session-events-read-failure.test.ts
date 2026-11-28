/** Regression FIX26: a failed registry read must not be a bare 404. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@wrongstack/core/storage', () => ({
  getSessionRegistry: () => ({
    get: async () => {
      throw new Error('SQLITE_BUSY');
    },
  }),
  DefaultSessionStore: class {
    async load() {
      return null;
    }
  },
}));

const { handleApiSessionEvents } = await import('../src/hq-server/routes/session-handlers.js');

describe('HQ session events read failure', () => {
  it('reports availability failure, not a missing session', async () => {
    const calls: Array<{ head: number; body: string }> = [];
    const res = {
      writeHead: (head: number) => calls.push({ head, body: '' }),
      end: (body: string) => {
        if (calls.length) calls[calls.length - 1]!.body = body;
      },
    } as never;
    const req = { url: '/api/sessions/session-1/events' } as never;
    await handleApiSessionEvents(req, res, ['x', 'session-1'] as RegExpMatchArray, new Map());
    expect(calls[0]?.head).toBe(503);
    expect(JSON.parse(calls[0]?.body ?? '{}')).toMatchObject({ error: 'Session data unavailable' });
  });
});
