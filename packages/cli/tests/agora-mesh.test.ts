import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import type { Logger } from '@wrongstack/contracts/types';
import { ToolRegistry } from '@wrongstack/core/registry';
import { MCPRegistry } from '@wrongstack/mcp';
import { expect, it, vi } from 'vitest';
import { type AgoraCursorValue, AgoraMesh, detectAgora } from '../src/agora/mesh.js';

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
  expect(detectAgora(registry(['lookalike']), {})).toBeUndefined();
  expect(detectAgora(registry(['agora']), {})).toBeUndefined();
  expect(detectAgora(registry(['agora-mesh', 'lookalike']), {})).toBe('agora-mesh');
  expect(detectAgora(registry(['agora']), { AGORA_NODE: '1' })).toBe('agora');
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
  const meshWith = (env: NodeJS.ProcessEnv) => {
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
        env,
      },
    );
    return { mesh, ensureConnected };
  };
  const signal = AbortSignal.timeout(1_000);
  const plain = meshWith({});
  await expect(plain.mesh.call('inbox', {}, signal)).rejects.toThrow('permission auto');
  expect(plain.ensureConnected).not.toHaveBeenCalled();
  // AGORA_MESH_SERVER pins a server for the user; by itself it is not proof
  // that Agora launched this process, so it must not waive the confirmation.
  const pinned = meshWith({ AGORA_MESH_SERVER: 'agora-mesh' });
  await expect(pinned.mesh.call('inbox', {}, signal)).rejects.toThrow('permission auto');
  expect(pinned.ensureConnected).not.toHaveBeenCalled();
  // AGORA_LEADER_ID routes leader review and docs/agora.md tells the user to
  // set it themselves, so by itself it is not launch proof either.
  const leader = meshWith({ AGORA_LEADER_ID: 'lead-1' });
  await expect(leader.mesh.call('inbox', {}, signal)).rejects.toThrow('permission auto');
  expect(leader.ensureConnected).not.toHaveBeenCalled();
  const launched = meshWith({ AGORA_NODE: '1' });
  await expect(launched.mesh.call('inbox', {}, signal)).rejects.toThrow('connected');
  expect(launched.ensureConnected).toHaveBeenCalledOnce();
  const nodeAndPinned = meshWith({ AGORA_NODE: '1', AGORA_MESH_SERVER: 'agora-mesh' });
  await expect(nodeAndPinned.mesh.call('inbox', {}, signal)).rejects.toThrow('connected');
  const workspaceLaunched = meshWith({ AGORA_WORKSPACE: 'ws-7' });
  await expect(workspaceLaunched.mesh.call('inbox', {}, signal)).rejects.toThrow('connected');
  expect(workspaceLaunched.ensureConnected).toHaveBeenCalledOnce();
});
