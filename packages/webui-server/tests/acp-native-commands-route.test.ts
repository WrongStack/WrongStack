import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { handleProviderRoute, type ProviderRouteHandlers } from '../src/server/provider-routes.js';

/** The `acp.commands` route: the composer's autocomplete read of an ACP
 *  agent's live native slash commands. It is session-scoped (the asking
 *  conversation's sessionId travels through) and answers `ok: false` on any
 *  host or session that cannot peek. */

function mockWs(): WebSocket & { send: ReturnType<typeof vi.fn> } {
  // `readyState` OPEN is what ws-utils' send gates on before serializing.
  return { readyState: 1, send: vi.fn() } as never as WebSocket & {
    send: ReturnType<typeof vi.fn>;
  };
}

function sentMessages(ws: WebSocket): Array<Record<string, unknown>> {
  return (ws.send as ReturnType<typeof vi.fn>).mock.calls.map((call) =>
    JSON.parse(call[0] as string),
  );
}

describe('acp.commands route', () => {
  it('answers with the session agent’s live commands, stamped with the request', async () => {
    const ws = mockWs();
    const acpCommands = vi.fn(async (agentId: string, sessionId: string | undefined) => {
      expect(agentId).toBe('claude-code');
      expect(sessionId).toBe('tab-1');
      return {
        agentId,
        commands: [{ name: 'review', description: 'Review changes', inputHint: 'focus' }],
      };
    });
    await handleProviderRoute(
      ws,
      {
        type: 'acp.commands',
        payload: { agentId: 'claude-code', sessionId: 'tab-1', requestId: 'cmd-read' },
      } as never,
      { acpCommands } as unknown as ProviderRouteHandlers,
    );
    expect(acpCommands).toHaveBeenCalledOnce();
    expect(sentMessages(ws)[0]).toEqual({
      type: 'acp.commands',
      payload: {
        ok: true,
        agentId: 'claude-code',
        commands: [{ name: 'review', description: 'Review changes', inputHint: 'focus' }],
        requestId: 'cmd-read',
      },
    });
  });

  it('rejects a request without an agent id', async () => {
    const ws = mockWs();
    await handleProviderRoute(
      ws,
      { type: 'acp.commands', payload: { requestId: 'r' } } as never,
      { acpCommands: vi.fn() } as unknown as ProviderRouteHandlers,
    );
    expect(sentMessages(ws)[0]).toMatchObject({ payload: { ok: false } });
  });

  it('reports a host that cannot peek instead of throwing on the socket', async () => {
    const ws = mockWs();
    await handleProviderRoute(
      ws,
      { type: 'acp.commands', payload: { agentId: 'codex-cli', requestId: 'r' } } as never,
      {} as unknown as ProviderRouteHandlers,
    );
    expect(sentMessages(ws)[0]).toMatchObject({
      type: 'acp.commands',
      payload: { ok: false, agentId: 'codex-cli' },
    });
  });

  it('turns a failing peek into an error frame for the asking session', async () => {
    const ws = mockWs();
    await handleProviderRoute(
      ws,
      {
        type: 'acp.commands',
        payload: { agentId: 'claude-code', sessionId: 'tab-1', requestId: 'r' },
      } as never,
      {
        acpCommands: async () => {
          throw new Error('agent pipe closed');
        },
      } as unknown as ProviderRouteHandlers,
    );
    expect(sentMessages(ws)[0]).toMatchObject({
      type: 'acp.commands',
      payload: { ok: false, agentId: 'claude-code', error: 'agent pipe closed' },
    });
  });
});
