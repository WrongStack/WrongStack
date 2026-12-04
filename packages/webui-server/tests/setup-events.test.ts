import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import type { Context } from '@wrongstack/core/agent';
import type { SessionEventBridge } from '@wrongstack/core/storage';
import { describe, expect, it, vi } from 'vitest';
import { setupEvents } from '../src/server/setup-events.js';

// Mock the kanban IPC boundary. The CodeMap test below passes a `projectRoot`,
// which makes setupEvents wire the REAL kanban daemon IPC: a named-pipe
// connect, a detached daemon spawn when nothing answers, and a retry loop
// that races this file's synchronous `dispose()`. A connect that succeeds
// after dispose leaves a ref'd socket in the kanban client's process-wide
// connection cache — unreachable from `dispose()` — and the runner then
// never exits after the last assertion. Every other kanban-touching test in
// this suite mocks the same boundary for the same reason.
vi.mock('@wrongstack/kanban', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@wrongstack/kanban')>()),
  bridgeKanbanSupervisor: vi.fn(() => vi.fn()),
  getServerKanbanStore: vi.fn(() => ({ getBoard: vi.fn(), listBoards: vi.fn() })),
  recordTaskFileActivity: vi.fn(async () => false),
}));

describe('setupEvents session scoping', () => {
  it('broadcasts the human deadline and retires a prompt after Brain resolves it', () => {
    const events = new EventBus();
    const broadcast = vi.fn();
    const pendingConfirms = new Map();
    const dispose = setupEvents({
      events,
      broadcast,
      clients: new Map(),
      config: {},
      context: {
        session: { id: 'session-live' },
        todos: [],
        state: { onChange: vi.fn(), revision: 0 },
      } as unknown as Context,
      pendingConfirms,
    });

    events.emit('tool.confirm_needed', {
      sessionId: 'session-live',
      tool: {
        name: 'bash',
        description: 'shell',
        inputSchema: { type: 'object' },
        permission: 'confirm',
        mutating: true,
        execute: vi.fn(),
      },
      input: { command: 'rm -rf /' },
      toolUseId: 'confirm-brain',
      suggestedPattern: 'rm -rf /',
      riskTier: 'destructive',
      deadlineAt: 120_000,
      resolve: vi.fn(),
    });

    expect(pendingConfirms.has('confirm-brain')).toBe(true);
    expect(broadcast).toHaveBeenCalledWith(
      expect.any(Map),
      expect.objectContaining({
        type: 'tool.confirm_needed',
        payload: expect.objectContaining({ deadlineAt: 120_000 }),
      }),
    );

    events.emit('tool.confirm_resolved', {
      sessionId: 'session-live',
      toolUseId: 'confirm-brain',
      toolName: 'bash',
      decision: 'no',
      source: 'brain_timeout',
    });

    expect(pendingConfirms.has('confirm-brain')).toBe(false);
    expect(broadcast).toHaveBeenCalledWith(
      expect.any(Map),
      expect.objectContaining({
        type: 'tool.confirm_resolved',
        payload: expect.objectContaining({ id: 'confirm-brain', source: 'brain_timeout' }),
      }),
    );
    dispose();
  });

  it('preserves the actual saved rule and its readable scope on the wire', () => {
    const events = new EventBus();
    const broadcast = vi.fn();
    const dispose = setupEvents({
      events,
      broadcast,
      clients: new Map(),
      config: {},
      context: {
        session: { id: 'session-live' },
        todos: [],
        state: { onChange: vi.fn(), revision: 0 },
      } as unknown as Context,
      pendingConfirms: new Map(),
    });
    try {
      const record = {
        sessionId: 'session-live',
        tool: 'exec',
        pattern: 'wrongstack-approval:v1:command:hash',
        displayPattern: 'uv (any arguments)',
        scope: 'command' as const,
        decision: 'always' as const,
      };
      events.emit('trust.persisted', record);
      expect(broadcast).toHaveBeenCalledWith(expect.any(Map), {
        type: 'trust.persisted',
        payload: expect.objectContaining(record),
      });
    } finally {
      dispose();
    }
  });

  it('forwards passive Chimera report notices to every browser surface', () => {
    const events = new EventBus();
    const broadcast = vi.fn();
    const dispose = setupEvents({
      events,
      broadcast,
      clients: new Map(),
      config: {},
      context: {
        session: { id: 'session-live' },
        todos: [],
        state: { onChange: vi.fn(), revision: 0 },
      } as unknown as Context,
      pendingConfirms: new Map(),
    });

    events.emitCustom('chimera.report_available', {
      sessionId: 'session-live',
      reportId: 'report-1',
      message: '🦂 Chimera report ready. No follow-up started.',
    });

    expect(broadcast).toHaveBeenCalledWith(
      expect.any(Map),
      expect.objectContaining({
        type: 'chimera.report_available',
        payload: expect.objectContaining({ reportId: 'report-1' }),
      }),
    );
    dispose();
  });

  it('only appends audit events for the active session', () => {
    const events = new EventBus();
    const append = vi.fn(async (_event: unknown) => {});
    const dispose = setupEvents({
      events,
      broadcast: () => {},
      clients: new Map(),
      config: {},
      context: {
        session: { id: '2026-06-29/sess_active' },
        todos: [],
        state: { onChange: vi.fn(), revision: 0 },
      } as unknown as Context,
      pendingConfirms: new Map(),
      sessionBridge: { append } as unknown as SessionEventBridge,
    });

    events.emit('provider.retry', {
      sessionId: '2026-06-29/sess_other',
      providerId: 'openai',
      attempt: 1,
      delayMs: 100,
      status: 429,
      description: 'rate limited',
    });
    events.emit('provider.retry', {
      sessionId: '2026-06-29/sess_active',
      providerId: 'openai',
      attempt: 2,
      delayMs: 200,
      status: 429,
      description: 'rate limited again',
      errorBody: {
        type: 'rate_limit_exceeded',
        message: 'rate limited again',
        raw: '{"type":"error"}',
      },
    });

    expect(append).toHaveBeenCalledTimes(1);
    expect(append.mock.calls[0]?.[0]).toMatchObject({
      type: 'provider_retry',
      attempt: 2,
      errorBody: {
        type: 'rate_limit_exceeded',
        message: 'rate limited again',
        raw: '{"type":"error"}',
      },
    });
    dispose();
  });

  it('broadcasts attributed tool targets and raw filesystem events to CodeMap', () => {
    const events = new EventBus();
    const broadcast = vi.fn();
    const projectRoot = path.resolve('D:/repo');
    const dispose = setupEvents({
      events,
      broadcast,
      clients: new Map(),
      config: {},
      context: {
        projectRoot,
        session: { id: 'session-live' },
        todos: [],
        state: { onChange: vi.fn(), revision: 0 },
      } as unknown as Context,
      pendingConfirms: new Map(),
    });

    events.emit('tool.started', {
      sessionId: 'session-live',
      traceId: 'trace-live',
      agentId: 'agent-live',
      agentName: 'IMPLEMENTER',
      id: 'tool-live',
      name: 'read',
      input: { path: 'src/agent.ts', offset: 12, limit: 4 },
    });
    events.emit('file.activity', {
      filePath: path.join(projectRoot, 'src/agent.ts'),
      operation: 'edit',
      phase: 'changed',
      source: 'watcher',
      at: 123,
    });
    events.emit('tool.progress', {
      sessionId: 'session-live',
      traceId: 'trace-live',
      agentId: 'agent-live',
      agentName: 'IMPLEMENTER',
      id: 'tool-live',
      name: 'read',
      event: {
        type: 'file_changed',
        path: 'src/generated.ts',
        operation: 'write',
        line: 9,
      },
    });
    events.emit('subagent.tool_started', {
      sessionId: 'session-live',
      agentSessionId: 'session-worker',
      subagentId: 'worker-1',
      agentName: 'WORKER ONE',
      id: 'worker-tool-1',
      name: 'edit',
      input: { path: 'src/worker.ts' },
    });

    expect(broadcast).toHaveBeenCalledWith(
      expect.any(Map),
      expect.objectContaining({
        type: 'tool.started',
        payload: expect.objectContaining({
          sessionId: 'session-live',
          traceId: 'trace-live',
          agentId: 'agent-live',
          agentName: 'IMPLEMENTER',
          fileTargets: [
            {
              filePath: path.join(projectRoot, 'src/agent.ts'),
              operation: 'read',
              line: 12,
              endLine: 15,
            },
          ],
        }),
      }),
    );
    expect(broadcast).toHaveBeenCalledWith(
      expect.any(Map),
      expect.objectContaining({
        type: 'codemap.file_event',
        payload: expect.objectContaining({ source: 'watcher', at: 123 }),
      }),
    );
    expect(broadcast).toHaveBeenCalledWith(
      expect.any(Map),
      expect.objectContaining({
        type: 'tool.progress',
        payload: expect.objectContaining({
          traceId: 'trace-live',
          agentId: 'agent-live',
          event: expect.objectContaining({
            type: 'file_changed',
            path: path.join(projectRoot, 'src/generated.ts'),
            operation: 'write',
            line: 9,
          }),
        }),
      }),
    );
    expect(broadcast).toHaveBeenCalledWith(
      expect.any(Map),
      expect.objectContaining({
        type: 'codemap.tool_started',
        payload: expect.objectContaining({
          sessionId: 'session-worker',
          parentSessionId: 'session-live',
          agentId: 'worker-1',
          agentName: 'WORKER ONE',
          id: 'worker-tool-1',
          fileTargets: [
            expect.objectContaining({
              filePath: path.join(projectRoot, 'src/worker.ts'),
              operation: 'edit',
            }),
          ],
        }),
      }),
      // Delivered to the PARENT tab. `payload.sessionId` names the subagent's
      // own session so CodeMap can attribute the node, but no tab subscribes
      // to a subagent session — routing on it dropped the event at the wire.
      'session-live',
    );
    dispose();
  });
});

