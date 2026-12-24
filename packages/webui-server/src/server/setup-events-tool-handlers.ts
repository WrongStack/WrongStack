import type { EventName, Listener } from '@wrongstack/contracts/kernel';
import type { Context } from '@wrongstack/core/agent';
import type { SessionEventBridge } from '@wrongstack/core/storage';
import { recordTaskFileActivity } from '@wrongstack/kanban';
import type { WebSocket } from 'ws';
import { extractCodeMapFileTargets, normalizeCodeMapFileTarget } from './codemap-telemetry.js';
import { openUserInputs } from './open-user-inputs.js';
import type { PendingConfirm } from './pending-confirms.js';
import type { SetupEventProjection } from './setup-event-projection.js';
import type { ConnectedClient, WSServerMessage } from './types.js';

export function registerSetupEventsToolHandlers(options: {
  on: <E extends EventName>(event: E, listener: Listener<E>) => void;
  broadcast: (
    clients: Map<WebSocket, ConnectedClient>,
    msg: WSServerMessage,
    /** Deliver to the tab that owns this session, overriding the id on the
     *  payload. Needed when the payload names a SUBAGENT's session, which no
     *  tab subscribes to. */
    targetSessionId?: string,
  ) => void;
  clients: Map<WebSocket, ConnectedClient>;
  context: Context;
  pendingConfirms: Map<string, PendingConfirm>;
  projection?: SetupEventProjection | undefined;
  sessionPayload: <T extends Record<string, unknown>>(payload: T) => T;
  appendForCurrentSession: (
    sessionId: string | undefined,
    event: Parameters<SessionEventBridge['append']>[0],
  ) => void;
  /**
   * The Context of a NAMED session, without creating one. The state blocks
   * below (todos / tasks / plan / side effects) read a session's OWN stores;
   * the shared root context's stores belong to whichever tab is foreground
   * right now. Hosts without a per-session registry may omit it — an event
   * naming an unresolvable session then broadcasts no board at all instead of
   * mis-paired data.
   */
  sessionContext?: ((sessionId: string) => Context | undefined) | undefined;
}): void {
  const {
    on,
    broadcast,
    clients,
    context,
    pendingConfirms,
    projection,
    sessionPayload,
    appendForCurrentSession,
    sessionContext,
  } = options;
  const scrub = <T>(value: T): T => (projection?.scrubObject?.(value) ?? value) as T;
  const projectRoot = context.projectRoot;

  const openInputs = openUserInputs(pendingConfirms);
  on('user.input_requested', (event) => {
    const payload = sessionPayload({ sessionId: event.sessionId, request: event.request });
    openInputs.set(event.request.id, payload);
    broadcast(clients, { type: 'user.input_requested', payload });
  });
  on('user.input_resolved', (event) => {
    openInputs.delete(event.requestId);
    broadcast(clients, {
      type: 'user.input_resolved',
      payload: sessionPayload({
        sessionId: event.sessionId,
        requestId: event.requestId,
        response: event.response,
        source: event.source,
      }),
    });
  });

  on('tool.started', (e) => {
    projection?.flushAllStreamBuffers?.();
    broadcast(clients, {
      type: 'tool.started',
      payload: sessionPayload({
        sessionId: e.sessionId,
        traceId: e.traceId,
        agentId: e.agentId,
        agentName: e.agentName,
        id: e.id,
        name: e.name,
        input: scrub(e.input),
        fileTargets: extractCodeMapFileTargets(projectRoot || '.', e.name, e.input),
        messageId: `tool_${e.id}`,
      }),
    });
    appendForCurrentSession(e.sessionId, {
      type: 'tool_call_start',
      ts: new Date().toISOString(),
      name: e.name,
      id: e.id,
      input: scrub(e.input),
    });
  });

  on('tool.progress', (e) => {
    const rawProgressPath =
      e.event.path ??
      (typeof e.event.data?.['path'] === 'string' ? e.event.data['path'] : undefined);
    const progressTarget = rawProgressPath
      ? normalizeCodeMapFileTarget(
          projectRoot || '.',
          rawProgressPath,
          e.event.operation ?? 'edit',
          e.event.line,
          e.event.endLine,
        )
      : undefined;
    const progressPayload = sessionPayload({
      sessionId: e.sessionId,
      traceId: e.traceId,
      agentId: e.agentId,
      agentName: e.agentName,
      id: e.id,
      name: e.name,
      event: {
        type: e.event.type,
        text: e.event.text,
        data: e.event.data,
        path: progressTarget?.filePath,
        operation: e.event.operation,
        line: progressTarget?.line,
        endLine: progressTarget?.endLine,
      },
    });
    if (projection?.queueToolProgress) {
      projection.queueToolProgress(progressPayload);
    } else {
      broadcast(clients, {
        type: 'tool.progress',
        payload: progressPayload,
      });
    }
    appendForCurrentSession(e.sessionId, {
      type: 'tool_progress',
      ts: new Date().toISOString(),
      name: e.name,
      id: e.id,
      event: {
        type: e.event.type,
        ...(e.event.text !== undefined ? { text: e.event.text } : {}),
        ...(e.event.data !== undefined ? { data: e.event.data } : {}),
      },
    });
  });

  on('tool.executed', (e) => {
    projection?.flushAllStreamBuffers?.();
    broadcast(clients, {
      type: 'tool.executed',
      payload: sessionPayload({
        sessionId: e.sessionId,
        traceId: e.traceId,
        agentId: e.agentId,
        agentName: e.agentName,
        id: e.id,
        name: e.name,
        durationMs: e.durationMs,
        ok: e.ok,
        ...(e.settlement === 'blocked_by_hook' ? { blockedByHook: true } : {}),
        input: scrub(e.input),
        fileTargets: extractCodeMapFileTargets(projectRoot || '.', e.name, e.input),
        output: scrub(e.output),
        ...(e.sage && e.sage.length > 0 ? { sage: e.sage.map((line) => scrub(line)) } : {}),
        outputBytes: e.outputBytes,
        outputTokens: e.outputTokens,
        outputLines: e.outputLines,
        metadata: e.metadata,
      }),
    });
    appendForCurrentSession(e.sessionId, {
      type: 'tool_call_end',
      ts: new Date().toISOString(),
      name: e.name,
      id: e.id ?? '',
      durationMs: e.durationMs,
      outputSize: e.outputBytes ?? 0,
      ok: e.ok,
      outputBytes: e.outputBytes,
      outputTokens: e.outputTokens,
      outputLines: e.outputLines,
    });
    // Whose stores does this event's board read from? The root context is
    // shared and re-pointed by tab switches, so an event naming ANOTHER
    // session must resolve that session's context — broadcasting root's
    // boards stamped with the event's id is how one tab's worklist showed
    // another tab's todos mid-update. Unresolvable → skip the state blocks
    // entirely: a missing board is refetchable, a mis-paired one is a lie.
    const owning =
      e.sessionId && e.sessionId !== context.session?.id ? sessionContext?.(e.sessionId) : context;
    if (!owning) return;

    broadcast(clients, {
      type: 'todos.updated',
      payload: sessionPayload({ sessionId: e.sessionId, todos: [...owning.todos] }),
    });

    const sideEffects = owning.sideEffects ?? [];
    if (sideEffects.length > 0) {
      broadcast(clients, {
        type: 'side_effects',
        payload: sessionPayload({
          sessionId: e.sessionId,
          sideEffects: sideEffects.slice(-50).map((se) => ({
            toolUseId: se.toolUseId,
            toolName: se.toolName,
            ts: se.ts,
            input: se.input,
            outcome: se.outcome,
            risk: se.risk,
          })),
        }),
      });
    }

    if (e.name === 'task' || e.name === 'plan' || e.name === 'todo') {
      void (async () => {
        try {
          const taskPath = (owning.meta as Record<string, unknown>)['task.path'];
          if (typeof taskPath === 'string' && taskPath) {
            const { loadTasks } = await import('@wrongstack/core/storage');
            const file = await loadTasks(taskPath);
            broadcast(clients, {
              type: 'tasks.updated',
              payload: sessionPayload({ sessionId: e.sessionId, tasks: file?.tasks ?? [] }),
            });
          }
        } catch {
          /* best-effort */
        }
        try {
          const planPath = (owning.meta as Record<string, unknown>)['plan.path'];
          if (typeof planPath === 'string' && planPath) {
            const { loadPlan } = await import('@wrongstack/core/storage');
            const plan = await loadPlan(planPath);
            broadcast(clients, {
              type: 'plan.updated',
              payload: sessionPayload({
                sessionId: e.sessionId,
                plan: plan ?? {
                  version: 1,
                  sessionId: e.sessionId ?? context.session?.id ?? '',
                  updatedAt: new Date().toISOString(),
                  items: [],
                },
              }),
            });
          }
        } catch {
          /* best-effort */
        }
      })();
    }
  });

  on('file.activity', (e) => {
    broadcast(clients, {
      type: 'codemap.file_event',
      payload: sessionPayload(e as unknown as Record<string, unknown>),
    });
  });

  on('codemap.index_updated', (e) => {
    broadcast(clients, {
      type: 'codemap.index_updated',
      payload: sessionPayload(e as unknown as Record<string, unknown>),
    });
  });

  on('file.event', (e) => {
    if (e.scope !== 'task' || !e.boardId || !e.taskId || !projectRoot) return;
    void recordTaskFileActivity(projectRoot, e.boardId, e.taskId, e)
      .then((recorded) => {
        if (recorded) {
          broadcast(clients, {
            type: 'kanban.task.activity.changed',
            payload: { boardId: e.boardId, taskId: e.taskId },
          });
        }
      })
      .catch(() => {});
  });

  on('tool.loop_detected', (e) => {
    broadcast(clients, {
      type: 'tool.loop_detected',
      payload: sessionPayload({
        sessionId: e.sessionId,
        tools: e.tools,
        repeatCount: e.repeatCount,
        iteration: e.iteration,
        kind: e.kind,
        action: e.action,
        scope: e.scope,
      }),
    });
    // A `cut` ends the turn; journal it so a resumed run says WHY it stopped
    // instead of showing a bare `max_iterations`. A `steer` is an in-band
    // nudge the model absorbs — not a timeline event.
    if (e.action === 'steer') return;
    appendForCurrentSession(e.sessionId, {
      type: 'loop_detected',
      ts: new Date().toISOString(),
      tools: e.tools,
      repeatCount: e.repeatCount,
      iteration: e.iteration,
      ...(e.kind !== undefined ? { kind: e.kind } : {}),
      action: 'cut',
    });
  });

  on('trust.persisted', (e) => {
    broadcast(clients, {
      type: 'trust.persisted',
      payload: sessionPayload({
        sessionId: e.sessionId,
        tool: e.tool,
        pattern: e.pattern,
        ...(e.displayPattern !== undefined ? { displayPattern: e.displayPattern } : {}),
        ...(e.scope !== undefined ? { scope: e.scope } : {}),
        decision: e.decision,
      }),
    });
  });

  on('delegate.started', (e) => {
    broadcast(clients, {
      type: 'delegate.started',
      payload: sessionPayload({ sessionId: e.sessionId, target: e.target, task: e.task }),
    });
    // Journaled as well as broadcast: the minutes a leader spends blocked on a
    // subagent left no trace on disk, so a resumed transcript jumped straight
    // over the delegation.
    appendForCurrentSession(e.sessionId, {
      type: 'delegate_started',
      ts: new Date().toISOString(),
      target: e.target,
      task: e.task,
      ...(e.subagentId ? { subagentId: e.subagentId } : {}),
    });
  });

  on('delegate.completed', (e) => {
    broadcast(clients, {
      type: 'delegate.completed',
      payload: sessionPayload({
        sessionId: e.sessionId,
        target: e.target,
        task: e.task,
        ok: e.ok,
        status: e.status,
        summary: e.summary,
        durationMs: e.durationMs,
        iterations: e.iterations,
        toolCalls: e.toolCalls,
        costUsd: e.costUsd,
        subagentId: e.subagentId,
      }),
    });
    appendForCurrentSession(e.sessionId, {
      type: 'delegate_completed',
      ts: new Date().toISOString(),
      target: e.target,
      task: e.task,
      ok: e.ok,
      summary: e.summary,
      durationMs: e.durationMs,
      iterations: e.iterations,
      toolCalls: e.toolCalls,
      ...(e.status !== undefined ? { status: e.status } : {}),
      ...(e.costUsd !== undefined ? { costUsd: e.costUsd } : {}),
      ...(e.subagentId ? { subagentId: e.subagentId } : {}),
    });
  });

  on('tool.confirm_needed', (e) => {
    const id = e.toolUseId ?? `confirm_${Date.now()}`;
    const payload = sessionPayload({
      sessionId: e.sessionId,
      id,
      toolName: e.tool?.name ?? 'unknown',
      input: scrub(e.input),
      suggestedPattern: e.suggestedPattern,
      decisionSource: e.decisionSource,
      riskTier: e.riskTier,
      boundaryReason: e.boundaryReason,
      deadlineAt: e.deadlineAt,
      // Where the call writes (patch/format targets): the TUI lists them as
      // WRITES, and the WebUI prompt can only if they reach it.
      ...(e.writeTargets?.length ? { writeTargets: e.writeTargets } : {}),
    });
    pendingConfirms.set(id, {
      resolve: e.resolve,
      sessionId: e.sessionId,
      decisionSource: e.decisionSource,
      riskTier: e.riskTier,
      boundaryReason: e.boundaryReason,
      payload,
    });
    broadcast(clients, { type: 'tool.confirm_needed', payload });
  });

  on('tool.confirm_resolved', (e) => {
    pendingConfirms.delete(e.toolUseId);
    broadcast(clients, {
      type: 'tool.confirm_resolved',
      payload: sessionPayload({
        sessionId: e.sessionId,
        id: e.toolUseId,
        toolName: e.toolName,
        decision: e.decision,
        source: e.source,
        rationale: e.rationale,
      }),
    });
  });
}
