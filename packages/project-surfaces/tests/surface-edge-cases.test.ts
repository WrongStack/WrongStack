import { describe, expect, it } from 'vitest';
import { extractActivitiesFromMessage } from '../src/atlas/codemap-activity-extract.js';
import { useKanbanStore } from '../src/kanban/kanban-store.js';
import { omniRouteProviderOfMeter } from '../src/providers/quota-model.js';
import { storyStats } from '../src/story/session-story-stats.js';

describe('project-surfaces edge cases', () => {
  it('guards TOOL_TYPE_MAP with Object.hasOwn in provider.response', () => {
    const res = extractActivitiesFromMessage({
      type: 'provider.response',
      payload: { blocks: [{ type: 'tool_use', name: 'toString', input: { path: 'src/app.ts' } }] },
    } as never);
    expect(res).toEqual([]);
  });

  it('ignores NaN and negative line counts in attributePatch', () => {
    const stats = storyStats({
      files: ['a.ts'],
      events: [
        {
          eventType: 'tool.executed',
          outcome: 'success',
          attributes: {
            toolName: 'patch',
            fileStats: {
              patchFiles: [{ path: 'a.ts', addedLines: Number.NaN, removedLines: -5 }],
            },
          },
        },
      ],
    } as never);
    const row = stats.files.find((f) => f.path === 'a.ts');
    expect(row?.added ?? 0).toBe(0);
    expect(row?.removed ?? 0).toBe(0);
  });

  it('lowercases provider segment in omniRouteProviderOfMeter', () => {
    expect(
      omniRouteProviderOfMeter({
        providerId: 'omniroute',
        meterId: 'omniroute:CC:c1',
        via: 'omniroute',
        windows: [],
        capturedAt: 0,
      } as never),
    ).toBe('claude');
  });

  it('decrements activeBoardTotal when deleting an off-page activeBoard', () => {
    const board = {
      id: 'b-offpage',
      title: 'Offpage Board',
      columns: [],
      tasks: [{ id: 't1', title: 'Task', columnId: 'todo', status: 'in_progress' }],
      presence: [{ active: true }],
      createdAt: 0,
      updatedAt: 0,
    };
    useKanbanStore.setState({
      boards: [],
      boardTotal: 2,
      activeBoardTotal: 1,
      orphanedBoardTotal: 1,
      activeBoardId: 'b-offpage',
      activeBoard: board as never,
      deletedBoardIds: new Set(),
    });
    useKanbanStore.getState().handleResult('kanban.delete', {
      success: true,
      data: { boardId: 'b-offpage', removed: true },
    });
    const next = useKanbanStore.getState();
    expect(next.boardTotal).toBe(1);
    expect(next.activeBoardTotal).toBe(0);
    expect(next.orphanedBoardTotal).toBe(1);
  });
});
