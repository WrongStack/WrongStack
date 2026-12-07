import type { TaskSpec, TextBlock, Tool } from '@wrongstack/contracts/types';
import { primeToolFlowApisForTask } from '@wrongstack/toolflow';

const CONTEXT_TEXT_KEYS = ['brief', 'goal', 'objective', 'prompt', 'query', 'summary'] as const;

export interface SubagentToolFlowPrimingInput {
  /** Tools exposed to the model provider for this subagent (must include `tool_script`). */
  providerTools: readonly Tool[];
  /** Full subagent tool catalog callable inside `tool_script`. */
  catalogTools: readonly Tool[];
  /** Delegated task specification used to score task-relevant signatures. */
  task?: Pick<TaskSpec, 'description' | 'context'> | undefined;
  /** Maximum number of inline signatures to prime alongside the namespace index. */
  maxPrimedTools?: number | undefined;
}

function extractTaskText(task?: Pick<TaskSpec, 'description' | 'context'>): string {
  if (!task) return '';
  const parts: string[] = [];
  if (typeof task.description === 'string' && task.description.trim().length > 0) {
    parts.push(task.description.trim());
  }
  if (task.context && typeof task.context === 'object') {
    for (const key of CONTEXT_TEXT_KEYS) {
      const value = task.context[key];
      if (typeof value === 'string' && value.trim().length > 0) {
        parts.push(value.trim());
      }
    }
  }
  return parts.join('\n');
}

/**
 * Build a compact, task-primed ToolFlow API index block for a subagent system
 * prompt when `tool_script` is enabled in its provider toolset.
 *
 * Returns `undefined` when `tool_script` is not enabled or no callable tools
 * exist in the subagent catalog, so non-ToolFlow subagents incur zero overhead.
 */
export function buildSubagentToolFlowPrimingBlock(
  input: SubagentToolFlowPrimingInput,
): TextBlock | undefined {
  const hasToolScript = input.providerTools.some((tool) => tool.name === 'tool_script');
  if (!hasToolScript) return undefined;

  const callableTools = input.catalogTools.filter((tool) => tool.name !== 'tool_script');
  if (callableTools.length === 0) return undefined;

  const taskText = extractTaskText(input.task);
  const primed = primeToolFlowApisForTask(callableTools, taskText, {
    maxPrimedTools: input.maxPrimedTools ?? 8,
  });
  if (primed.prompt.trim().length === 0) return undefined;

  return {
    type: 'text',
    text: [
      '# ToolFlow API Index (task-primed)',
      'Use `tool_script` for multi-step or batch operations. Call `api()` or `api("namespace")` inside `tool_script` to inspect any additional tool signature on demand.',
      '',
      primed.prompt,
    ].join('\n'),
  };
}
