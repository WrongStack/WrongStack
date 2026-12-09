import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACPSession } from '../src/client/acp-session.js';
import { defaultPermissionPolicy } from '../src/index.js';
import { makeACPSubagentRunnerWithStop } from '../src/integration/acp-subagent-runner.js';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

class FakeTransport {
  sent: Array<Record<string, unknown>> = [];
  handlers: Array<(m: Record<string, unknown>) => void> = [];
  autoReplyPrompt = false;
  async start() {}
  stop() {}
  async send(m: Record<string, unknown>) {
    this.sent.push(m);
    if (m.method === 'initialize') {
      queueMicrotask(() =>
        this.emit({
          jsonrpc: '2.0',
          id: m.id,
          result: { protocolVersion: 1, agentCapabilities: { sessionCapabilities: { fork: {} } } },
        }),
      );
    } else if (m.method === 'session/new') {
      queueMicrotask(() =>
        this.emit({ jsonrpc: '2.0', id: m.id, result: { sessionId: 'sess_1' } }),
      );
    } else if (m.method === 'session/fork') {
      queueMicrotask(() =>
        this.emit({ jsonrpc: '2.0', id: m.id, result: { sessionId: 'sess_forked' } }),
      );
    } else if (m.method === 'session/prompt' && this.autoReplyPrompt) {
      queueMicrotask(() =>
        this.emit({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn' } }),
      );
    }
  }
  onMessage(h: (m: Record<string, unknown>) => void) {
    this.handlers.push(h);
    return () => {};
  }
  emit(m: Record<string, unknown>) {
    for (const h of [...this.handlers]) h(m);
  }
}

describe('acp fork ownership, aborted prompt cleanup, and persistent runner regressions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('F48: forkSession does not hijack openingSession or break active session callbacks/subagent updates', async () => {
    const transport = new FakeTransport();
    const session = await ACPSession.connect(transport as never, {
      command: 'fake',
      projectRoot: '/tmp',
      observeSubagents: true,
      permissionPolicy: defaultPermissionPolicy,
    });

    try {
      await session.openSession();
      const forkedId = await session.forkSession('sess_1' as never);
      expect(forkedId).toBe('sess_forked');
      expect(session.getSessionId()).toBe('sess_1');

      transport.sent.length = 0;
      transport.emit({
        jsonrpc: '2.0',
        id: 902,
        method: 'session/request_permission',
        params: {
          sessionId: 'sess_1',
          toolCall: { toolCallId: 'tc2', title: 'Read', kind: 'read' },
          options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
        },
      });
      for (let i = 0; i < 6; i++) await Promise.resolve();
      const reply = transport.sent.find((m) => m.id === 902);
      expect(reply?.error).toBeUndefined();
      expect(reply?.result).toEqual({ outcome: { outcome: 'selected', optionId: 'allow' } });

      transport.emit({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: 'sess_1',
          update: { sessionUpdate: 'subagent_update', sessionId: 'child_1', agentName: 'worker' },
        },
      });
      for (let i = 0; i < 4; i++) await Promise.resolve();
      expect(session.getChildSessions().some((c) => c.id === 'child_1')).toBe(true);
    } finally {
      await session.close();
    }
  });

  it('F49: aborting prompt() removes the pending session/prompt entry and clears its timer', async () => {
    const transport = new FakeTransport();
    const session = await ACPSession.connect(transport as never, {
      command: 'fake',
      projectRoot: '/tmp',
      promptIdleTimeoutMs: 60_000,
    });

    try {
      await session.openSession();
      const pendingMap = (session as unknown as { pending: Map<unknown, unknown> }).pending;

      const ac = new AbortController();
      const p = session.prompt([{ type: 'text', text: 'hi' }], ac.signal);
      for (let i = 0; i < 4; i++) await Promise.resolve();
      ac.abort();
      const res = await p;

      expect(res.stopReason).toBe('cancelled');
      expect(pendingMap.size).toBe(0);
    } finally {
      await session.close();
    }
  });

  it('F50: persistent runner cleans up unadopted perTurnCleanup when concurrent startSession fails', async () => {
    const gate = deferred<ACPSession>();
    vi.spyOn(ACPSession, 'start').mockReturnValue(gate.promise);

    const revoked: number[] = [];
    let nextId = 1;
    const { runner } = await makeACPSubagentRunnerWithStop({
      command: 'fake',
      persistent: true,
      sessionSetup: async () => {
        const id = nextId++;
        return {
          cleanup: () => {
            revoked.push(id);
          },
        };
      },
    } as never);

    const p1 = runner(
      { task: 't1' } as never,
      { signal: new AbortController().signal, cwd: '/tmp' } as never,
    );
    const p2 = runner(
      { task: 't2' } as never,
      { signal: new AbortController().signal, cwd: '/tmp' } as never,
    );
    for (let i = 0; i < 6; i++) await Promise.resolve();
    gate.reject(new Error('spawn failed'));
    await Promise.allSettled([p1, p2]);
    for (let i = 0; i < 4; i++) await Promise.resolve();

    expect(revoked.sort((a, b) => a - b)).toEqual([1, 2]);
  });
});
