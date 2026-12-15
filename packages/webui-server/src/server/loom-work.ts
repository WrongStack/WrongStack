import type { Message, ToolResultBlock, ToolUseBlock } from '@wrongstack/contracts/types';
import { isRecord } from './ws-validation-common.js';

// Read only results the conversation already received. Never query boards, claim
// work, or interpret a worker's prose as a request to execute a workflow.
interface Work {
  source: 'Goal' | 'SDD' | 'Kanban' | 'Fleet';
  workRef: string;
  task: string;
}

function identifier(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(value);
}

function object(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : undefined;
  } catch {
    // A clipped or compacted result isn't evidence of a particular task.
    return undefined;
  }
}

function cardWork(use: ToolUseBlock, content: string): Work[] {
  const { action, boardId, taskId } = use.input;
  if (action !== 'get_task' || !identifier(boardId) || !identifier(taskId)) return [];
  const data = object(content);
  const card = data?.['task'];
  if (data?.['ok'] !== true || !isRecord(card)) return [];
  const id = card['id'];
  const title = card['title'];
  const status = card['status'];
  if (
    !identifier(id) ||
    !id.startsWith(taskId) ||
    typeof title !== 'string' ||
    (status !== 'ready' && status !== 'pending') ||
    card['park'] ||
    card['assignment'] ||
    card['assignedAgent'] ||
    card['assignee'] ||
    card['mergedIntoTaskId']
  )
    return [];
  const origin = card['origin'];
  const system = isRecord(origin) ? origin['system'] : undefined;
  const source = system === 'goal' ? 'Goal' : system === 'sdd' ? 'SDD' : 'Kanban';
  const workRef = `${source.toLowerCase()}:${boardId}:${id}`;
  if (workRef.length > 200) return [];
  const description = card['description'];
  return [
    {
      source,
      workRef,
      task: typeof description === 'string' ? `${title} ${description}` : title,
    },
  ];
}

function fleetWork(use: ToolUseBlock, content: string): Work[] {
  const ids = use.input['taskIds'];
  if (!Array.isArray(ids) || ids.length > 100) return [];
  // The generic serializer renders await_tasks as a header and one JSON row
  // per task. Read only intact rows in the completed/results section.
  const [header, section, ...rows] = content.split('\n', 23);
  if (
    !header?.startsWith('await_tasks') ||
    section !== (use.input['mode'] === 'any' ? 'completed:' : 'results:')
  )
    return [];
  const work: Work[] = [];
  for (const row of rows) {
    if (!row.startsWith('{')) break;
    const result = object(row);
    const id = result?.['taskId'];
    const report = result?.['report'];
    if (
      !identifier(id) ||
      !ids.includes(id) ||
      result?.['status'] !== 'success' ||
      !isRecord(report) ||
      (report['completion'] !== undefined && report['completion'] !== 'complete')
    )
      continue;
    const steps = report['suggested_next_steps'];
    if (!Array.isArray(steps)) continue;
    for (const task of steps.slice(0, 5)) {
      if (typeof task === 'string') work.push({ source: 'Fleet', workRef: `fleet:${id}`, task });
    }
  }
  return work;
}

export function loomWork(use: ToolUseBlock, result: ToolResultBlock): Work[] {
  if (
    use.id !== result.tool_use_id ||
    use.name !== result.name ||
    result.is_error ||
    result.content.length > 65536
  )
    return [];
  if (use.name === 'kanban') return cardWork(use, result.content);
  if (use.name === 'await_tasks') return fleetWork(use, result.content);
  return [];
}

/** A work link is attribution, never a capability. Reconstruct it from nearby
 * paired calls instead of accepting arbitrary model-supplied source details. */
export function observedWorkRef(messages: readonly Message[] | undefined, value: string): boolean {
  if (!messages) return false;
  const [, boardId, cardId] = value.split(':');
  for (let i = messages.length - 1; i >= Math.max(1, messages.length - 24); i--) {
    const reply = messages[i];
    if (reply?.origin === 'user_input') break;
    const request = messages[i - 1];
    if (
      reply?.role !== 'user' ||
      request?.role !== 'assistant' ||
      !Array.isArray(request.content) ||
      !Array.isArray(reply.content)
    )
      continue;
    for (const use of request.content.slice(0, 16).reverse()) {
      if (use.type !== 'tool_use' || (use.name !== 'kanban' && use.name !== 'await_tasks'))
        continue;
      const result = reply.content.find(
        (b) => b.type === 'tool_result' && b.tool_use_id === use.id,
      );
      if (result?.type === 'tool_result' && loomWork(use, result).some((w) => w.workRef === value))
        return true;
      // A newer lookup or mutation of this card supersedes older evidence,
      // even when the new result is unavailable or no longer eligible.
      const target = use.input['taskId'];
      if (
        use.name === 'kanban' &&
        use.input['boardId'] === boardId &&
        identifier(target) &&
        cardId?.startsWith(target)
      )
        return false;
    }
  }
  return false;
}
