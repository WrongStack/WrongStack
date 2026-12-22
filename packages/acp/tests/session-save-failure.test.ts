import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACPProtocolHandler, type RunTurn } from '../src/agent/protocol-handler.js';

type Msg = {
  id?: unknown;
  method?: string;
  params?: { update?: { sessionUpdate?: string; content?: { text?: string } } };
  result?: { sessionId?: string; stopReason?: string };
};

async function start() {
  const sent: Msg[] = [];
  const disk = { full: false };
  const save = vi.fn(async () => {
    if (disk.full) throw new Error('ENOSPC: no space left on device, write');
  });
  const handler = new ACPProtocolHandler({
    transport: {
      send: async (m: Msg) => {
        sent.push(m);
      },
      sendRaw() {},
      read: async () => null,
      onMessage: () => () => {},
    } as never,
    defaultCwd: process.cwd(),
    runTurn: (async () => ({ stopReason: 'end_turn' })) as RunTurn,
    store: { save, load: async () => null, list: async () => [], delete: async () => {} } as never,
  });
  const request = async (id: number, method: string, params: unknown) => {
    const from = sent.length;
    await handler.handleMessage({ jsonrpc: '2.0', id, method, params } as never);
    return sent.slice(from);
  };
  await request(1, 'initialize', { protocolVersion: 1 });
  const created = await request(2, 'session/new', {});
  const sessionId = created.find((m) => m.id === 2)?.result?.sessionId;
  let id = 2;
  const prompt = () => {
    id += 1;
    return request(id, 'session/prompt', { sessionId, prompt: [{ type: 'text', text: 'hi' }] });
  };
  return { disk, prompt };
}

const warnings = (messages: Msg[]) =>
  messages.filter((m) => m.params?.update?.content?.text?.includes('could not be saved to disk'));

describe('ACP session that cannot be saved', () => {
  afterEach(() => vi.restoreAllMocks());

  it('tells the client before the turn ends, once until saving works again', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const { disk, prompt } = await start();
    expect(warnings(await prompt())).toHaveLength(0);

    disk.full = true;
    const failed = await prompt();
    expect(warnings(failed)).toHaveLength(1);
    const answer = failed.findIndex((m) => m.result?.stopReason === 'end_turn');
    expect(answer).toBeGreaterThan(failed.indexOf(warnings(failed)[0]!));
    expect(stderr.mock.calls.flat().join('')).toContain('was not saved: ENOSPC');
    expect(warnings(await prompt())).toHaveLength(0);

    disk.full = false;
    expect(warnings(await prompt())).toHaveLength(0);
    disk.full = true;
    expect(warnings(await prompt())).toHaveLength(1);
  });
});
