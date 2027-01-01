import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { ACPSession } from '../src/client/acp-session.js';
import { handleAcpPermissionRequest } from '../src/client/acp-session-callbacks.js';
import { installAcpAgent } from '../src/registry/acp-agent-installer.js';

describe('Wave 8 ACP regressions (F1076, F1077, F1078)', () => {
  it('F1076: fractional permissionTimeoutMs in (0, 1) falls back to default deadline', async () => {
    let sent: unknown;
    await handleAcpPermissionRequest(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'session/request_permission',
        params: {
          sessionId: 's1',
          toolCall: { toolCallId: 'tc1', title: 'Read', kind: 'read' },
          options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
        },
      } as never,
      async () => {
        await new Promise((r) => setTimeout(r, 15));
        return { outcome: 'selected' as const, optionId: 'allow' };
      },
      {
        sendResult: async (_id: unknown, result: unknown) => {
          sent = result;
        },
        sendErrorResponse: async () => {},
      } as never,
      { permissionTimeoutMs: 0.5 } as never,
    );
    expect((sent as { outcome?: { outcome?: string } })?.outcome?.outcome).toBe('selected');
  });

  it('F1077: ACPSession unsubscribes onClose on close() and falls back on fractional timeoutMs', async () => {
    const closeListeners = new Set<(r?: unknown) => void>();
    const msgListeners = new Set<(m: unknown) => void>();
    const transport = {
      start: async () => {},
      stop: () => {},
      send: async (m: { id: number; method: string }) => {
        if (m.method === 'initialize') {
          setTimeout(() => {
            for (const fn of msgListeners) {
              fn({
                jsonrpc: '2.0',
                id: m.id,
                result: { protocolVersion: 1, agentCapabilities: {} },
              });
            }
          }, 10);
        }
      },
      onMessage: (fn: (m: unknown) => void) => {
        msgListeners.add(fn);
        return () => {
          msgListeners.delete(fn);
        };
      },
      onClose: (fn: (r?: unknown) => void) => {
        closeListeners.add(fn);
        return () => {
          closeListeners.delete(fn);
        };
      },
    };
    const s = await ACPSession.connect(
      transport as never,
      {
        command: 'x',
        projectRoot: process.cwd(),
        timeoutMs: 0.5,
      } as never,
    );
    await s.close();
    expect(closeListeners.size).toBe(0);
    expect(msgListeners.size).toBe(0);
  });

  it('F1078: installAcpAgent falls back safely on Infinity timeoutMs without 1ms overflow', async () => {
    const fakeSpawn = () => {
      const child = Object.assign(new EventEmitter(), {
        stdout: Object.assign(new EventEmitter(), { setEncoding() {} }),
        stderr: Object.assign(new EventEmitter(), { setEncoding() {} }),
        exitCode: null as number | null,
        signalCode: null,
        kill() {},
      });
      setTimeout(() => {
        child.exitCode = 0;
        child.emit('close', 0);
      }, 20);
      return child;
    };
    const res = await installAcpAgent('claude-code', {
      timeoutMs: Number.POSITIVE_INFINITY,
      spawnProcess: fakeSpawn as never,
      resolveCommandPath: () => '/usr/bin/npm',
      live: null,
    } as never);
    expect(res.ok).toBe(true);
  });
});
