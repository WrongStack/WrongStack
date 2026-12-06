import { LoomError } from '../../errors.js';
import { renderText } from '../../expr/template.js';
import type { KanbanNodeDef } from '../../types.js';
import type { NodeContext, NodeOutcome } from './context.js';

/**
 * Board operations from a pipeline. The target task is `task:` (and `board:`)
 * when given, otherwise the run's subject: the Kanban task a queue trigger
 * claimed for this run.
 */
export async function runKanbanNode(ctx: NodeContext): Promise<NodeOutcome> {
  const node = ctx.node as KanbanNodeDef;
  const kanban = ctx.ports.kanban;
  if (!kanban) throw new LoomError('unsupported', 'This host cannot reach the Kanban board');
  const field = (key: string): string | undefined => {
    const value = node[key];
    return typeof value === 'string' && value.trim()
      ? renderText(value, ctx.scope).trim()
      : undefined;
  };
  const subject = ctx.meta.subject;
  const boardId = field('board') ?? subject?.boardId;
  const sessionId = `loom:${ctx.meta.runId}`;
  if (!boardId)
    throw new LoomError(
      'validation',
      `kanban '${ctx.id}': set board: (this run has no Kanban subject)`,
    );

  if (node.op === 'create') {
    const title = field('title') as string;
    const description = field('description');
    const columnId = field('column');
    const { taskId } = await kanban.create(
      boardId,
      { title, ...(description ? { description } : {}), ...(columnId ? { columnId } : {}) },
      sessionId,
    );
    return { ok: true, output: { boardId, taskId } };
  }

  const taskId =
    field('task') ?? (subject && subject.boardId === boardId ? subject.taskId : undefined);
  if (!taskId)
    throw new LoomError(
      'validation',
      `kanban '${ctx.id}': set task: (this run has no Kanban subject on board ${boardId})`,
    );
  switch (node.op) {
    case 'note':
      await kanban.note(boardId, taskId, field('text') as string, sessionId);
      break;
    case 'link':
      await kanban.link(
        boardId,
        taskId,
        { url: field('url') as string, title: field('title') ?? 'Loom' },
        sessionId,
      );
      break;
    case 'move':
      await kanban.move(boardId, taskId, field('column') as string, sessionId);
      break;
  }
  return { ok: true, output: { boardId, taskId, op: node.op } };
}
