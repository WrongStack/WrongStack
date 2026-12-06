import { LoomError } from '../../errors.js';
import { runAgentNode } from './agent.js';
import { runCheckNode, runSetNode, runSwitchNode } from './basic.js';
import type { NodeContext, NodeOutcome } from './context.js';
import { runApprovalNode, runMapNode, runPipelineNode } from './flow.js';
import { runHttpNode, runNotifyNode, runWaitNode } from './io.js';
import { runKanbanNode } from './kanban.js';
import { runScriptNode } from './script.js';

/** One executor per node type; a type without one validates as "not available yet". */
export function runNode(ctx: NodeContext): Promise<NodeOutcome> {
  switch (ctx.node.type) {
    case 'agent':
    case 'llm':
      return runAgentNode(ctx);
    case 'check':
      return runCheckNode(ctx);
    case 'set':
      return runSetNode(ctx);
    case 'switch':
      return runSwitchNode();
    case 'approval':
      return runApprovalNode(ctx);
    case 'pipeline':
      return runPipelineNode(ctx);
    case 'map':
      return runMapNode(ctx);
    case 'wait':
      return runWaitNode(ctx);
    case 'notify':
      return runNotifyNode(ctx);
    case 'http':
      return runHttpNode(ctx);
    case 'kanban':
      return runKanbanNode(ctx);
    case 'script':
      return runScriptNode(ctx);
    default:
      throw new LoomError(
        'unsupported',
        `Node type '${(ctx.node as { type: string }).type}' is not available in this build`,
      );
  }
}
