import { describe, expect, it } from 'vitest';
import type { ClientTransport } from '../src/agent/client-transport.js';
import type { SessionPersistence } from '../src/agent/protocol-contract.js';
import { ACPProtocolHandler } from '../src/agent/protocol-handler.js';
import type { AgentServerTransport } from '../src/agent/stdio-transport.js';
import { ACPSession } from '../src/client/acp-session.js';
import type { ACPMessage } from '../src/types/acp-messages.js';

function createDeferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function createFakeServerTransport() {
  const sent: ACPMessage[] = [];
  const transport: AgentServerTransport = {
    send: async (msg: ACPMessage) => {
      sent.push(msg);
    },
    onMessage: () => () => {},
  } as unknown as AgentServerTransport;
  return { transport, sent };
}

async function flushMicrotasks(n = 12): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

describe('Wave 14 ACP regressions (F1219-F1221)', () => {
  it('F1219: does not schedule outbound terminal/release or leak pendingOut after close()', async () => {
    const fake = createFakeServerTransport();
    const handler = new ACPProtocolHandler({
      transport: fake.transport,
      defaultCwd: process.cwd(),
      runTurn: async (_session, _prompt, api) => {
        try {
          await api?.runTerminal({ command: 'sleep', args: ['60'] });
        } catch {
          // expected on close
        }
        return { stopReason: 'cancelled' };
      },
    });

    await handler.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: 1, clientCapabilities: { terminal: true } },
    });
    await handler.handleMessage({ jsonrpc: '2.0', id: 2, method: 'session/new', params: {} });
    const sessionId = (
      fake.sent.find((m) => (m as { id?: unknown }).id === 2) as { result: { sessionId: string } }
    ).result.sessionId;

    void handler.handleMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'session/prompt',
      params: { sessionId, prompt: [{ type: 'text', text: 'run' }] },
    });
    await flushMicrotasks();

    const createReq = fake.sent.find(
      (m) => (m as { method?: unknown }).method === 'terminal/create',
    ) as { id: string };
    await handler.handleMessage({
      jsonrpc: '2.0',
      id: createReq.id,
      result: { terminalId: 'term-1' },
    });
    await flushMicrotasks();

    const sentBeforeClose = fake.sent.length;
    handler.close();
    await flushMicrotasks(20);

    expect((handler as unknown as { pendingOut: Map<string, unknown> }).pendingOut.size).toBe(0);
    const postCloseReleases = fake.sent
      .slice(sentBeforeClose)
      .filter((m) => (m as { method?: unknown }).method === 'terminal/release');
    expect(postCloseReleases).toHaveLength(0);
  });

  it('F1220: in-flight session/new, session/load, and session/fork do not publish after close()', async () => {
    const fake = createFakeServerTransport();
    const configGate = createDeferred<[]>();
    const loadGate = createDeferred<{ id: string; cwd: string; modeId: string } | null>();
    let onSessionNewCalls = 0;
    let seedCalls = 0;

    const store: SessionPersistence = {
      save: async () => {},
      load: async () => loadGate.promise as never,
      list: async () => [],
      delete: async () => {},
    };

    const handler = new ACPProtocolHandler({
      transport: fake.transport,
      defaultCwd: process.cwd(),
      runTurn: async () => ({ stopReason: 'end_turn' }),
      store,
      sessionConfigOptions: async () => configGate.promise,
      onSessionNew: () => {
        onSessionNewCalls++;
      },
      seedFor: () => {
        seedCalls++;
      },
    });

    await handler.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: 1 },
    });

    const pNew = handler.handleMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'session/new',
      params: {},
    });
    const pLoad = handler.handleMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'session/load',
      params: { sessionId: 'sess-saved' },
    });
    const pFork = handler.handleMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'session/fork',
      params: { sessionId: 'sess-saved' },
    });
    await Promise.resolve();

    handler.close();
    const sentAtClose = fake.sent.length;

    configGate.resolve([]);
    loadGate.resolve({ id: 'sess-saved', cwd: process.cwd(), modeId: 'default' });
    await Promise.all([pNew, pLoad, pFork]);

    expect((handler as unknown as { sessions: Map<string, unknown> }).sessions.size).toBe(0);
    expect(onSessionNewCalls).toBe(0);
    expect(seedCalls).toBe(0);
    expect(fake.sent.length).toBe(sentAtClose);
  });

  it('F1221: concurrent ACPSession.close() callers wait for in-flight teardown', async () => {
    const closeGate = createDeferred<void>();
    let onMsg: ((msg: ACPMessage) => void) | undefined;
    let stopCount = 0;

    const transport = {
      start: async () => {},
      stop: () => {
        stopCount++;
      },
      onMessage: (fn: (msg: ACPMessage) => void) => {
        onMsg = fn;
        return () => {
          onMsg = undefined;
        };
      },
      onClose: () => () => {},
      send: async (msg: ACPMessage) => {
        const m = msg as { id?: number | string; method?: string };
        if (m.method === 'initialize') {
          queueMicrotask(() =>
            onMsg?.({
              jsonrpc: '2.0',
              id: m.id,
              result: {
                protocolVersion: 1,
                agentCapabilities: { sessionCapabilities: { close: {} } },
              },
            } as unknown as ACPMessage),
          );
        } else if (m.method === 'session/new') {
          queueMicrotask(() =>
            onMsg?.({
              jsonrpc: '2.0',
              id: m.id,
              result: { sessionId: 'sess-1' },
            } as unknown as ACPMessage),
          );
        } else if (m.method === 'session/close') {
          void closeGate.promise.then(() => {
            onMsg?.({ jsonrpc: '2.0', id: m.id, result: {} } as unknown as ACPMessage);
          });
        }
      },
    } as unknown as ClientTransport;

    const session = await ACPSession.connect(transport, {
      command: 'fake-agent',
      projectRoot: process.cwd(),
    });
    await session.openSession();

    let secondDone = false;
    const first = session.close({ graceMs: 5_000 });
    const second = session.close().then(() => {
      secondDone = true;
    });

    await flushMicrotasks();
    expect(secondDone).toBe(false);
    expect(stopCount).toBe(0);

    closeGate.resolve();
    await Promise.all([first, second]);

    expect(secondDone).toBe(true);
    expect(stopCount).toBe(1);
  });
});
