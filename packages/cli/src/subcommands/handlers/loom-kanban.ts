import type { KanbanTask } from '@wrongstack/kanban';
import type { CronPort, KanbanClaim, KanbanPort, KanbanTaskView } from '@wrongstack/loom';

type KanbanModule = typeof import('@wrongstack/kanban');

let kanbanModule: Promise<KanbanModule> | undefined;
const kb = () => {
  kanbanModule ??= import('@wrongstack/kanban');
  return kanbanModule;
};

function view(boardId: string, task: KanbanTask): KanbanTaskView {
  return {
    id: task.id,
    boardId,
    title: task.title,
    description: task.description ?? '',
    columnId: task.columnId,
    labels: task.labels ?? [],
    successCriteria: (task.successCriteria ?? []).map((c) => c.description),
  };
}

/**
 * Loom's Kanban access, over the same exports every other host uses (each call
 * reaches the project's Kanban daemon). Nothing here claims work on its own: a
 * queue trigger the user armed calls `reserve`.
 */
export function kanbanPort(projectRoot: string): KanbanPort {
  const ctx = (sessionId: string, actor = 'loom') => ({ sessionId, actor });
  return {
    async reserve(query) {
      const K = await kb();
      const reserved = await K.reserveKanbanDispatch(projectRoot, {
        sessionId: query.sessionId,
        ...(query.boardId ? { boardId: query.boardId } : {}),
        ...(query.columnId ? { columnId: query.columnId } : {}),
        ...(query.query ? { query: query.query } : {}),
        leaseTtlMs: query.leaseTtlMs,
      });
      if (!reserved) return null;
      return {
        boardId: reserved.board.id,
        taskId: reserved.task.id,
        leaseId: reserved.lease.leaseId,
        leaseExpiresAt: reserved.lease.leaseExpiresAt,
        task: view(reserved.board.id, reserved.task),
      };
    },
    async start(claim, sessionId, actor) {
      const K = await kb();
      await K.startKanbanDispatch(projectRoot, {
        sessionId,
        boardId: claim.boardId,
        taskId: claim.taskId,
        leaseId: claim.leaseId,
        actor,
      });
    },
    async heartbeat(claim: KanbanClaim, sessionId, leaseExpiresAt) {
      const K = await kb();
      const board = await K.heartbeatTaskAssignment(
        projectRoot,
        claim.boardId,
        claim.taskId,
        { leaseExpiresAt, expectedLeaseId: claim.leaseId },
        ctx(sessionId),
      );
      return board !== null;
    },
    async complete(claim, sessionId, result) {
      const K = await kb();
      const evidence = { ...result.evidence, type: 'url' as const };
      const done = await K.completeKanbanDispatch(projectRoot, {
        sessionId,
        boardId: claim.boardId,
        taskId: claim.taskId,
        leaseId: claim.leaseId,
        actor: result.actor,
        result: result.summary,
        evidence,
      });
      if (!done) throw new Error(`Kanban lease on ${claim.boardId}/${claim.taskId} was lost`);
      // Only managed boards keep the evidence (on the review transition); on any
      // other board the run would leave no trace on the card, so link it.
      if (done.board.lifecycle?.mode !== 'managed') {
        await K.addLinkToTask(projectRoot, claim.boardId, claim.taskId, evidence, ctx(sessionId));
      }
    },
    async fail(claim, sessionId, failure) {
      const K = await kb();
      await K.failKanbanDispatch(projectRoot, {
        sessionId,
        boardId: claim.boardId,
        taskId: claim.taskId,
        leaseId: claim.leaseId,
        actor: failure.actor,
        error: failure.error,
      });
    },
    async note(boardId, taskId, text, sessionId) {
      const K = await kb();
      const board = await K.addNoteToTask(
        projectRoot,
        boardId,
        taskId,
        { author: 'loom', content: text },
        ctx(sessionId),
      );
      if (!board) throw new Error(`Kanban task ${boardId}/${taskId} not found`);
    },
    async link(boardId, taskId, link, sessionId) {
      const K = await kb();
      const board = await K.addLinkToTask(
        projectRoot,
        boardId,
        taskId,
        { ...link, type: 'url' },
        ctx(sessionId),
      );
      if (!board) throw new Error(`Kanban task ${boardId}/${taskId} not found`);
    },
    async create(boardId, task, sessionId) {
      const K = await kb();
      const created = await K.addTask(projectRoot, boardId, task, ctx(sessionId));
      if (!created) throw new Error(`Kanban board ${boardId} not found`);
      return { taskId: created.task.id };
    },
    async move(boardId, taskId, columnId, sessionId) {
      const K = await kb();
      const board = await K.moveTask(
        projectRoot,
        boardId,
        taskId,
        columnId,
        undefined,
        ctx(sessionId),
      );
      if (!board) throw new Error(`Kanban task ${boardId}/${taskId} not found`);
    },
  };
}

/** Cron with Automation's semantics (five fields, IANA time zone). */
export async function cronPort(): Promise<CronPort> {
  const { nextCronTime, validateCronSchedule } = await import('@wrongstack/runtime');
  return {
    validate: (expression, timezone) =>
      validateCronSchedule({ type: 'cron', expression, timezone }),
    next: (expression, timezone, after) =>
      nextCronTime({ type: 'cron', expression, timezone }, after),
  };
}
