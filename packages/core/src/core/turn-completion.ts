import { RUN_ANSWER_META_KEY } from '@wrongstack/contracts/types/multi-agent';
import { formatTodosForModel, hasKanbanBoundTodos, hasOpenTodos } from '../utils/todos-format.js';
import type { AgentInternals } from './agent-internals.js';
import { readNextStepsMode } from './next-steps-required.js';

type Decision = { kind: 'steer'; message: string } | { kind: 'continue' } | { kind: 'finish' };

/** One per run. Completing the policy still requires the loop's final ADR check. */
export function createTurnCompletionPolicy() {
  let todoSteers = 0;
  let extensionSteers = 0;
  return async function decide(input: {
    todo: () => string | undefined;
    extension: () => Promise<string | undefined | null>;
    continueRequested: boolean;
  }): Promise<Decision> {
    const todo = todoSteers < 2 ? input.todo() : undefined;
    if (todo) {
      todoSteers++;
      return { kind: 'steer', message: todo };
    }
    const extension = extensionSteers < 3 ? await input.extension() : undefined;
    if (extension) {
      extensionSteers++;
      return { kind: 'steer', message: extension };
    }
    return input.continueRequested ? { kind: 'continue' } : { kind: 'finish' };
  };
}

/** The answer a tool left for this run, taken so that the next run starts clean. */
export function takeRunAnswer(ctx: Pick<AgentInternals['ctx'], 'meta'>): string | undefined {
  const answer = ctx.meta[RUN_ANSWER_META_KEY];
  delete ctx.meta[RUN_ANSWER_META_KEY];
  return typeof answer === 'string' ? answer : undefined;
}

export function todoReconciliation(
  a: AgentInternals,
  providerId: Parameters<typeof readNextStepsMode>[1],
): string | undefined {
  if (a.ctx.agentId !== 'leader' || a.tools.get('todo') === undefined || !hasOpenTodos(a.ctx.todos))
    return;
  return (
    '[todo-reconciliation] The live todo/Kanban list still has open work, but you tried to end the turn without reconciling it. ' +
    'Call the `todo` tool now with the complete current list. Mark work you actually finished as completed (and any obsolete or out-of-scope items as cancelled); if all requested work is already done, mark every item completed so the turn can end immediately. ' +
    'Only if an item is genuinely unfinished, put that one item in_progress, leave the rest pending, and continue doing the work before answering; do not merely repeat the previous final response' +
    (readNextStepsMode(a, providerId) === 'off' ? '' : ' or emit <nextsteps>') +
    '.\nCanonical live list:\n' +
    formatTodosForModel(a.ctx.todos) +
    (hasKanbanBoundTodos(a.ctx.todos)
      ? '\nEach <kanban board/task> binding must be resent verbatim as `kanbanBoardId`/`kanbanTaskId`; a row without it is not applied to its card.'
      : '')
  );
}
