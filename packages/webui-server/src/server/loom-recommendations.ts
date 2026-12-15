import type { Tool } from '@wrongstack/contracts/types';
import {
  eligibleLoomTask as eligibleTask,
  recommendLoomWorkflow as recommendWorkflow,
} from '@wrongstack/webui-protocol';
import { loomWork } from './loom-work.js';

export { recommendWorkflow };

export const loomTurnGuidance: NonNullable<Tool['turnGuidance']> = {
  requiredTools: ['loom_inspect', 'loom_run'],
  permissionInput: {},
  async create({ task, signal }) {
    signal.throwIfAborted();
    const eligible = !process.env['WRONGSTACK_LOOM_NODE'] && eligibleTask(task);
    const suggestion = eligible ? recommendWorkflow(eligible) : undefined;
    let finished = !eligible || !!suggestion;
    return {
      initialNote: suggestion
        ? `[Loom suggestion] ${suggestion.ref}: ${suggestion.reason} If useful, inspect it with loom_inspect and explain the choice. Review inputs and checks before asking to run. This is not authorization.`
        : null,
      afterTools(uses, results, settlements) {
        if (uses.some((use) => use.name.startsWith('loom_'))) finished = true;
        if (finished || !settlements || signal.aborted) return null;
        for (const use of uses.slice(0, 16)) {
          if (settlements.get(use.id) !== 'completed') continue;
          const result = results.find((item) => item.tool_use_id === use.id);
          if (!result) continue;
          for (const work of loomWork(use, result)) {
            const match = recommendWorkflow(work.task);
            if (!match) continue;
            finished = true;
            return (
              '[Loom suggestion] ' +
              work.source +
              ' follow-up: ' +
              match.ref +
              '. ' +
              match.reason +
              ' Check scope and ownership first. If relevant, use loom_inspect and explain the choice. Only with human confirmation, link loom_run with workRef=' +
              work.workRef +
              '. Report loom_result evidence to the owner; do not close the task automatically.'
            );
          }
        }
        return null;
      },
    };
  },
};
