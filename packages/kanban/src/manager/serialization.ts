import { readBoard, summarizeBoard } from '../storage.js';
import type { KanbanBoard, KanbanTaskPriority } from '../types.js';
import type {
  CreateKanbanBoardInput,
  CreateKanbanTaskInput,
  KanbanGenerationInput,
  KanbanSearchInput,
  KanbanSearchResult,
} from '../types-operations.js';
import { matchesKanbanSearch } from './_internal.js';
import { boardPassesKindFilter, resolveKindFilter } from './board-kind-filter.js';
import { listBoards } from './boards.js';

/**
 * @deprecated Renamed to `createBoardFromText` for clarity (no AI involved).
 * Scheduled for removal in the next major version.
 */
export const generateBoardFromDescription = createBoardFromText;

export function createBoardFromText(input: KanbanGenerationInput): CreateKanbanBoardInput {
  let title = input.title;
  if (title === undefined) {
    const desc = input.description;
    if (desc.length > 60) {
      // Never cut through an astral character: this title is persisted
      // verbatim (normalizeBoard) and reaches strict JSON consumers, and a
      // lone surrogate there is ill-formed text (the repo-pinned walk-back,
      // same rule as primitives.truncate / the kanban evidence cut). BMP-only
      // input is unaffected.
      let end = 60;
      const last = desc.charCodeAt(end - 1);
      if (last >= 0xd800 && last <= 0xdbff) end -= 1;
      title = `Kanban: ${desc.slice(0, end)}...`;
    } else {
      title = `Kanban: ${desc}`;
    }
  }
  // Columns are locked to the 5 standard columns. The former column-count /
  // column-title derivation (which also had a bug: `columnCount ?? 4` dropped
  // the "done" column) is gone — every generated board gets the full set.
  return {
    title,
    description: input.context
      ? `${input.description}\n\nContext: ${input.context}`
      : input.description,
    tasks: [],
  };
}

export function parseLinesIntoTasks(
  description: string,
  targetColumnId = 'backlog',
): CreateKanbanTaskInput[] {
  return description
    .split('\n')
    .map((line) => line.replace(/^\s*[-*#]\s*/, '').trim())
    .filter(Boolean)
    .map((title) => ({
      title,
      columnId: targetColumnId,
      priority: 'medium' as KanbanTaskPriority,
    }));
}

export async function searchKanban(
  projectRoot: string,
  input: KanbanSearchInput = {},
): Promise<KanbanSearchResult[]> {
  const results: KanbanSearchResult[] = [];
  for (const boardId of await searchBoardIds(projectRoot, input)) {
    const board = await readBoard(projectRoot, boardId);
    if (!board) continue;
    for (const task of board.tasks) {
      if (!matchesKanbanSearch(board, task, input)) continue;
      results.push({ board: summarizeBoard(board), task });
    }
  }
  return results;
}

/**
 * Which boards a search visits.
 *
 * An explicit `boardId` is a scope, not a kind query — the same rule every
 * board-enumerating surface follows (`getKanbanOrchestrationSnapshot`,
 * `claimReadyTask`): naming a board means that board, even when it is an
 * archive or a session mirror.
 *
 * The enumeration path applies the kind contract `KanbanSearchInput` documents
 * ("session mirrors and archived boards are excluded by default"). It was
 * missing here, so `searchKanban` — and `listReadyTasks`, which is built on it —
 * returned cards from every board while `counts.startable`, `getKanbanWorkbench`
 * and `claimReadyTask` excluded them: the read side offered work the claim side
 * would never hand out.
 */
async function searchBoardIds(projectRoot: string, input: KanbanSearchInput): Promise<string[]> {
  if (input.boardId) return [input.boardId];
  const kindFilter = resolveKindFilter({
    ...(input.includeBoardKinds !== undefined
      ? { includeBoardKinds: input.includeBoardKinds }
      : {}),
    ...(input.excludeBoardKinds !== undefined
      ? { excludeBoardKinds: input.excludeBoardKinds }
      : {}),
  });
  return (await listBoards(projectRoot))
    .filter((summary) => boardPassesKindFilter(summary, kindFilter))
    .map((summary) => summary.id);
}

export function exportBoardAsMarkdown(board: KanbanBoard): string {
  const lines: string[] = [`# ${board.title}`];
  if (board.description) lines.push('', board.description);
  if (board.tags?.length) lines.push('', `Tags: ${board.tags.map((tag) => `#${tag}`).join(' ')}`);
  if (board.contractGraph) {
    lines.push('', `## Contract Graph (${board.contractGraph.enforcement})`, '');
    if (board.contractGraph.nodes.length === 0) {
      lines.push('_No contract nodes_');
    } else {
      for (const node of board.contractGraph.nodes) {
        const owner = board.tasks.find((task) => task.id === node.taskId);
        lines.push(
          `- **${node.kind}** ${node.title} — ${node.state} / ${node.enforcement}` +
            `${owner ? ` (task: ${owner.title})` : ''}`,
        );
      }
      for (const edge of board.contractGraph.edges) {
        lines.push(`  - ${edge.from} --${edge.type}--> ${edge.to} [${edge.enforcement}]`);
      }
    }
  }
  const safeOrder = (order: number): number =>
    Number.isFinite(order) ? order : Number.MAX_SAFE_INTEGER;
  for (const column of [...board.columns].sort((a, b) => safeOrder(a.order) - safeOrder(b.order))) {
    lines.push('', `## ${column.title}`, '');
    const tasks = board.tasks
      .filter((task) => task.columnId === column.id)
      .sort((a, b) => safeOrder(a.order) - safeOrder(b.order));
    if (!tasks.length) {
      lines.push('_Empty_');
      continue;
    }
    for (const task of tasks) {
      const checked = task.status === 'completed' ? 'x' : ' ';
      const assignee = task.assignedAgent ? ` @${task.assignedAgent}` : '';
      const priority = task.priority !== 'medium' ? ` !${task.priority}` : '';
      lines.push(`- [${checked}] ${task.title}${assignee}${priority}`);
      if (task.description) lines.push(`  ${task.description}`);
      if (task.assignment?.provider || task.assignment?.model || task.assignment?.fallbackProfile) {
        lines.push(
          `  agent: ${[
            task.assignment.provider,
            task.assignment.model,
            task.assignment.fallbackProfile ? `fallback=${task.assignment.fallbackProfile}` : '',
          ]
            .filter(Boolean)
            .join(' / ')}`,
        );
      }
      for (const check of task.successCriteria ?? []) {
        lines.push(`  - [${check.status === 'passed' ? 'x' : ' '}] ${check.description}`);
      }
    }
  }
  lines.push('', `---`, `Exported from WrongStack Kanban: ${board.id}`);
  return lines.join('\n');
}

export async function exportBoardMarkdown(
  projectRoot: string,
  boardId: string,
): Promise<string | null> {
  const board = await readBoard(projectRoot, boardId);
  return board ? exportBoardAsMarkdown(board) : null;
}
