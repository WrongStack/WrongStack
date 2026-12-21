import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import type { Agent } from '@wrongstack/core/agent';
import { mcpQualifiedToolName } from '@wrongstack/core/utils';
import type { MCPRegistry } from '@wrongstack/mcp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAgoraHostForTests } from '../src/agora/host-protocol.js';
import { AgoraStateReporter, installHostStateReports } from '../src/agora/host-report.js';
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

function setup(selfId?: string) {
  const called: string[] = [];
  const client = {
    callTool: vi.fn(async (name: string) => {
      called.push(name);
      const body =
        name === 'workspace_status' && selfId
          ? { agents: [{ id: selfId, you: true }] }
          : { ok: true, messages: [] };
      return { content: [{ type: 'text', text: JSON.stringify(body) }] };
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
  const notify = vi.fn();
  const session = installAgoraSession({
    registry,
    agent,
    cwd: stateDir,
    stateDir,
    interactive: true,
    notify,
    hostMode: true,
  });
  registry.stop = vi.fn(async () => {});
  return { session, called, events, extensions, registry, notify };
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
    // The signal exits without returning through execute, so the stop
    // handler itself must send Agora's done before process.exit.
    const sent: string[] = [];
    const reports = installHostStateReports({
      events: new EventBus(),
      sessionId: () => 'sess_A',
      reporter: new AgoraStateReporter(
        async (r) => {
          sent.push(`${r.state}:${r.event}:exited=${exit.mock.calls.length > 0}`);
          return { accepted: true };
        },
        { sleep: async () => {} },
      ),
    });
    const t = setup();
    try {
      const stop = process.listeners('SIGHUP').find((fn) => !existing.has(fn));
      expect(stop).toBeDefined();
      stop?.('SIGHUP');
      await vi.waitFor(() => expect(t.registry.stop).toHaveBeenCalledOnce());
      await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(129));
      expect(sent).toEqual(['idle:session_start:exited=false', 'done:exit:exited=false']);
    } finally {
      await t.session?.close();
      await reports.close();
      exit.mockRestore();
    }
  });
  it('sends done on SIGTERM when the graceful shutdown owns the exit', async () => {
    // Agora stops a run with SIGTERM; the session registry's graceful
    // shutdown also listens and exits, so this handler must not wait for it.
    const graceful = vi.fn();
    process.on('SIGTERM', graceful);
    const existing = new Set(process.listeners('SIGTERM'));
    const exit = vi.spyOn(process, 'exit');
    const sent: string[] = [];
    const reports = installHostStateReports({
      events: new EventBus(),
      sessionId: () => 'sess_A',
      reporter: new AgoraStateReporter(
        async (r) => {
          sent.push(`${r.state}:${r.event}`);
          return { accepted: true };
        },
        { sleep: async () => {} },
      ),
    });
    const t = setup();
    try {
      const stop = process.listeners('SIGTERM').find((fn) => !existing.has(fn));
      expect(stop).toBeDefined();
      stop?.('SIGTERM');
      await vi.waitFor(() => expect(sent).toContain('done:exit'));
      expect(exit).not.toHaveBeenCalled();
    } finally {
      process.off('SIGTERM', graceful);
      await t.session?.close();
      await reports.close();
      exit.mockRestore();
    }
  });

  it('names the mesh identity once, not again when the header already did', async () => {
    const said = async (launchId: string | undefined, meshId: string) => {
      resetAgoraHostForTests({ source: 'env', agentId: launchId });
      const t = setup(meshId);
      try {
        await t.session?.startup();
        await vi.waitFor(() => expect(t.called).toContain('workspace_status'));
        return t.notify.mock.calls.map(([line]) => line);
      } finally {
        await t.session?.close();
        resetAgoraHostForTests();
      }
    };
    expect(await said('agent-7', 'agent-7')).not.toContain('Started by Agora as agent-7');
    expect(await said(undefined, 'agent-7')).toContain('Started by Agora as agent-7');
    expect(await said('agent-1', 'agent-7')).toContain('Started by Agora as agent-7');
  });

  it('tries a mesh the registry gave up on again when a turn starts', async () => {
    const t = setup();
    t.registry.describe = () =>
      [{ name: 'agora-mesh', enabled: true, state: 'failed', toolCount: 0, tools: [] }] as never;
    await t.extensions[0]?.beforeRun?.({ session: { id: 'sess_A' } }, { text: 'hi' });
    expect(t.registry.ensureConnected).toHaveBeenCalledWith('agora-mesh');
    await t.session?.close();
  });

  it('retries a failed mesh while idle, less often each time, until the run closes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const t = setup();
      t.registry.describe = () =>
        [{ name: 'agora-mesh', enabled: true, state: 'failed', toolCount: 0, tools: [] }] as never;
      const connect = vi.mocked(t.registry.ensureConnected);
      vi.advanceTimersByTime(60_000);
      expect(connect).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(119_000);
      expect(connect).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1_000);
      expect(connect).toHaveBeenCalledTimes(2);
      const closed = t.session?.close();
      vi.advanceTimersByTime(3_600_000);
      expect(connect).toHaveBeenCalledTimes(2);
      vi.useRealTimers();
      await closed;
    } finally {
      vi.useRealTimers();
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
