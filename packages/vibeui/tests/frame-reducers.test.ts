import { describe, expect, it } from 'vitest';
import { FRAME_REDUCERS, frameReducer, mergeFrameReducers } from '../src/lib/reducers';
import { initialState, reduceFrame } from '../src/lib/session';

describe('frame reducer table', () => {
  it('owns every per-frame-type case that used to live in the reduceFrame switch', () => {
    expect(Object.keys(FRAME_REDUCERS).sort()).toEqual(
      [
        'agent.status_changed',
        'agent.timeline.message',
        'agent_watch.notice',
        'agent_watch.snapshot',
        'chimera.report_available',
        'context.compacted',
        'coordinator.stats',
        'ctx.max_context',
        'ctx.pct',
        'files.image',
        // `files.list` is owned by the composer (useFileMentions), which matches
        // each reply to the query it answers.
        'files.read',
        'files.tree',
        'git.changes',
        'git.diff',
        'iteration.started',
        'key.operation_result',
        'mode.switched',
        'model.switch_result',
        'modes.list',
        'plan.updated',
        'prefs.updated',
        'provider.catalog',
        'provider.model_switched',
        'provider.models',
        'provider.retry',
        'queue.drained',
        'queue.state',
        'session.damaged',
        'session.persistence',
        'session.run_state',
        'session.user_message',
        'sessions.list',
        'sessions.status_update',
        'stats.get',
        'subagent.event',
        'tasks.updated',
        'todos.cleared',
        'todos.updated',
        'tool.confirm_needed',
        'tool.confirm_resolved',
        'user.input_requested',
        'user.input_resolved',
      ].sort(),
    );
    expect(Object.isFrozen(FRAME_REDUCERS)).toBe(true);
  });

  it('rejects a frame type claimed by two areas', () => {
    const reducer = (state: ReturnType<typeof initialState>) => state;
    expect(() => mergeFrameReducers([{ 'a.b': reducer }, { 'a.b': reducer }])).toThrow(
      'Duplicate frame reducer: a.b',
    );
  });

  it('never resolves Object.prototype members as frame types', () => {
    for (const type of ['constructor', 'toString', 'hasOwnProperty', '__proto__'])
      expect(frameReducer(FRAME_REDUCERS, type)).toBeUndefined();
    expect(frameReducer(FRAME_REDUCERS, 'git.diff')).toBeTypeOf('function');
  });
});

it('shows what another window of the chat wrote, and its own message once', () => {
  const frame = (id: string, content: string) => ({
    type: 'session.user_message',
    payload: { sessionId: 's1', id, content, images: [{ data: 'AAAA', mediaType: 'image/png' }] },
  });
  const own = {
    ...initialState(),
    id: 's1',
    messages: [{ id: 'mine', role: 'user' as const, text: 'mine' }],
  };
  expect(reduceFrame(own, frame('mine', 'mine')).messages).toEqual(own.messages);
  const next = reduceFrame(own, frame('other-window', 'look'));
  expect(next.messages).toMatchObject([
    { text: 'mine' },
    { id: 'other-window', role: 'user', text: 'look', images: [{ data: 'AAAA' }] },
  ]);
  expect(next.running).toBe(true);
});

it('keeps the notice when a reconnect opens the conversation again, but shows a failure', () => {
  const state = { ...initialState(), notice: 'Your message may not have been processed.' };
  const answer = (success: boolean, message: string) =>
    reduceFrame(state, {
      type: 'key.operation_result',
      payload: { success, message, ...(success ? { phase: 'session.resume' } : {}) },
    }).notice;
  expect(answer(true, 'Session is already active')).toBe(state.notice);
  expect(answer(false, 'Session not found')).toBe('Session not found');
});

it('shows the shared queue, and a prompt of it when its turn starts', () => {
  const at = (state: ReturnType<typeof initialState>, type: string, payload: object) =>
    reduceFrame(state, { type, payload: { sessionId: 's1', ...payload } });
  const waiting = at({ ...initialState(), id: 's1' }, 'queue.state', {
    items: [{ id: 'q1', text: 'next', addedAt: 1, imageCount: 0 }],
  });
  expect(waiting.sharedQueue).toEqual([{ id: 'q1', text: 'next', imageCount: 0 }]);
  // Sent from here as m1 while a run was in the way: its bubble moves below the answer.
  const written = {
    ...waiting,
    messages: [
      { id: 'm1', role: 'user' as const, text: 'next' },
      { id: 'a1', role: 'assistant' as const, text: 'answer' },
    ],
  };
  const drained = { item: { id: 'q1', text: 'next', addedAt: 1, requestId: 'm1' } };
  const started = at(at(written, 'queue.drained', drained), 'queue.state', { items: [] });
  expect(started.messages.map((message) => message.text)).toEqual(['answer', 'next']);
  expect(at(started, 'queue.drained', drained).messages).toHaveLength(2);
  expect(started).toMatchObject({ running: true, sharedQueue: [] });
});
