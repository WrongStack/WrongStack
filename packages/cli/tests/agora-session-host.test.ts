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
  return { session, called, events, extensions };
}

describe('Agora session in host mode', () => {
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
