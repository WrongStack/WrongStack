import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { createMailboxMcpToolHost } from '../src/adapter.js';
import { parseArgs } from '../src/main.js';
import { credentialOptions } from '../src/tool-arg-parsing.js';

describe('mailbox-mcp sparse input, session events and port', () => {
  it('rejects sparse messageIds array in ack_many', async () => {
    const emitter = new EventEmitter();
    const mailbox = {
      query: async () => [],
      ackMany: async () => [],
    };
    const host = createMailboxMcpToolHost(mailbox as never, emitter as never, {
      writable: true,
      actor: 'agent-1',
    });
    const ids: unknown[] = [];
    ids[0] = 'msg-1';
    ids.length = 2;
    const res = await host.callTool('mailbox_manage', { action: 'ack_many', messageIds: ids });
    expect(res.isError).toBe(true);
  });

  it('rejects sparse capabilities array in credentialOptions', () => {
    const caps: unknown[] = [];
    caps[0] = 'mail.read.self';
    caps.length = 2;
    expect(() => credentialOptions({ projectId: 'p1', capabilities: caps }, true)).toThrow();
  });

  it('matches normalized @session:<id> events when sessionId has backslashes', async () => {
    let listener: ((event: Record<string, unknown>) => void) | undefined;
    const emitter = {
      subscribe(cb: (event: Record<string, unknown>) => void) {
        listener = cb;
        return () => {
          listener = undefined;
        };
      },
    };
    const host = createMailboxMcpToolHost({} as never, emitter as never, {
      actor: 'agent-1',
      sessionId: 'dir\\sub',
    });
    const watch = host.callTool('mailbox_watch', { eventType: 'message.sent', timeoutMs: 250 });
    queueMicrotask(() => {
      listener?.({
        type: 'message.sent',
        messageId: 'm1',
        from: 'leader',
        to: '@session:dir/sub',
        timestamp: '2026-01-01T00:00:00Z',
      });
    });
    const res = await watch;
    expect(res.isError).toBe(false);
    expect(JSON.stringify(res.content)).toContain('"changed":true');
  });

  it('resets httpPort to 0 when a later --port value is invalid', () => {
    const parsed = parseArgs(['--http', '--port', '8080', '--port', '99999'], {});
    expect(parsed.httpPort).toBe(0);
  });
});
