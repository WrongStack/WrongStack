import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import type { Logger } from '@wrongstack/contracts/types';

import { ToolRegistry } from '@wrongstack/core/registry';
import { MCPRegistry } from '@wrongstack/mcp';
import { expect, it, vi } from 'vitest';
import { type AgoraCursorValue, AgoraMesh, detectAgora } from '../src/agora/mesh.js';
import { installAgoraSession } from '../src/agora/session.js';

const logger: Logger = {
  level: 'error',
  error() {},
  warn() {},
  info() {},
  debug() {},
  trace() {},
  child: () => logger,
};

const server = String.raw`
const rl = require('node:readline').createInterface({ input: process.stdin });
const calls = [];
const names = ['workspace_status', 'inbox', 'inbox_wait', 'send_message', 'agents_list'];
if (process.argv[2] === 'with-team') names.push('team_status');
const presence = { message_id: 'incoming-0', kind: 'presence', from: 'lead', body: 'Leader joined' };
const assignment = { message_id: 'incoming-1', kind: 'message', from: 'lead', body: 'Card A', reply_to: null };
rl.on('line', (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  const respond = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
  if (method === 'initialize') respond({ protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'agora-mesh', version: '0.1.0' } });
  if (method === 'tools/list') respond({ tools: names.map(name => ({ name, inputSchema: { type: 'object' } })) });
  if (method !== 'tools/call') return;
  const { name, arguments: args } = params;
  calls.push([name, args]);
  let value = { ok: true };
  if (name === 'team_status') value = {members:[{agent_id:'team-lead',role:'lead'}]};
  if (name === 'workspace_status') value = {agents:[{id:'workspace-lead',role:'lead'}]};
  if (name === 'inbox') value = args.since ? [] : [presence, assignment];
  if (name === 'inbox_wait') {
    if (!Number.isInteger(args.timeout_s) || 'timeout_ms' in args) return respond({ isError: true, content: [] });
    value = args.since === 'incoming-1' && calls.filter(([n]) => n === 'inbox_wait').length === 2
      ? [{ message_id: 'incoming-2', kind: 'message', from: 'lead', body: 'Status?' }]
      : [];
  }
  if (name === 'send_message') {
    if (typeof args.body !== 'string' || 'message' in args) return respond({ isError: true, content: [] });
    value = { message_id: 'our-outbound-id' };
  }
  if (name === 'agents_list') value = { calls };
  respond({ content: [{ type: 'text', text: JSON.stringify(value) }] });
});
`;

class ReconnectRegistry extends MCPRegistry {
  pendingTimer(name: string) {
    return this.requireSlot(name).reconnectTimer;
  }
}

const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;

function waitForDisconnect(events: EventBus, name: string, timeoutMs = 4000) {
  return new Promise<void>((resolve, reject) => {
    const off = events.on('mcp.server.disconnected', (event) => {
      if (event.name !== name) return;
      off();
      realClearTimeout(timer);
      resolve();
    });
    const timer = realSetTimeout(() => {
      off();
      reject(new Error(`No disconnect from ${name}`));
    }, timeoutMs);
  });
}

