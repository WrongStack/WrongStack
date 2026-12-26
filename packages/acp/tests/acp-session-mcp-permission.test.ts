import type { TrustBoundary } from '@wrongstack/core/security';
import { expect, it, vi } from 'vitest';
import { ACPSession, textContent } from '../src/client/acp-session.js';
import { FakeClientTransport } from './helpers/fake-client-transport.js';

it('routes configured MCP execute titles through session permissions without granting access', async () => {
  const transport = new FakeClientTransport();
  const evaluate = vi
    .fn<TrustBoundary['evaluate']>()
    .mockResolvedValueOnce({ kind: 'allow', reason: 'approved' })
    .mockResolvedValue({ kind: 'deny', reason: 'blocked' });
  transport.send.mockImplementation(async (rpc) => {
    transport.sent.push(rpc);
    if (rpc.method === 'initialize') {
      transport.emit({ jsonrpc: '2.0', id: rpc.id, result: { protocolVersion: 1 } });
    } else if (rpc.method === 'session/new') {
      transport.emit({ jsonrpc: '2.0', id: rpc.id, result: { sessionId: 'root' } });
    } else if (rpc.method === 'session/prompt') {
      transport.emit({ jsonrpc: '2.0', id: rpc.id, result: { stopReason: 'end_turn' } });
    }
  });
  const session = await ACPSession.connect(transport, {
    command: 'fixture',
    projectRoot: process.cwd(),
    mcpServers: [{ name: 'github', command: 'fixture', args: [], env: [] }],
    trustBoundary: { evaluate },
  });
  try {
    await session.prompt([textContent('hello')], new AbortController().signal);
    for (const [id, title, optionId] of [
      ['first', 'github/create_issue', 'yes'],
      ['second', 'github/create_issue', 'no'],
      ['third', 'unknown/create_issue', 'no'],
    ] as const) {
      transport.emit({
        jsonrpc: '2.0',
        id,
        method: 'session/request_permission',
        params: {
          sessionId: 'root',
          toolCall: { toolCallId: id, title, kind: 'execute', rawInput: {} },
          options: [
            { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
            { optionId: 'no', name: 'Reject', kind: 'reject_once' },
          ],
        },
      });
      await vi.waitFor(() =>
        expect(transport.sent.find((rpc) => rpc.id === id)).toMatchObject({
          result: { outcome: { outcome: 'selected', optionId } },
        }),
      );
    }
    expect(evaluate).toHaveBeenCalledTimes(2);
    for (const [request] of evaluate.mock.calls) {
      expect(request).toMatchObject({
        capability: 'mcp.tool.call',
        subject: { kind: 'resource', id: 'mcp__github__create_issue' },
      });
    }
  } finally {
    await session.close();
  }
});