describe('setupEvents worklist board pairing', () => {
  /** The root context's board belongs to whichever tab is foreground; the
   *  event's board belongs to the session that produced the event. The two
   *  diverge the moment a second tab is open — broadcasting root's board
   *  under the event's session id is how one tab's worklist showed another
   *  tab's todos mid-update. */
  const ROOT_BOARD = [{ id: 'r1', content: 'root board', status: 'pending' as const }];
  const B_BOARD = [{ id: 'b1', content: 'tab B board', status: 'in_progress' as const }];

  function hostContext(): Context {
    return {
      session: { id: 'sess-a' },
      todos: ROOT_BOARD,
      sideEffects: [],
      meta: {},
    } as unknown as Context;
  }

  const todosFrames = (
    broadcast: ReturnType<typeof vi.fn>,
  ): Array<{ payload: { sessionId?: string; todos?: unknown[] } }> =>
    broadcast.mock.calls
      .map(([, msg]) => msg as { type: string; payload: { sessionId?: string; todos?: unknown[] } })
      .filter((msg) => msg.type === 'todos.updated');

  it('routes a provider checklist to the tab that owns it', () => {
    const events = new EventBus();
    const broadcast = vi.fn();
    const dispose = setupEvents({
      events,
      broadcast,
      clients: new Map(),
      config: {},
      context: hostContext(),
      pendingConfirms: new Map(),
    });
    try {
      events.emit('provider.todos_updated', {
        sessionId: 'sess-b',
        ctx: { session: { id: 'sess-b' } } as unknown as Context,
        todos: B_BOARD,
        revision: 12,
      });
      expect(broadcast).toHaveBeenCalledWith(
        expect.any(Map),
        { type: 'todos.updated', payload: { sessionId: 'sess-b', todos: B_BOARD, revision: 12 } },
        'sess-b',
      );
      expect(todosFrames(broadcast)).toHaveLength(1);
    } finally {
      dispose();
    }
  });

  it("a foreign session's todo event broadcasts THAT session's board", () => {
    const events = new EventBus();
    const broadcast = vi.fn();
    const dispose = setupEvents({
      events,
      broadcast,
      clients: new Map(),
      config: {},
      context: hostContext(),
      pendingConfirms: new Map(),
      sessionContext: (id) =>
        id === 'sess-b'
          ? ({
              session: { id: 'sess-b' },
              todos: B_BOARD,
              sideEffects: [],
              meta: {},
            } as unknown as Context)
          : undefined,
    });
    try {
      events.emit('tool.executed', {
        sessionId: 'sess-b',
        id: 't1',
        name: 'todo',
        ok: true,
        durationMs: 1,
      });
      const frames = todosFrames(broadcast);
      expect(frames).toHaveLength(1);
      expect(frames[0]!.payload.sessionId).toBe('sess-b');
      expect(frames[0]!.payload.todos).toEqual(B_BOARD);
    } finally {
      dispose();
    }
  });

  it('an unresolvable foreign session broadcasts no board at all', () => {
    const events = new EventBus();
    const broadcast = vi.fn();
    const dispose = setupEvents({
      events,
      broadcast,
      clients: new Map(),
      config: {},
      context: hostContext(),
      pendingConfirms: new Map(),
    });
    try {
      events.emit('tool.executed', {
        sessionId: 'sess-b',
        id: 't1',
        name: 'todo',
        ok: false,
        settlement: 'blocked_by_hook',
        durationMs: 1,
      });
      expect(todosFrames(broadcast)).toEqual([]);
      expect(broadcast.mock.calls.map(([, msg]) => msg)).toContainEqual(
        expect.objectContaining({
          type: 'tool.executed',
          payload: expect.objectContaining({ id: 't1', ok: false, blockedByHook: true }),
        }),
      );
    } finally {
      dispose();
    }
  });

  it("the root session's own event keeps the root board", () => {
    const events = new EventBus();
    const broadcast = vi.fn();
    const dispose = setupEvents({
      events,
      broadcast,
      clients: new Map(),
      config: {},
      context: hostContext(),
      pendingConfirms: new Map(),
      sessionContext: () => undefined,
    });
    try {
      events.emit('tool.executed', {
        sessionId: 'sess-a',
        id: 't1',
        name: 'todo',
        ok: true,
        durationMs: 1,
      });
      const frames = todosFrames(broadcast);
      expect(frames).toHaveLength(1);
      expect(frames[0]!.payload.sessionId).toBe('sess-a');
      expect(frames[0]!.payload.todos).toEqual(ROOT_BOARD);
    } finally {
      dispose();
    }
  });

  it("scopes leader subagent spawned and ctx_pct events to each session's own context", () => {
    const events = new EventBus();
    const broadcast = vi.fn();
    const rootCtx = {
      session: { id: 'sess-a' },
      provider: { id: 'openai', capabilities: { maxContext: 100_000 } },
      model: 'gpt-4o',
      tokenCounter: {
        estimateCost: () => ({
          input: 0.01,
          output: 0.02,
          cacheRead: 0,
          cacheWrite: 0,
          total: 0.03,
        }),
      },
      todos: ROOT_BOARD,
      sideEffects: [],
      meta: {},
    } as unknown as Context;
    const tabBCtx = {
      session: { id: 'sess-b' },
      provider: { id: 'anthropic', capabilities: { maxContext: 200_000 } },
      model: 'claude-3-7-sonnet',
      tokenCounter: {
        estimateCost: () => ({
          input: 0.1,
          output: 0.15,
          cacheRead: 0,
          cacheWrite: 0,
          total: 0.25,
        }),
      },
      todos: B_BOARD,
      sideEffects: [],
      meta: {},
    } as unknown as Context;

    const dispose = setupEvents({
      events,
      broadcast,
      clients: new Map(),
      config: {},
      context: rootCtx,
      pendingConfirms: new Map(),
      sessionContext: (id) => (id === 'sess-b' ? tabBCtx : undefined),
    });

    try {
      events.emit('iteration.started', { sessionId: 'sess-a', index: 0, ctx: {} as never });
      events.emit('iteration.started', { sessionId: 'sess-b', index: 0, ctx: {} as never });
      events.emit('provider.response', {
        sessionId: 'sess-b',
        content: 'done',
        usage: { input: 50_000, output: 100 },
        ctx: tabBCtx,
        stopReason: 'end_turn',
      } as never);

      const subagentPayloads = broadcast.mock.calls
        .map(([, msg]) => msg as { type: string; payload: Record<string, unknown> })
        .filter((msg) => msg.type === 'subagent.event')
        .map((msg) => msg.payload);

      expect(subagentPayloads).toContainEqual(
        expect.objectContaining({
          kind: 'spawned',
          sessionId: 'sess-a',
          subagentId: 'leader',
          provider: 'openai',
          model: 'gpt-4o',
          description: 'Main agent session (sess-a)',
        }),
      );
      expect(subagentPayloads).toContainEqual(
        expect.objectContaining({
          kind: 'spawned',
          sessionId: 'sess-b',
          subagentId: 'leader',
          provider: 'anthropic',
          model: 'claude-3-7-sonnet',
          description: 'Main agent session (sess-b)',
        }),
      );
      expect(subagentPayloads).toContainEqual(
        expect.objectContaining({
          kind: 'ctx_pct',
          sessionId: 'sess-b',
          subagentId: 'leader',
          load: 0.25,
          rawLoad: 0.25,
          tokens: 50_000,
          maxContext: 200_000,
          costUsd: 0.25,
        }),
      );
    } finally {
      dispose();
    }
  });
});
