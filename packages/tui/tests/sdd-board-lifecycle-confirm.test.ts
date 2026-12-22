import { describe, expect, it, vi } from 'vitest';
import { createTestState } from './helpers/create-test-state.js';
import { key, makeHandler } from './helpers/key-handler-fixture.js';

function boardOpen() {
  const state = createTestState();
  state.sddBoard = { ...(state.sddBoard ?? {}), monitorOpen: true } as never;
  return state;
}

describe('SDD board lifecycle keys', () => {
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
