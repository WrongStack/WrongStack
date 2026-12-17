import { LeaderAutoWakeController, LeaderDeliveryHub } from '@wrongstack/coordination';
import { describe, expect, it, vi } from 'vitest';
import { createTuiLeaderWakePort } from '../src/hooks/use-leader-auto-wake.js';

/**
 * A supervisor's turn request (Agora wake) over the real TUI wake port and
 * the real controller: an open approval is reported, never answered, and no
 * turn starts over it; an idle run starts one without touching the draft.
 */
function setup(opts: { confirm?: boolean; forms?: number; running?: boolean } = {}) {
  const resolve = vi.fn();
  const state = {
    current: {
      queue: [] as never[],
      confirmQueue: (opts.confirm ? [{ toolUseId: 'u1', resolve }] : []) as never[],
      buffer: 'my draft text',
    },
  };
  const runBlocks = vi.fn(async () => {});
  const port = createTuiLeaderWakePort({
    getSessionId: () => 'sess_A',
    activeController: { current: opts.running ? new AbortController() : null },
    eternalLoopRunning: { current: false },
    parallelLoopRunning: { current: false },
    state: state as never,
    pendingForms: { current: opts.forms ?? 0 },
    runBlocks: { current: runBlocks },
  });
  const controller = new LeaderAutoWakeController({ hub: new LeaderDeliveryHub() });
  controller.attachPort(port);
  return { controller, runBlocks, resolve, state };
}

describe('host turn over the TUI wake port', () => {
  it('reports approval_pending with an open confirmation and answers nothing', () => {
    const t = setup({ confirm: true });
    expect(t.controller.startHostTurn('sess_A', 'inbox')).toBe('approval_pending');
    expect(t.runBlocks).not.toHaveBeenCalled();
    expect(t.resolve).not.toHaveBeenCalled();
    t.controller.dispose();
  });

  it('treats an open form like an approval', () => {
    const t = setup({ forms: 1 });
    expect(t.controller.startHostTurn('sess_A', 'inbox')).toBe('approval_pending');
    expect(t.runBlocks).not.toHaveBeenCalled();
    t.controller.dispose();
  });

  it('reports busy during a run', () => {
    const t = setup({ running: true });
    expect(t.controller.startHostTurn('sess_A', 'inbox')).toBe('busy');
    t.controller.dispose();
  });

  it('starts an internal turn with the prompt and leaves the draft alone', () => {
    const t = setup();
    expect(t.controller.startHostTurn('sess_A', 'inbox')).toBe('started');
    expect(t.runBlocks).toHaveBeenCalledWith([{ type: 'text', text: 'inbox' }], {
      origin: 'auto_wake',
    });
    expect(t.state.current.buffer).toBe('my draft text');
    t.controller.dispose();
  });

  it('is unavailable for a session the TUI is not showing', () => {
    const t = setup();
    expect(t.controller.startHostTurn('sess_other', 'inbox')).toBe('unavailable');
    t.controller.dispose();
  });
});