it('removes the disconnect listener even when the child stays connected under fake timers', async () => {
  const events = new EventBus();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    await expect(waitForDisconnect(events, 'agora-mesh', 10)).rejects.toThrow('No disconnect');
    expect(events.listenerCount('mcp.server.disconnected')).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it.each(['running', 'closed'])(
  'pending stdio mesh reconnect respects a %s host',
  async (phase) => {
    const root = path.resolve('.temp_files');
    await mkdir(root, { recursive: true });
    const dir = await mkdtemp(path.join(root, 'agora-reconnect-'));
    const events = new EventBus();
    const tools = new ToolRegistry();
    const registry = new ReconnectRegistry({ toolRegistry: tools, events, log: logger });
    const agent = {
      ctx: { session: { id: 'sess_reconnect' } },
      tools,
      events,
      extensions: { register: () => () => {}, registerSystemPromptContributor: () => () => {} },
    } satisfies Parameters<typeof installAgoraSession>[0]['agent'];
    let session: ReturnType<typeof installAgoraSession>;
    try {
      const script = path.join(dir, 'bridge.cjs');
      await writeFile(
        script,
        server +
          `\nrl.on('line', line => {
      if (JSON.parse(line).params?.name === 'agents_list') process.exit(0);
    });`,
      );
      const name = 'agora-mesh';
      await registry.start({
        name,
        transport: 'stdio',
        command: process.execPath,
        args: [script],
        permission: 'auto',
      });
      session = installAgoraSession({
        registry,
        agent,
        cwd: dir,
        stateDir: dir,
        interactive: false,
        hostMode: true,
        notify: vi.fn(),
      });
      expect(session).toBeDefined();
      await session?.startup();
      const client = await registry.ensureConnected(name);
      const disconnected = waitForDisconnect(events, name);
      // Keep the live control on real time: switching clocks mid-handshake drops its timers.
      if (phase === 'closed') vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      void client
        .callTool('agents_list', {}, { signal: AbortSignal.timeout(3000), tasks: false })
        .catch(() => {});
      await disconnected;
      if (phase === 'closed') {
        const reconnect = registry.pendingTimer(name);
        expect(reconnect).toBeDefined();
        const clear = vi.spyOn(globalThis, 'clearTimeout');
        try {
          await session?.close();
          expect(clear.mock.calls.some(([handle]) => handle === reconnect)).toBe(true);
        } finally {
          clear.mockRestore();
        }
        await vi.advanceTimersByTimeAsync(60_000);
      }
      const state = () => registry.describe().find((row) => row.name === name)?.state;
      if (phase === 'running') {
        await vi.waitFor(() => expect(state()).toBe('connected'), { timeout: 5000 });
      } else {
        expect(
          registry.describe().some((row) => row.name === name && row.state !== 'disconnected'),
        ).toBe(false);
      }
    } finally {
      vi.useRealTimers();
      await session?.close();
      await registry.stopAll();
      await rm(dir, { recursive: true, force: true });
    }
  },
  15000,
);

it.each(['standalone', 'with-team'])(
  'starts against %s Agora and acks only direct messages without moving the cursor on timeout',
  async (mode) => {
    const root = path.resolve('.temp_files');
    await mkdir(root, { recursive: true });
    const dir = await mkdtemp(path.join(root, 'agora-mesh-'));
    const registry = new MCPRegistry({
      toolRegistry: new ToolRegistry(),
      events: new EventBus(),
      log: logger,
    });
    try {
      const script = path.join(dir, 'server.cjs');
      await writeFile(script, server);
      await registry.start({
        name: 'agora-mesh',
        transport: 'stdio',
        command: process.execPath,
        args: [script, mode],
        permission: 'auto',
        requestTimeoutMs: mode === 'with-team' ? 1_805_000 : 60_000,
      });
      expect(detectAgora(registry, {})).toBe('agora-mesh');
      let since: AgoraCursorValue | undefined;
      const delivered: string[] = [];
      const mesh = new AgoraMesh(registry, {
        serverName: 'agora-mesh',
        cursor: {
          get: () => since,
          set: async (cursor) => {
            since = cursor;
          },
        },
        leaderId: () => 'lead',
        onMessage: ({ text }) => {
          if (text) delivered.push(text);
        },
      });
      const signal = AbortSignal.timeout(10_000);
      await mesh.start(signal);
      expect(mesh.leaderId).toBe(mode === 'with-team' ? 'team-lead' : 'workspace-lead');
      expect(since).toBe('incoming-1');
      await mesh.wait(signal);
      expect(since).toBe('incoming-1');
      await mesh.wait(signal);
      expect(since).toBe('incoming-2');
      expect(delivered).toEqual(['Leader joined', 'Card A', 'Status?']);
      const timeout_s = mode === 'with-team' ? 1_800 : 59;
      await expect(mesh.call('agents_list', {}, signal)).resolves.toEqual({
        calls: [
          ['workspace_status', {}],
          ...(mode === 'with-team' ? [['team_status', {}]] : []),
          ['inbox', {}],
          [
            'send_message',
            { to: 'lead', body: expect.stringMatching(/^Received\./), reply_to: 'incoming-1' },
          ],
          ['inbox_wait', { since: 'incoming-1', timeout_s }],
          ['inbox_wait', { since: 'incoming-1', timeout_s }],
          [
            'send_message',
            { to: 'lead', body: expect.stringMatching(/^Received\./), reply_to: 'incoming-2' },
          ],
          ['agents_list', {}],
        ],
      });
      const abort = new AbortController();
      abort.abort();
      await expect(mesh.wait(abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
    } finally {
      await registry.stopAll();
      await rm(dir, { recursive: true, force: true });
    }
  },
  15_000,
);

it('adopts only a chosen mesh server, never one whose tools merely look like a mesh', () => {
  const tools = ['workspace_status', 'inbox', 'inbox_wait', 'send_message'];
  const registry = (names: string[]) => ({
    describe: () =>
      names.map((name) => ({
        name,
        enabled: true,
        state: 'connected' as const,
        toolCount: 4,
        tools,
      })),
  });
  expect(detectAgora(registry(['lookalike']), {}, false)).toBeUndefined();
  expect(detectAgora(registry(['agora']), {}, false)).toBeUndefined();
  expect(detectAgora(registry(['agora-mesh', 'lookalike']), {}, false)).toBe('agora-mesh');
  // AGORA_NODE is not launch proof (nothing sets it); only the captured host is.
  expect(detectAgora(registry(['agora']), { AGORA_NODE: '1' }, false)).toBeUndefined();
  expect(detectAgora(registry(['agora']), {}, true)).toBe('agora');
  expect(detectAgora(registry(['lookalike']), {}, true)).toBe('agora-mesh');
  expect(detectAgora(registry(['lookalike']), { AGORA_MESH_SERVER: 'lookalike' })).toBe(
    'lookalike',
  );
});

it('refuses to drive a mesh server the user set to confirm each call', async () => {
  const ensureConnected = vi.fn();
  const mesh = new AgoraMesh(
    {
      describe: () => [],
      describeTools: () => [],
      ensureConnected,
      getHostToolPolicy: () => ({ permission: 'confirm', requestTimeoutMs: undefined }),
    } as unknown as ConstructorParameters<typeof AgoraMesh>[0],
    {
      serverName: 'agora-mesh',
      cursor: { get: () => undefined, set: async () => {} },
      onMessage() {},
    },
  );
  await expect(mesh.call('inbox', {}, AbortSignal.timeout(1_000))).rejects.toThrow('confirmation');
  expect(ensureConnected).not.toHaveBeenCalled();
});

it('treats an unset permission as confirm unless Agora launched the process', async () => {
  const meshWith = (launchedByAgora: boolean) => {
    const ensureConnected = vi.fn(async () => {
      throw new Error('connected');
    });
    const mesh = new AgoraMesh(
      {
        describe: () => [],
        describeTools: () => [],
        ensureConnected,
        getHostToolPolicy: () => ({ permission: undefined, requestTimeoutMs: undefined }),
      } as unknown as ConstructorParameters<typeof AgoraMesh>[0],
      {
        serverName: 'agora-mesh',
        cursor: { get: () => undefined, set: async () => {} },
        onMessage() {},
        launchedByAgora,
      },
    );
    return { mesh, ensureConnected };
  };
  const signal = AbortSignal.timeout(1_000);
  // AGORA_MESH_SERVER / AGORA_LEADER_ID are set by the person themselves, so
  // they never count as launch proof; the host check in host-protocol.ts
  // (both launch handles, or --from-agora) does.
  const plain = meshWith(false);
  await expect(plain.mesh.call('inbox', {}, signal)).rejects.toThrow('permission auto');
  expect(plain.ensureConnected).not.toHaveBeenCalled();
  const launched = meshWith(true);
  await expect(launched.mesh.call('inbox', {}, signal)).rejects.toThrow('connected');
  expect(launched.ensureConnected).toHaveBeenCalledOnce();
});
