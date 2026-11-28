/** Regression FIX20: mailbox check must not claim "(marked read)" when the
 * ack/receipt write failed. */
import { describe, expect, it } from 'vitest';
import { makeMailboxTool } from '../src/mailbox-tool.js';

const msg = {
  id: 'm1',
  from: 'peer',
  to: 'leader',
  type: 'message',
  subject: 's',
  body: 'b',
  priority: 'normal',
  timestamp: '2026-01-01T00:00:00.000Z',
  readBy: {},
  completed: false,
} as never;

function tool(ackImpl: () => Promise<unknown>) {
  const mb = {
    query: async () => [msg],
    ackMany: ackImpl,
    registerAgent: async () => {},
    heartbeat: async () => {},
  } as never;
  return makeMailboxTool({ resolveMailbox: () => mb, agentId: 'leader', sessionId: 's' });
}

const ctx = { meta: {}, messages: [] } as never;
const opts = { signal: new AbortController().signal };

describe('mailbox check ack failure', () => {
  it('reports the post-ack snapshot on success', async () => {
    await expect(
      tool(async () => [msg]).execute({ action: 'check' }, ctx, opts),
    ).resolves.toMatchObject({ ok: true });
  });

  it('propagates a failed ack instead of reporting a false success', async () => {
    await expect(
      tool(async () => {
        throw new Error('SQLITE_BUSY');
      }).execute({ action: 'check' }, ctx, opts),
    ).rejects.toThrow('SQLITE_BUSY');
  });
});
