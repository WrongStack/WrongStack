import { describe, expect, it } from 'vitest';
import { errorExcerpt, groupChatSteps, pathParts } from '../src/chat-steps-group';
import type { ChatStep, StepVerb } from '../src/chat-steps-model';
import type { ActivityRow } from '../src/session-activity-model';

const row = (id: string, status: ActivityRow['status'] = 'done', agent?: string): ActivityRow => ({
  id,
  kind: 'tool',
  title: 'read',
  status,
  progress: [],
  files: [],
  sage: [],
  ...(agent ? { agent } : {}),
});
const tool = (
  id: string,
  verb: StepVerb,
  status: ActivityRow['status'] = 'done',
  agent?: string,
): ChatStep => ({ kind: 'tool', row: row(id, status, agent), verb, target: `src/${id}.ts` });
const shape = (items: ReturnType<typeof groupChatSteps>) =>
  items.map((item) =>
    item.kind === 'group'
      ? `${item.verb}[${item.steps.map((step) => step.row.id).join(',')}]#${item.id}`
      : item.step.row.id,
  );

describe('groupChatSteps', () => {
  it('folds consecutive finished look-ups of one verb and agent, keyed by the first call', () => {
    const steps = [
      tool('a', 'read'),
      tool('b', 'read'),
      tool('c', 'read'),
      tool('d', 'searched'),
      tool('e', 'searched'),
      tool('f', 'edited'),
      tool('g', 'read'),
    ];
    expect(shape(groupChatSteps(steps))).toEqual(['read[a,b,c]#a', 'searched[d,e]#d', 'f', 'g']);
  });

  it('never folds a failed or running call, nor across agents, nor when folding is off', () => {
    const steps = [
      tool('a', 'read'),
      tool('b', 'read', 'failed'),
      tool('c', 'read'),
      tool('d', 'read', 'running'),
      tool('e', 'read', 'done', 'worker'),
      tool('f', 'read', 'done', 'worker'),
      tool('g', 'read'),
    ];
    expect(shape(groupChatSteps(steps))).toEqual(['a', 'b', 'c', 'd', 'read[e,f]#e', 'g']);
    expect(shape(groupChatSteps(steps.slice(4, 6), false))).toEqual(['e', 'f']);
  });

  it('keeps thoughts, plans and notes as their own lines between groups', () => {
    const thought: ChatStep = { kind: 'thought', row: { ...row('t'), kind: 'reasoning' } };
    expect(
      shape(groupChatSteps([tool('a', 'read'), thought, tool('b', 'read'), tool('c', 'read')])),
    ).toEqual(['a', 't', 'read[b,c]#b']);
  });
});

describe('step display helpers', () => {
  it('splits a path into its folder and file name', () => {
    expect(pathParts('src/ui/a.ts')).toEqual({ folder: 'src/ui/', name: 'a.ts' });
    expect(pathParts('C:\\x\\b.ts')).toEqual({ folder: 'C:\\x\\', name: 'b.ts' });
    expect(pathParts('a.ts')).toEqual({ folder: '', name: 'a.ts' });
  });

  it('keeps the first non-empty error lines, each shortened', () => {
    expect(errorExcerpt('\n\nFAIL a\n  \nExpected 2\nReceived 3\nmore')).toBe(
      'FAIL a\nExpected 2\nReceived 3',
    );
    // A command's error follows its banner: its last lines are the ones to show.
    expect(errorExcerpt('banner\nrunning 4 tests\nFAIL b\nexit 1\n', 2, true)).toBe(
      'FAIL b\nexit 1',
    );
    expect(errorExcerpt(undefined)).toBe('');
    expect(errorExcerpt('x'.repeat(300)).length).toBe(200);
  });
});
