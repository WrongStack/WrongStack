import { describe, expect, it } from 'vitest';
import type { EngineEvent } from '../src/engine-state';
import { activityRows } from '../src/session-activity-model';
import {
  callsByAgent,
  recentToolCalls,
  splitPath,
  toolOutcomes,
  touchedFiles,
} from '../src/session-details-model';

const event = (type: string, payload: Record<string, unknown>, at?: number): EngineEvent => ({
  type,
  payload,
  ...(at === undefined ? {} : { at }),
});

describe('session details model', () => {
  const rows = activityRows([
    event('tool.started', { id: '1', name: 'read', input: { path: 'src/a.ts' } }, 1_000),
    event('tool.executed', { id: '1', name: 'read', ok: true }, 1_100),
    // An ACP agent's call: shown as its view, its file read from the view's input.
    event('tool.started', { id: '2', agentId: 'leader', name: 'Edit D:\\x\\b.ts' }, 2_000),
    event(
      'tool.executed',
      {
        id: '2',
        agentId: 'leader',
        agentName: 'Claude',
        name: 'Edit D:\\x\\b.ts',
        ok: false,
        view: { name: 'edit', input: { path: 'b.ts' } },
      },
      2_200,
    ),
    // A search root is not a touched file.
    event('tool.executed', { id: '3', name: 'grep', input: { path: 'src' }, ok: true }, 3_000),
    event('tool.started', { id: '4', name: 'write', input: { path: 'src/a.ts' } }, 4_000),
  ]);

  it('folds touched files by path, newest first, with their operations and failures', () => {
    expect(touchedFiles(rows)).toEqual([
      { path: 'src/a.ts', operations: ['read', 'write'], calls: 2, failed: 0, lastAt: 4_000 },
      { path: 'b.ts', operations: ['edit'], calls: 1, failed: 1, lastAt: 2_200 },
    ]);
  });

  it('lists recent calls newest first and counts outcomes by display name', () => {
    const recent = recentToolCalls(rows);
    expect(recent.map((row) => [row.title, row.status])).toEqual([
      ['write', 'running'],
      ['grep', 'done'],
      ['edit', 'failed'],
      ['read', 'done'],
    ]);
    expect(recent[2]?.agentTitle).toBe('Edit D:\\x\\b.ts');
    expect(recentToolCalls(rows, 1)).toHaveLength(1);
    const outcomes = toolOutcomes(rows);
    expect([...outcomes.failed]).toEqual([['edit', 1]]);
    expect([...outcomes.running]).toEqual([['write', 1]]);
    expect(callsByAgent(rows)).toEqual([{ name: 'Claude', calls: 1, failed: 1 }]);
  });

  it('splits POSIX and Windows paths into a name and folder', () => {
    expect(splitPath('src/ui/a.ts')).toEqual({ name: 'a.ts', folder: 'src/ui' });
    expect(splitPath('D:\\x\\b.ts')).toEqual({ name: 'b.ts', folder: 'D:\\x' });
    expect(splitPath('a.ts')).toEqual({ name: 'a.ts', folder: '' });
  });
});
