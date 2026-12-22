import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestState } from './helpers/create-test-state.js';
import { key, makeHandler } from './helpers/key-handler-fixture.js';

function boardOpen() {
  const state = createTestState();
  state.sddBoard = { ...(state.sddBoard ?? {}), monitorOpen: true } as never;
  return state;
}

/** Types into an open board, feeding the prompt's state back like the reducer does. */
async function type(text: string, gapMs: number) {
  vi.useFakeTimers();
  const onSddLifecycle = vi.fn(async (op: string) => ({ op, ok: true }));
  const state = boardOpen();
  const draftRef = { current: { buffer: '', cursor: 0 } };
  const setDraft = (buffer: string, cursor: number) => {
    draftRef.current = { buffer, cursor };
    state.buffer = buffer;
  };
  const h = makeHandler(state, undefined, { onSddLifecycle, draftRef, setDraft } as never);
  h.dispatch.mockImplementation((action: { type: string; info?: never }) => {
    if (action.type === 'slashConfirmOpen') {
      state.slashConfirm = action.info as never;
      state.sddBoard = { ...state.sddBoard, monitorOpen: false } as never;
    }
    if (action.type === 'slashConfirmClose') state.slashConfirm = null;
    if (action.type === 'toggleSddBoardMonitor') {
      state.sddBoard = { ...state.sddBoard, monitorOpen: !state.sddBoard?.monitorOpen } as never;
    }
  });
  for (const letter of text) {
    await h.handler(letter, key());
    vi.advanceTimersByTime(gapMs);
  }
  return { onSddLifecycle, draft: draftRef.current.buffer, state };
}

afterEach(() => vi.useRealTimers());

describe('SDD board lifecycle keys', () => {
  it.each(['copy this', 'create my', 'cyan', 'xy', 'zyx'])(
    'keeps typing "%s" as a prompt instead of confirming',
    async (text) => {
      const { onSddLifecycle, draft, state } = await type(text, 120);
      expect(onSddLifecycle).not.toHaveBeenCalled();
      expect(draft).toBe(text);
      expect(state.slashConfirm).toBeNull();
      expect(state.sddBoard?.monitorOpen).toBe(true);
    },
  );

  it('accepts a separate y after the question was up for a moment', async () => {
    const { onSddLifecycle, draft } = await type('cy', 1000);
    expect(onSddLifecycle).toHaveBeenCalledWith('cleanup_worktrees');
    expect(draft).toBe('');
  });

  it.each([
    ['x', 'destroy'],
    ['z', 'rollback'],
    ['c', 'cleanup_worktrees'],
  ])('%s asks before running %s', async (letter, op) => {
    const onSddLifecycle = vi.fn(async () => ({ op, ok: true }));
    const h = makeHandler(boardOpen(), undefined, { onSddLifecycle } as never);
    await h.handler(letter, key());

    expect(onSddLifecycle).not.toHaveBeenCalled();
    const open = h.dispatch.mock.calls
      .map(([action]) => action)
      .find((action) => action.type === 'slashConfirmOpen');
    expect(open.info.defaultYes).toBe(false);

    open.info.resolve(null);
    open.info.resolve(false);
    expect(onSddLifecycle).not.toHaveBeenCalled();

    open.info.resolve(true);
    expect(onSddLifecycle).toHaveBeenCalledWith(op);
  });
});
