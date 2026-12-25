import { describe, expect, it } from 'vitest';
import { holdStopped } from '../src/lib/hold-stopped';
import type { SessionState } from '../src/lib/session';
import { initialState, reduceFrame } from '../src/lib/session';

function runningSession(): SessionState {
  let state = initialState();
  for (const [type, payload] of [
    ['session.start', { provider: 'fixture', model: 'fixture-model' }],
    ['subagent.event', { subagentId: 'busy', kind: 'task_started', name: 'Reviewer' }],
    ['agent.status_changed', { subagentId: 'busy', status: 'running', currentTool: 'read_file' }],
    ['subagent.event', { subagentId: 'done', kind: 'task_started', name: 'Writer' }],
    ['agent.status_changed', { subagentId: 'done', status: 'completed' }],
    ['tool.started', { id: 'finished', name: 'read_file', input: {} }],
    ['tool.executed', { id: 'finished', name: 'read_file', ok: true, output: 'text' }],
    ['tool.started', { id: 'open', name: 'shell', input: {} }],
  ] as const) {
    state = reduceFrame(state, { type, payload: { sessionId: 'one', ...payload } });
  }
  return { ...state, running: true };
}

const statuses = (items: readonly { id: string; status: string }[]) =>
  Object.fromEntries(items.map((item) => [item.id, item.status]));

describe('holdStopped', () => {
  it('ends the run, its active agents and its open tools, and keeps finished ones', () => {
    const before = runningSession();
    expect(statuses(before.agents)).toMatchObject({ busy: 'running', done: 'completed' });
    expect(before.tools.filter((tool) => tool.status === 'running')).toHaveLength(1);

    const held = holdStopped(before);

    expect(held).toMatchObject({ running: false, runOutcome: 'aborted' });
    expect(statuses(held.agents)).toEqual({ busy: 'stopped', done: 'completed' });
    expect(held.agents.find((agent) => agent.id === 'busy')?.currentTool).toBe('');
    expect(held.tools.map((tool) => tool.status)).toEqual(
      before.tools.map((tool) => (tool.status === 'running' ? 'interrupted' : tool.status)),
    );
    expect(held.tools).toHaveLength(2);
  });

  it('keeps an error as the outcome of the run', () => {
    expect(holdStopped({ ...runningSession(), runOutcome: 'error' }).runOutcome).toBe('error');
  });
});
