import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import type { Agent } from '@wrongstack/core/agent';
import { mcpQualifiedToolName } from '@wrongstack/core/utils';
import type { MCPRegistry } from '@wrongstack/mcp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onAgoraInboxRead } from '../src/agora/host-wake.js';
import { inboxEntries, parseMeshToolOutput } from '../src/agora/mesh.js';
import { installAgoraSession } from '../src/agora/session.js';

let stateDir: string;
beforeEach(async () => {
  stateDir = await mkdtemp(path.join(tmpdir(), 'agora-session-host-'));
});
afterEach(async () => {
  await rm(stateDir, { recursive: true, force: true });
});

const TOOLS = ['workspace_status', 'inbox', 'inbox_wait', 'send_message'];

function setup() {
  const called: string[] = [];
  const client = {
    callTool: vi.fn(async (name: string) => {
      called.push(name);
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true, messages: [] }) }] };
    }),
  };
  const registry = {
    describe: () => [{ name: 'agora-mesh', enabled: true }],
    describeTools: () => TOOLS.map((name) => ({ name })),
    getHostToolPolicy: () => ({ permission: 'auto', requestTimeoutMs: undefined }),
    ensureConnected: vi.fn(async () => client),
  } as unknown as MCPRegistry;
  const events = new EventBus();
  const extensions: Array<Record<string, (...args: unknown[]) => unknown>> = [];
  const agent = {
    ctx: { session: { id: 'sess_A' } },
    events,
    tools: {
      get: () => undefined,
      registerScoped: () => () => {},
      exposeToProvider: vi.fn(),
      wrapScoped: () => () => {},
    },
    extensions: {
      registerSystemPromptContributor: () => () => {},
      register: (ext: Record<string, (...args: unknown[]) => unknown>) => {
        extensions.push(ext);
        return () => {};
      },
    },
  } as unknown as Agent;
  const session = installAgoraSession({
    registry,
    agent,
    cwd: stateDir,
    stateDir,
    interactive: true,
    notify: vi.fn(),
    hostMode: true,
  });
  registry.stop = vi.fn(async () => {});
  return { session, called, events, extensions, registry };
}

describe('Agora session in host mode', () => {
  it('keeps the bridge usable after a non-exiting Ctrl+C', async () => {
    const interrupt = vi.fn();
    process.on('SIGINT', interrupt);
    const existing = new Set(process.listeners('SIGINT'));
    const t = setup();
    try {
      // Invoke only session-owned listeners, not the test runner's handlers.
      for (const listener of process.listeners('SIGINT')) {
        if (!existing.has(listener)) listener('SIGINT');
      }
      await t.session?.startup();
      await vi.waitFor(() => expect(t.called).toContain('workspace_status'));
      expect(t.registry.stop).not.toHaveBeenCalled();
    } finally {
      process.off('SIGINT', interrupt);
      await t.session?.close();
    }
  });

  it('drains on SIGHUP even without another shutdown handler and preserves exit', async () => {
    const existing = new Set(process.listeners('SIGHUP'));
    const exit = vi.spyOn(process, 'exit').mockReturnValueOnce(undefined as never);
    const t = setup();
    try {
      const stop = process.listeners('SIGHUP').find((fn) => !existing.has(fn));
      expect(stop).toBeDefined();
      stop?.('SIGHUP');
      await vi.waitFor(() => expect(t.registry.stop).toHaveBeenCalledOnce());
    } finally {
      await t.session?.close();
      exit.mockRestore();
    }
  });
  it('reaches the mesh but never reads the inbox itself', async () => {
    const t = setup();
    await t.session?.startup();
    await vi.waitFor(() => expect(t.called).toContain('workspace_status'));
    // Idle standby and the in-turn checkpoint would both call inbox_wait.
    await t.extensions[0]?.afterRun?.();
    await t.extensions[0]?.afterIteration?.({ signal: undefined });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(t.called).not.toContain('inbox');
    expect(t.called).not.toContain('inbox_wait');
    t.session?.close();
  });

  it('treats the model reading its inbox as the read that clears the banner', async () => {
    const t = setup();
    const read = vi.fn();
    const off = onAgoraInboxRead(read);
    const name = mcpQualifiedToolName('agora-mesh', 'inbox');
    t.events.emit('tool.executed', {
      sessionId: 'sess_A',
      id: 't1',
      name,
      durationMs: 1,
      ok: true,
      output: JSON.stringify({ messages: [{ id: 1, sender_id: 'lead', text: 'approve abc' }] }),
    });
    t.events.emit('tool.executed', {
      sessionId: 'sess_A',
      id: 't2',
      name: 'bash',
      durationMs: 1,
      ok: true,
      output: '{}',
    });
    expect(read).toHaveBeenCalledTimes(1);
    off();
    t.session?.close();
  });
});

describe('reading mesh tool output', () => {
  it('finds the messages in plain or structured rendered results', () => {
    const body = { messages: [{ message_id: 'm1', from_agent_id: 'lead', body: 'approve abc' }] };
    expect(inboxEntries(parseMeshToolOutput(JSON.stringify(body)))).toMatchObject([
      { id: 'm1', to: 'lead', text: 'approve abc' },
    ]);
    const structured = `Read 1 message.\n\nStructured result:\n${JSON.stringify(body, null, 2)}`;
    expect(inboxEntries(parseMeshToolOutput(structured))).toMatchObject([
      { id: 'm1', to: 'lead', text: 'approve abc' },
    ]);
    expect(parseMeshToolOutput('not json')).toBeUndefined();
  });
});
it('A7 retires only the adopted mesh on host close exactly once', async () => {
  const t = setup();
  await t.session?.startup();
  await vi.waitFor(() => expect(t.called).toContain('workspace_status'));
  await t.session?.close();
  await t.session?.close();
  expect(t.registry.stop).toHaveBeenCalledExactlyOnceWith('agora-mesh');
});
