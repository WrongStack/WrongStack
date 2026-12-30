import { describe, expect, it } from 'vitest';
import { ACPProtocolHandler } from '../src/agent/protocol-handler.js';
import type { AgentServerTransport } from '../src/agent/stdio-transport.js';
import { AcpChildSessions } from '../src/client/acp-child-sessions.js';
import type { ACPMessage } from '../src/types/acp-messages.js';

describe('ACP protocol handler and child sessions close lifecycle regressions', () => {
  it('detaches transport listener and ignores handleMessage after close()', async () => {
    const sent: ACPMessage[] = [];
    const listeners = new Set<(m: ACPMessage) => void>();
    const transport = {
      async send(msg: ACPMessage) {
        sent.push(msg);
      },
      onMessage(cb: (m: ACPMessage) => void) {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      close() {},
    } as unknown as AgentServerTransport;

    const handler = new ACPProtocolHandler({
      transport,
      defaultCwd: '/',
      runTurn: async () => ({ stopReason: 'end_turn' }),
    });
    expect(listeners.size).toBe(1);
    handler.close();
    expect(listeners.size).toBe(0);

    await handler.handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    expect(sent).toHaveLength(0);
  });

  it('ignores late updates in AcpChildSessions after close()', () => {
    const cs = new AcpChildSessions('root');
    cs.close();
    const handled = cs.receive(
      'root',
      { sessionUpdate: 'subagent_update', sessionId: 'c1', title: 'late' },
      false,
    );
    expect(handled).toBe(false);
    expect(cs.list()).toHaveLength(0);
  });
});
