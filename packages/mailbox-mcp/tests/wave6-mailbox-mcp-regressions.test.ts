import { describe, expect, it } from 'vitest';
import { createMailboxMcpToolHost } from '../src/adapter.js';

describe('Wave 6 mailbox-mcp regressions (F1056)', () => {
  it('F1056: throwing unsubscribe disposer does not leave mailbox_watch promise hung', async () => {
    let listener: ((ev: unknown) => void) | undefined;
    const emitter = {
      subscribe(fn: (ev: unknown) => void) {
        listener = fn;
        return () => {
          throw new Error('unsub failed');
        };
      },
    };
    const host = createMailboxMcpToolHost({} as never, emitter as never, { actor: 'a1' } as never);
    const ac = new AbortController();
    const pending = host.callTool('mailbox_watch', { timeoutMs: 100 }, { signal: ac.signal });
    listener?.({
      type: 'message.sent',
      id: 'e1',
      from: 'a2',
      to: 'a1',
      timestamp: '2026-01-01T00:00:00Z',
    });
    const winner = await Promise.race([
      pending.then(() => 'settled'),
      new Promise<string>((r) => setTimeout(() => r('hung'), 50)),
    ]);
    expect(winner).toBe('settled');
  });
});
