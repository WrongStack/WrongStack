import type { ToolResultBlock, ToolUseBlock } from '@wrongstack/contracts/types';
import { kanbanTool } from '@wrongstack/tools';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createTurnToolGuidance } from '../../core/src/core/turn-tool-guidance.js';
import { createToolOutputSerializer } from '../../core/src/utils/tool-output-serializer.js';
import { createLoomAgentTools } from '../src/server/loom-agent-tools.js';

const tools = createLoomAgentTools();
const signal = new AbortController().signal;
const projectRoot = process.cwd();
const serializer = createToolOutputSerializer();
beforeEach(() => vi.stubEnv('WRONGSTACK_LOOM_NODE', undefined));
afterEach(() => vi.unstubAllEnvs());

async function coach(task = 'Take the next ticket', enabled = true) {
  return createTurnToolGuidance({
    task,
    projectRoot,
    signal,
    tools,
    getTool: (name) => tools.find((t) => t.name === name && (enabled || name !== 'loom_run')),
    autoAllowed: async () => true,
  });
}
function pair(name: string, input: Record<string, unknown>, output: unknown) {
  const use: ToolUseBlock = { type: 'tool_use', id: 'call-a', name, input };
  const content = serializer.serialize(output, { toolName: name, input });
  const result: ToolResultBlock = { type: 'tool_result', name, tool_use_id: use.id, content };
  return { use, result };
}
function card(system = 'goal', changes: Partial<import('@wrongstack/kanban').KanbanTask> = {}) {
  const input = { action: 'get_task' as const, boardId: 'b1', taskId: 'c1' };
  if (!kanbanTool.serialize) throw new Error('Kanban serializer missing');
  return pair(
    'kanban',
    input,
    kanbanTool.serialize(
      {
        ok: true,
        message: 'Task loaded.',
        task: {
          id: 'c1',
          title: 'Fix failing parser tests',
          description: 'DO_NOT_ECHO',
          status: 'ready',
          priority: 'medium',
          order: 0,
          columnId: 'todo',
          createdAt: '2026-12-01',
          updatedAt: '2026-12-02',
          origin: { system, taskId: 'n1', graphId: 'g1', phaseId: 'p1' },
          ...changes,
        },
      },
      input,
    ),
  );
}
const completed = new Map([['call-a', 'completed' as const]]);

it('uses only the most recent card read in the current turn for a new link', async () => {
  const { observedWorkRef } = await import('../src/server/loom-work.js');
  const ready = card();
  const workRef = 'goal:b1:c1';
  const messages: import('@wrongstack/contracts/types').Message[] = [
    { role: 'assistant', content: [ready.use] },
    { role: 'user', content: [ready.result] },
  ];
  expect(observedWorkRef(messages, workRef)).toBe(true);
  expect(
    observedWorkRef(
      [...messages, { role: 'user', origin: 'user_input', content: 'next' }],
      workRef,
    ),
  ).toBe(false);
  for (const changes of [{ status: 'completed' as const }, { assignedAgent: 'other' }]) {
    const closed = card('goal', changes);
    expect(
      observedWorkRef(
        [
          ...messages,
          { role: 'assistant', content: [{ ...closed.use, id: 'b' }] },
          { role: 'user', content: [{ ...closed.result, tool_use_id: 'b' }] },
        ],
        workRef,
      ),
    ).toBe(false);
  }
});

it.each([
  ['goal', 'Goal'],
  ['sdd', 'SDD'],
  ['kanban', 'Kanban'],
])('recognizes %s work once via the Kanban serializer and Tool Coach', async (system, label) => {
  const guidance = await coach();
  const { use, result } = card(system);
  expect(guidance.initialNote).toBeNull();
  const note = await guidance.afterTools([use], [result], completed);
  expect(note).toContain(label);
  expect(note).toContain(`${system}:b1:c1`);
  expect(note).toContain('bundled:make-it-pass');
  expect(note).toContain('loom_inspect');
  expect(note).not.toContain('DO_NOT_ECHO');
  expect(await guidance.afterTools([use], [result], completed)).toBeNull();
});

it.each(['all', 'any'])(
  'recognizes only returned Fleet follow-ups (await_tasks %s)',
  async (mode) => {
    const report = {
      summary: 'Fix failing tests',
      suggested_next_steps: ['Add missing tests for cache'],
    };
    const rows = [{ taskId: 't1', subagentId: 'agent1', status: 'success', report }];
    const { use, result } = pair(
      'await_tasks',
      { taskIds: ['t1'], mode },
      mode === 'any' ? { mode, completed: rows, pending: [] } : { results: rows },
    );
    const note = await (await coach()).afterTools([use], [result], completed);
    expect(note).toContain('Fleet');
    expect(note).toContain('fleet:t1');
    expect(note).toContain('bundled:test-gap');
    expect(note).not.toContain('cache');
    use.input['taskIds'] = ['other'];
    expect(await (await coach()).afterTools([use], [result], completed)).toBeNull();
  },
);

it('ignores denied, mismatched and malformed results, opt-outs, unavailable tools and active or closed work', async () => {
  const { use, result } = card();
  const guidance = await coach();
  for (const settlements of [undefined, new Map([['call-a', 'declined' as const]])])
    expect(await guidance.afterTools([use], [result], settlements)).toBeNull();
  for (const bad of [
    { is_error: true },
    { tool_use_id: 'b' },
    { name: 'read' },
    { content: 'not a report' },
    { content: result.content.repeat(1000) },
  ]) {
    expect(await guidance.afterTools([use], [{ ...result, ...bad }], completed)).toBeNull();
  }
  for (const status of ['completed', 'review', 'archived', 'blocked', 'in_progress'] as const)
    expect(
      await guidance.afterTools([use], [card('sdd', { status }).result], completed),
    ).toBeNull();
  for (const inactive of [
    await coach('Take this ticket without Loom'),
    await coach('Explain the current ticket'),
    await coach(undefined, false),
    await coach('Fix failing tests'),
  ])
    expect(await inactive.afterTools([use], [result], completed)).toBeNull();
  vi.stubEnv('WRONGSTACK_LOOM_NODE', 'node1');
  expect(await (await coach()).afterTools([use], [result], completed)).toBeNull();
});

it('does not follow Fleet prose, partial reports, errors or truncated results', async () => {
  const guidance = await coach();
  for (const row of [
    { status: 'failed', report: { suggested_next_steps: ['Fix failing tests'] } },
    {
      status: 'success',
      report: { completion: 'partial', suggested_next_steps: ['Fix failing tests'] },
    },
    { status: 'success', result: 'Fix failing tests' },
    {
      status: 'success',
      result: 'x'.repeat(2000),
      report: { suggested_next_steps: ['Fix failing tests'] },
    },
  ]) {
    const { use, result } = pair(
      'await_tasks',
      { taskIds: ['t1'] },
      { results: [{ taskId: 't1', ...row }] },
    );
    expect(await guidance.afterTools([use], [result], completed)).toBeNull();
  }
});
