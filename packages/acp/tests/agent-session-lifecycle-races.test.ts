import { describe, expect, it } from 'vitest';
import { ACPProtocolHandler, type RunTurn } from '../src/agent/protocol-handler.js';

type Msg = {
  jsonrpc?: string;
  id?: unknown;
  method?: string;
  params?: { sessionId?: string; terminalId?: string; update?: { sessionUpdate?: string } };
  result?: unknown;
  error?: unknown;
};

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const answered = (sent: Msg[], id: number) =>
  sent.filter((m) => m.id === id && (m.result !== undefined || m.error !== undefined));

describe('session/load closed mid-replay (F3030)', () => {
  it('still answers the load request', async () => {
    const sent: Msg[] = [];
    let armed = false;
    const parked = deferred();
    const release = deferred();
    const transport = {
      send: async (m: Msg) => {
        sent.push(m);
        if (armed && m.method === 'session/update') {
          armed = false;
          parked.resolve();
          await release.promise;
        }
      },
      sendRaw() {},
      read: async () => null,
      onMessage: () => () => {},
    };
    const handler = new ACPProtocolHandler({
      transport: transport as never,
      defaultCwd: process.cwd(),
      runTurn: (async () => ({ stopReason: 'end_turn' })) as RunTurn,
      replayFor: () => [
        { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'hi' } },
        { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hello' } },
      ],
    });
    await handler.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: 1 },
    });
    await handler.handleMessage({ jsonrpc: '2.0', id: 2, method: 'session/new', params: {} });
    const sessionId = (answered(sent, 2)[0] as { result: { sessionId: string } }).result.sessionId;
    armed = true;
    // The WebSocket server dispatches frames without awaiting the previous one.
    const load = handler.handleMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'session/load',
      params: { sessionId },
    });
    await parked.promise;
    await handler.handleMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'session/close',
      params: { sessionId },
    });
    release.resolve();
    await load;
    expect(answered(sent, 4)).toHaveLength(1);
    expect(answered(sent, 3)).toHaveLength(1);
  });
});

describe('cold session/load closed mid-replay (F3030)', () => {
  it('still answers the load of a persisted session', async () => {
    const sent: Msg[] = [];
    let armed = true;
    const parked = deferred();
    const release = deferred();
    const transport = {
      send: async (m: Msg) => {
        sent.push(m);
        if (armed && m.method === 'session/update') {
          armed = false;
          parked.resolve();
          await release.promise;
        }
      },
      sendRaw() {},
      read: async () => null,
      onMessage: () => () => {},
    };
    const history = [
      { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'hi' } },
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hello' } },
    ];
    const handler = new ACPProtocolHandler({
      transport: transport as never,
      defaultCwd: process.cwd(),
      runTurn: (async () => ({ stopReason: 'end_turn' })) as RunTurn,
      store: {
        load: async (id: string) =>
          id === 'cold-1'
            ? { cwd: process.cwd(), updatedAt: '2026-01-01T00:00:00.000Z', history }
            : null,
        save: async () => {},
      },
    } as never);
    await handler.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: 1 },
    });
    const load = handler.handleMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'session/load',
      params: { sessionId: 'cold-1' },
    });
    await parked.promise;
    await handler.handleMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'session/close',
      params: { sessionId: 'cold-1' },
    });
    release.resolve();
    await load;
    expect(answered(sent, 3)).toHaveLength(1);
  });
});

describe('session/cancel during terminal/create (F3032)', () => {
  it('releases the terminal the client created after the cancel', async () => {
    const sent: Msg[] = [];
    const createSent = deferred<Msg>();
    let handler!: ACPProtocolHandler;
    const transport = {
      send: async (m: Msg) => {
        sent.push(m);
        if (m.method === 'terminal/create') createSent.resolve(m);
        else if (m.method === 'terminal/release')
          queueMicrotask(
            () => void handler.handleMessage({ jsonrpc: '2.0', id: m.id, result: {} }),
          );
      },
      sendRaw() {},
      read: async () => null,
      onMessage: () => () => {},
    };
    const runTurn: RunTurn = async (_input, _emit, api) => {
      try {
        await api?.runTerminal({ command: 'long-running-build' });
        return { stopReason: 'end_turn' };
      } catch {
        return { stopReason: 'cancelled' };
      }
    };
    handler = new ACPProtocolHandler({
      transport: transport as never,
      defaultCwd: process.cwd(),
      runTurn,
    });
    await handler.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: 1, clientCapabilities: { terminal: true } },
    });
    await handler.handleMessage({ jsonrpc: '2.0', id: 2, method: 'session/new', params: {} });
    const sessionId = (answered(sent, 2)[0] as { result: { sessionId: string } }).result.sessionId;
    const prompt = handler.handleMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'session/prompt',
      params: { sessionId, prompt: [{ type: 'text', text: 'build it' }] },
    });
    const create = await createSent.promise;
    await handler.handleMessage({
      jsonrpc: '2.0',
      method: 'session/cancel',
      params: { sessionId },
    });
    // The client ignores $/cancel_request for terminals and answers the create.
    await handler.handleMessage({
      jsonrpc: '2.0',
      id: create.id,
      result: { terminalId: 'term-1' },
    });
    await prompt;
    await new Promise<void>((r) => setImmediate(r));
    expect(
      sent.some((m) => m.method === 'terminal/release' && m.params?.terminalId === 'term-1'),
    ).toBe(true);
  });
});
