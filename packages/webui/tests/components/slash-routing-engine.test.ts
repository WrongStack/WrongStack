import { beforeEach, describe, expect, it, vi } from 'vitest';

const confirm = vi.hoisted(() => ({ answer: true, asked: 0 }));
vi.mock('../../src/components/ConfirmModal', () => ({
  confirmModal: async () => {
    confirm.asked++;
    return confirm.answer;
  },
}));

type Handler = (message: { type: string; payload: unknown }) => void;

function fakeClient(delivered = true) {
  const handlers = new Map<string, Set<Handler>>();
  const sent: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const client = {
    on: (type: string, handler: Handler) => {
      const set = handlers.get(type) ?? new Set<Handler>();
      handlers.set(type, set);
      set.add(handler);
      return () => set.delete(handler);
    },
    send: (message: { type: string; payload: Record<string, unknown> }) => {
      // The real WS client returns false when the frame never left the tab.
      if (!delivered) return false;
      sent.push(message);
      return true;
    },
  };
  const emit = (type: string, payload: unknown) => {
    for (const handler of [...(handlers.get(type) ?? [])]) handler({ type, payload });
  };
  return { client: client as never, sent, emit };
}

const catalog = {
  commands: [
    { name: 'sandbox', aliases: [], description: 'Show the sandbox.', destructive: false },
    { name: 'prune', aliases: ['gc'], description: 'Delete old sessions.', destructive: true },
  ],
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function load() {
  vi.resetModules();
  return import('../../src/components/ChatInput/slash-routing-engine');
}

describe('engine commands in the WebUI chat', () => {
  beforeEach(() => {
    confirm.answer = true;
    confirm.asked = 0;
  });

  it('reports a refused frame and does not announce submission on either route', async () => {
    const bridge = await load();
    const live = fakeClient();
    bridge.requestEngineCommands(live.client);
    live.emit('command.catalog', {
      commands: [{ name: 'tribunal', description: 'Run a review.', destructive: false }],
    });
    const refused = fakeClient(false);
    const messages: Array<{ content: string }> = [];
    const addMessage = (message: { content: string }) => messages.push(message);
    const onAccepted = vi.fn();
    expect(
      bridge.runDirectEngineSlashCommand(
        'tribunal',
        'HEAD',
        refused.client,
        addMessage,
        undefined,
        undefined,
        onAccepted,
      ),
    ).toBe(true);
    expect(
      bridge.runEngineSlashCommand(
        '/tribunal',
        'HEAD',
        refused.client,
        addMessage,
        undefined,
        onAccepted,
      ),
    ).toBe(true);
    expect(messages.map((message) => message.content)).toEqual([
      '⚠️ /tribunal was not sent: the connection is unavailable.',
      '⚠️ /tribunal was not sent: the connection is unavailable.',
    ]);
    expect(onAccepted).not.toHaveBeenCalled();
  });

  // A destructive command asks unless `--dry-run` is typed as the LEADING flag. The token inside a
  // free-text argument (`/commit docs: explain --dry-run usage`) is message text, not a dry run.
  it('does not let a --dry-run token inside the arguments skip the confirmation', async () => {
    const bridge = await load();
    const { client, sent, emit } = fakeClient();
    bridge.requestEngineCommands(client);
    emit('command.catalog', catalog);
    expect(bridge.runEngineSlashCommand('/prune', 'keep --dry-run notes', client, () => {})).toBe(
      true,
    );
    await settle();
    expect(confirm.asked).toBe(1);
    expect(sent.filter((message) => message.type === 'command.run')).toHaveLength(1);
  });

  // ws-client.send() returns false when the frame never left the tab (closed socket with a full
  // outbound queue). Latching that as "asked" kept the catalog empty for the page's lifetime, so
  // every portable engine command fell through to the model as prose.
  it('asks again when the first catalog request never left the socket', async () => {
    const bridge = await load();
    const lost = fakeClient(false);
    bridge.requestEngineCommands(lost.client);
    expect(lost.sent).toEqual([]);

    const live = fakeClient();
    bridge.requestEngineCommands(live.client);
    expect(live.sent).toEqual([{ type: 'command.list', payload: {} }]);
    live.emit('command.catalog', catalog);
    const messages: Array<{ content: string }> = [];
    expect(bridge.runEngineSlashCommand('/sandbox', '', live.client, (m) => messages.push(m))).toBe(
      true,
    );
  });

  it('asks for the catalog once and runs a listed command into the chat', async () => {
    const bridge = await load();
    const { client, sent, emit } = fakeClient();
    bridge.requestEngineCommands(client);
    bridge.requestEngineCommands(client);
    expect(sent).toEqual([{ type: 'command.list', payload: {} }]);
    emit('command.catalog', catalog);

    const messages: Array<{ content: string }> = [];
    expect(
      bridge.runEngineSlashCommand('/sandbox', '--audit', client, (m) => messages.push(m)),
    ).toBe(true);
    const run = sent[1];
    expect(run).toMatchObject({
      type: 'command.run',
      payload: { name: 'sandbox', args: '--audit' },
    });
    emit('command.result', { requestId: 'other', name: 'sandbox', message: 'not ours' });
    emit('command.result', {
      requestId: run?.payload['requestId'],
      name: 'sandbox',
      message: 'mode: off',
    });
    expect(messages).toEqual([{ role: 'assistant', content: '```text\nmode: off\n```' }]);
  });

  it('sends the follow-up turn a command asks for as the user', async () => {
    const bridge = await load();
    const { client, sent, emit } = fakeClient();
    bridge.requestEngineCommands(client);
    emit('command.catalog', catalog);
    const followUps: string[] = [];
    bridge.runEngineSlashCommand(
      '/sandbox',
      'deep',
      client,
      () => undefined,
      (text) => followUps.push(text),
    );
    const run = sent.find((message) => message.type === 'command.run');
    emit('command.result', {
      requestId: run?.payload['requestId'],
      name: 'sandbox',
      message: 'report',
      runText: 'Plan the fixes.',
    });
    expect(followUps).toEqual(['Plan the fixes.']);
  });

  it('never dispatches a direct command the engine does not implement', async () => {
    // The direct `command.run` path exists for the portable commands the
    // hosting process runs itself. An unknown name must not be sent: the
    // client would otherwise confirm a command that never ran.
    const bridge = await load();
    const { client, sent } = fakeClient();
    expect(bridge.runDirectEngineSlashCommand('tree', '', client, () => undefined)).toBe(true);
    expect(sent.filter((message) => message.type === 'command.run')).toHaveLength(1);
    expect(sent.find((message) => message.type === 'command.run')?.payload).toMatchObject({
      name: 'tree',
    });

    const before = sent.length;
    expect(bridge.runDirectEngineSlashCommand('nonsense', '', client, () => undefined)).toBe(false);
    expect(bridge.runDirectEngineSlashCommand('rm-rf', '', client, () => undefined)).toBe(false);
    expect(sent).toHaveLength(before);
  });

  it('leaves unknown names to the model and confirms destructive commands', async () => {
    const bridge = await load();
    const { client, sent, emit } = fakeClient();
    bridge.requestEngineCommands(client);
    emit('command.catalog', catalog);
    expect(bridge.runEngineSlashCommand('/nonsense', '', client, () => undefined)).toBe(false);

    confirm.answer = false;
    expect(bridge.runEngineSlashCommand('/gc', '14', client, () => undefined)).toBe(true);
    await settle();
    expect(confirm.asked).toBe(1);
    expect(sent.filter((message) => message.type === 'command.run')).toEqual([]);

    confirm.answer = true;
    bridge.runEngineSlashCommand('/gc', '14', client, () => undefined);
    await settle();
    expect(sent.filter((message) => message.type === 'command.run')).toHaveLength(1);
    // A dry run deletes nothing and is not asked about.
    bridge.runEngineSlashCommand('/prune', '--dry-run', client, () => undefined);
    expect(confirm.asked).toBe(2);
  });
});

describe('/tribunal in the WebUI chat', () => {
  it('reaches the engine before the catalog arrives and shows the report as Markdown', async () => {
    const bridge = await load();
    const { client, sent, emit } = fakeClient();
    const messages: Array<{ content: string }> = [];
    expect(
      bridge.runDirectEngineSlashCommand('tribunal', 'HEAD', client, (m) => messages.push(m)),
    ).toBe(true);
    expect(sent[0]).toMatchObject({
      type: 'command.run',
      payload: { name: 'tribunal', args: 'HEAD' },
    });
    emit('command.result', {
      requestId: sent[0]?.payload['requestId'],
      name: 'tribunal',
      message: '## ⚖️ Tribunal — HEAD',
    });
    expect(messages).toEqual([{ role: 'assistant', content: '## ⚖️ Tribunal — HEAD' }]);
  });
});
